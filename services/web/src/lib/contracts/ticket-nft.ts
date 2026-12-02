// TicketNFT contract details for the frontend.
// Both JSON files are written by packages/contracts/scripts/deploy.ts (#174), so redeploying the
// contract updates the ABI and address here automatically (#218). A hosted app sets its contract in
// its settings instead (#206), so addresses.json stays the local chain's for dev:fresh and the tests.

import ticketNftAbiJson from "@/contracts/TicketNFT.json";
import addresses from "@/contracts/addresses.json";
import { getAddress, isAddress, type Abi } from "viem";
import type { hardhat, sepolia } from "wagmi/chains";

// JSON imports lose the exact ABI types, so viem can't infer return types from this ABI.
// Callers cast each readContract result to the Solidity return type instead.
export const ticketNftAbi = ticketNftAbiJson as Abi;

type ContractChainId = typeof hardhat.id | typeof sepolia.id;
const CHAIN_IDS: readonly number[] = [31337, 11155111]; // the local Hardhat node, Sepolia

/**
 * Where the contract is: NEXT_PUBLIC_TICKET_NFT_ADDRESS and NEXT_PUBLIC_TICKET_NFT_CHAIN_ID when a
 * host sets them, else addresses.json. A half or wrong setting throws, so a bad build fails instead
 * of showing another chain's contract.
 */
export function contractLocation(
  settings: { address?: string; chainId?: string },
  file: { address: string; chainId: number },
): { address: `0x${string}`; chainId: ContractChainId } {
  const address = settings.address?.trim();
  const chainId = settings.chainId?.trim();
  if (!address && !chainId) return { address: file.address as `0x${string}`, chainId: file.chainId as ContractChainId };
  if (!address || !chainId) throw new Error("Set both NEXT_PUBLIC_TICKET_NFT_ADDRESS and NEXT_PUBLIC_TICKET_NFT_CHAIN_ID, or neither.");
  if (!isAddress(address, { strict: false })) throw new Error(`NEXT_PUBLIC_TICKET_NFT_ADDRESS isn't an address: "${address}".`);
  const id = Number(chainId);
  if (!CHAIN_IDS.includes(id)) throw new Error(`NEXT_PUBLIC_TICKET_NFT_CHAIN_ID must be 11155111 (Sepolia) or 31337 (local), not "${chainId}".`);
  return { address: getAddress(address), chainId: id as ContractChainId };
}

// Next puts NEXT_PUBLIC_ values into the build, so they're read where they're spelled out
const contract = contractLocation(
  { address: process.env.NEXT_PUBLIC_TICKET_NFT_ADDRESS, chainId: process.env.NEXT_PUBLIC_TICKET_NFT_CHAIN_ID },
  { address: addresses.TicketNFT, chainId: addresses.chainId },
);

export const TICKET_NFT_ADDRESS = contract.address;

// The chain the contract was deployed to (31337 = local Hardhat node, 11155111 = Sepolia).
// Contract reads pass it, so they work before a wallet is connected or while it's on another network.
export const TICKET_NFT_CHAIN_ID = contract.chainId;
