// Checks run before a ticket purchase (#149), so the page can explain why buying is blocked
// instead of letting the wallet open a transaction the contract would reject.
// Kept free of React so every rule can be unit tested.

import { formatEth, formatTokenAmount } from "@/lib/token-amount";
import type { AlertTone } from "@/components/ui/alert";

// buyTickets() and batchBuyTickets() accept at most 100 tickets per purchase
export const MAX_TICKETS_PER_PURCHASE = 100;

// Gas measured on the local Hardhat node (#284): approve ~46k, buyTickets ~150k plus ~155k per
// ticket. Rounded up, since a wallet's first purchase writes more storage. Only used to estimate
// the network fee shown in the order summary and to warn when the wallet's ETH can't cover it.
export const APPROVE_GAS = BigInt(60_000);
export const BUY_BASE_GAS = BigInt(160_000);
export const BUY_GAS_PER_TICKET = BigInt(160_000);

export function estimatePurchaseGas(quantity: number, needsApproval: boolean): bigint {
  const buyGas = BUY_BASE_GAS + BUY_GAS_PER_TICKET * BigInt(Math.max(quantity, 1));
  return needsApproval ? APPROVE_GAS + buyGas : buyGas;
}

export interface PurchaseCheckInput {
  configured: boolean; // the event exists on-chain with ticket types
  saleActive: boolean;
  endTime: number; // unix seconds; sales stop once it has passed
  now: number; // unix seconds
  lines: OrderLine[]; // the ticket types in the order (#485), empty until the person adds one
  anyLeft: boolean; // at least one ticket type still has tickets
  isConnected: boolean;
  onContractChain: boolean; // the wallet is on the network the contract is deployed to
  // Every buyer needs an account with an email (Monark: "email is required for all users, not
  // wallet-only"). Checked here, in the frontend: the purchase itself goes straight to the contract.
  signedIn: boolean;
  profileComplete: boolean;
  presaleActive: boolean;
  whitelisted: boolean;
  perWalletLimit: number; // 0 = no limit
  held: number; // tickets this wallet already holds for the event
  total: bigint; // the whole order, in USDC's smallest unit
  usdcBalance: bigint;
  ethBalance: bigint;
  ethNeeded: bigint; // estimated network fee, in wei
}

// One ticket type in the order and how many of it
export interface OrderLine {
  tierName: string;
  remaining: number; // tickets left of this type
  quantity: number;
}

export function orderQuantity(lines: { quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

export type PurchaseBlock =
  | { reason: "notOnSale" }
  | { reason: "saleNotActive" }
  | { reason: "saleEnded" }
  | { reason: "soldOut"; tierName: string; all?: boolean } // all: every type is sold out
  | { reason: "notEnoughLeft"; tierName: string; remaining: number }
  | { reason: "notConnected" }
  | { reason: "emptyOrder" }
  | { reason: "wrongNetwork" }
  | { reason: "notSignedIn" }
  | { reason: "profileIncomplete" }
  | { reason: "notOnGuestList" }
  | { reason: "walletLimit"; limit: number; held: number }
  | { reason: "notEnoughUsdc"; total: bigint; balance: bigint }
  | { reason: "notEnoughEth"; needed: bigint; balance: bigint };

// Returns the first reason the purchase can't go ahead, or null when it can.
// Event-wide reasons come first, so someone without a wallet still sees "sold out" or "ended".
// The order matches the contract's own require() checks in buyTickets(). An empty order comes after
// the wallet and account steps, so those can be done before choosing tickets.
export function getPurchaseBlock(input: PurchaseCheckInput): PurchaseBlock | null {
  if (!input.configured) return { reason: "notOnSale" };
  if (!input.saleActive) return { reason: "saleNotActive" };
  if (input.now >= input.endTime) return { reason: "saleEnded" };
  if (input.lines.length === 0 && !input.anyLeft) return { reason: "soldOut", tierName: "Every ticket type", all: true };
  for (const line of input.lines) {
    if (line.remaining <= 0) return { reason: "soldOut", tierName: line.tierName };
    if (line.quantity > line.remaining) {
      return { reason: "notEnoughLeft", tierName: line.tierName, remaining: line.remaining };
    }
  }

  if (!input.isConnected) return { reason: "notConnected" };
  if (!input.onContractChain) return { reason: "wrongNetwork" };
  if (!input.signedIn) return { reason: "notSignedIn" };
  if (!input.profileComplete) return { reason: "profileIncomplete" };
  if (input.presaleActive && !input.whitelisted) return { reason: "notOnGuestList" };
  // A wallet already at the limit is told so before it adds anything
  if (input.perWalletLimit > 0 && input.held + Math.max(orderQuantity(input.lines), 1) > input.perWalletLimit) {
    return { reason: "walletLimit", limit: input.perWalletLimit, held: input.held };
  }
  if (input.lines.length === 0) return { reason: "emptyOrder" };
  if (input.usdcBalance < input.total) {
    return { reason: "notEnoughUsdc", total: input.total, balance: input.usdcBalance };
  }
  if (input.ethBalance < input.ethNeeded) {
    return { reason: "notEnoughEth", needed: input.ethNeeded, balance: input.ethBalance };
  }
  return null;
}

// Highest quantity of one type the order can have: what's left of it, what the wallet limit still
// allows, and the per-purchase cap, after the order's other types (inOrder). 0 when there's no room.
export function getMaxQuantity({ remaining, perWalletLimit, held, inOrder = 0 }: { remaining: number; perWalletLimit: number; held: number; inOrder?: number }): number {
  const limitLeft = perWalletLimit > 0 ? perWalletLimit - held - inOrder : MAX_TICKETS_PER_PURCHASE;
  return Math.max(0, Math.min(remaining, limitLeft, MAX_TICKETS_PER_PURCHASE - inOrder));
}

export interface BlockMessage {
  tone: AlertTone;
  title: string;
  message: string;
}

// What to tell the user for each block. Every message says what to do next (#282).
export function getBlockMessage(block: PurchaseBlock, options: { usdcDecimals: number; chainName: string }): BlockMessage {
  const usdc = (value: bigint) => `${formatTokenAmount(value, options.usdcDecimals)} USDC`;

  switch (block.reason) {
    case "notOnSale":
      return {
        tone: "info",
        title: "Tickets aren't on sale yet",
        message: "The organizer hasn't set up ticket sales for this event yet. Check back soon.",
      };
    case "saleNotActive":
      return {
        tone: "info",
        title: "Ticket sales are closed",
        message: "Ticket sales for this event haven't opened yet, or are paused. Check back soon.",
      };
    case "saleEnded":
      return {
        tone: "info",
        title: "Ticket sales have ended",
        message: "This event is over, so tickets can't be bought anymore.",
      };
    case "soldOut":
      return {
        tone: "warning",
        title: block.all ? "Sold out" : `${block.tierName} is sold out`,
        message: block.all
          ? "Every ticket type is sold out. Check the Marketplace for resale tickets."
          : "Take it out of your order, or check the Marketplace for resale tickets.",
      };
    case "emptyOrder":
      return {
        tone: "info",
        title: "Add tickets to your order",
        message: "Click Add on a ticket type to start your order.",
      };
    case "notEnoughLeft":
      return {
        tone: "warning",
        title: `Only ${block.remaining} left`,
        message: `Only ${block.remaining} ${block.tierName} ${block.remaining === 1 ? "ticket is" : "tickets are"} left. Lower the quantity.`,
      };
    case "notConnected":
      return {
        tone: "info",
        title: "Connect your wallet to buy",
        message: "Your tickets are minted as NFTs to the wallet you connect.",
      };
    case "notSignedIn":
      return {
        tone: "info",
        title: "Sign in to buy",
        message: "Sign a free message in your wallet to log in. Tickets are linked to your account.",
      };
    case "profileIncomplete":
      return {
        tone: "info",
        title: "Finish your account to buy",
        message: "Add your name and email first. It only takes a moment, and you'll come back here.",
      };
    case "wrongNetwork":
      return {
        tone: "warning",
        title: "Wrong network",
        message: `Switch your wallet to ${options.chainName} to buy tickets.`,
      };
    case "notOnGuestList":
      return {
        tone: "warning",
        title: "Not on the guest list",
        message: "Presale is open to the guest list only, and this wallet isn't on it.",
      };
    case "walletLimit": {
      const left = block.limit - block.held;
      return {
        tone: "warning",
        title: "Wallet limit reached",
        message:
          `You can hold up to ${block.limit} tickets for this event, and you already have ${block.held}.` +
          (left > 0 ? ` Lower your order to ${left} ${left === 1 ? "ticket" : "tickets"} or fewer.` : ""),
      };
    }
    case "notEnoughUsdc":
      return {
        tone: "warning",
        title: "Not enough USDC",
        message: `This order costs ${usdc(block.total)} and your wallet has ${usdc(block.balance)}. Add ${usdc(block.total - block.balance)} or lower the quantity.`,
      };
    case "notEnoughEth":
      return {
        tone: "warning",
        title: "Not enough ETH for the network fee",
        message: `Add about ${formatEth(block.needed - block.balance)} ETH to this wallet, then try again.`,
      };
  }
}
