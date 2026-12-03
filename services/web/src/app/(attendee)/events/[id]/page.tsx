"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useChains, useSwitchChain } from "wagmi";

import { EventHero } from "@/components/event/EventHero";
import { MobileBuyBar } from "@/components/event/MobileBuyBar";
import { OrderSummary } from "@/components/event/OrderSummary";
import { PurchasePanel } from "@/components/event/PurchasePanel";
import { ResaleRules } from "@/components/event/ResaleRules";
import { TierCard } from "@/components/event/TierCard";
import { Footer } from "@/components/Footer";
import { PageSwap, usePictureGrowing, usePictureLink } from "@/components/motion";
import { Navbar } from "@/components/Navbar";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useEvent } from "@/hooks/useEvent";
import { useEventOnChain } from "@/hooks/useEventOnChain";
import { useHasMounted } from "@/hooks/useHasMounted";
import { usePurchaseTickets } from "@/hooks/usePurchaseTickets";
import { useWalletAuth } from "@/hooks/useWalletAuth";
import { TICKET_NFT_ADDRESS, TICKET_NFT_CHAIN_ID } from "@/lib/contracts/ticket-nft";
import { buildTiers, formatEventDate } from "@/lib/event-details";
import { rememberedEventPicture } from "@/lib/event-picture";
import { ROUTES } from "@/lib/nav";
import { estimatePurchaseGas, getBlockMessage, getMaxQuantity, getPurchaseBlock, MAX_TICKETS_PER_PURCHASE, orderQuantity } from "@/lib/purchase-checks";
import { formatTokenAmount } from "@/lib/token-amount";
import { cn } from "@/lib/utils";

// Event page (#284) with the ticket purchase flow (#147, #148, #149).
// Figma: "Event detail / Default", "About open", "Resale rules open" and the purchase status frames.
// Event details come from the API; prices, supply and sale rules from the contract.
export default function EventPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";

  const fetched = useEvent(id);
  // Coming from an event card: its picture, shown in the hero while the event loads (#363).
  // undefined when the page was opened directly.
  const loadingPicture = rememberedEventPicture(id);
  // While that picture grows into the hero, the event waits to show, even once it has loaded:
  // rendering the page in the middle of the 300 ms makes slower devices skip frames (#363).
  // An event already loaded when the page opens shows at once, before the growth starts.
  const [loadedAtStart] = useState(() => !fetched.loading);
  const growing = usePictureGrowing(loadingPicture !== undefined && !loadedAtStart);
  const { event, loading, notFound, error, reload } = growing
    ? { ...fetched, event: null, loading: true, notFound: false, error: null }
    : fetched;
  const heroWhileLoading = loading && loadingPicture !== undefined;
  // Going back to the events, the picture flies back into its card, where the list was left (#363)
  const backWithPicture = usePictureLink(id, ROUTES.events, "hero");

  const hasMounted = useHasMounted();
  const { address, isConnected: walletConnected, chainId } = useAccount();
  // The server can't know the wallet, so treat the first render as disconnected (#220)
  const isConnected = hasMounted && walletConnected;
  const wallet = isConnected ? address : undefined;
  // Buying needs a signed-in account with a name and email (Monark: email required for all users)
  const { user, signIn, isLoading: signingIn } = useWalletAuth();

  const contractEventId = event?.contract_event_id ? BigInt(event.contract_event_id) : null;
  const chain = useEventOnChain(contractEventId, wallet);
  const decimals = chain.usdcDecimals;

  const tiers = useMemo(() => (event ? buildTiers(event.ticket_types, chain.tiers, decimals) : []), [event, chain.tiers, decimals]);

  // The order: how many of each ticket type, by tier key. Empty until the person adds one (#485).
  const [basket, setBasket] = useState<Record<string, number>>({});
  // Unknown (null) until the chain answers, so it's never shown as "No limit" meanwhile (#414)
  const perWalletLimit = chain.event?.perWalletLimit ?? null;
  const held = chain.wallet?.held ?? null;

  // What the order can have: each type drops to what's left of it, and the types after the first
  // drop to what the wallet limit and the 100 per purchase still allow, e.g. when the limit is
  // lowered or the wallet gets tickets elsewhere. A type that sold out stays in the order, so the
  // page can say so, until the person removes it.
  let room = Math.min(perWalletLimit ? perWalletLimit - (held ?? 0) : MAX_TICKETS_PER_PURCHASE, MAX_TICKETS_PER_PURCHASE);
  const lines = tiers.flatMap((tier) => {
    const wanted = basket[tier.key] ?? 0;
    if (wanted === 0) return [];
    if (tier.remaining <= 0) return [{ tier, quantity: wanted }];
    const quantity = Math.max(0, Math.min(wanted, tier.remaining, room));
    room -= quantity;
    return quantity > 0 ? [{ tier, quantity }] : [];
  });
  const qty = orderQuantity(lines);
  // The most of one type the order can have, after the order's other types
  const maxQuantityOf = (tier: (typeof tiers)[number]) =>
    getMaxQuantity({ remaining: tier.remaining, perWalletLimit: perWalletLimit ?? 0, held: held ?? 0, inOrder: qty - (lines.find((line) => line.tier.key === tier.key)?.quantity ?? 0) });

  const purchase = usePurchaseTickets({
    contractEventId,
    lines: lines.map(({ tier, quantity }) => ({ typeId: tier.typeId, quantity, unitPrice: tier.price })),
    usdcAddress: chain.usdcAddress,
    allowance: chain.wallet?.allowance ?? BigInt(0),
    onSettled: chain.refetch,
  });

  // Current time for the "sales ended" check, refreshed every 30 seconds
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(timer);
  }, []);

  const chains = useChains();
  const contractChain = chains.find((c) => c.id === TICKET_NFT_CHAIN_ID);
  const explorer = contractChain?.blockExplorers?.default.url;
  const { switchChain } = useSwitchChain();
  const { openConnectModal } = useConnectModal();

  const networkFee = chain.gasPrice !== undefined ? estimatePurchaseGas(qty, purchase.approvalNeeded) * chain.gasPrice : null;

  // Everything needed to decide whether the purchase can go ahead has loaded
  const ready =
    Boolean(event) &&
    (contractEventId === null || (!chain.loading && chain.event !== null)) &&
    (!isConnected || contractEventId === null || (!chain.walletLoading && !chain.walletError));

  const block =
    ready && tiers.length > 0
      ? getPurchaseBlock({
          configured: contractEventId !== null && Boolean(chain.event?.configured),
          saleActive: chain.event?.saleActive ?? false,
          endTime: chain.event?.endTime ?? 0,
          now,
          lines: lines.map(({ tier, quantity }) => ({ tierName: tier.name, remaining: tier.remaining, quantity })),
          anyLeft: tiers.some((t) => t.remaining > 0),
          isConnected,
          onContractChain: chainId === TICKET_NFT_CHAIN_ID,
          signedIn: Boolean(user),
          profileComplete: Boolean(user?.profile_complete),
          presaleActive: chain.event?.presaleActive ?? false,
          whitelisted: chain.wallet?.whitelisted ?? false,
          perWalletLimit: perWalletLimit ?? 0, // only checked once the chain has answered (ready)
          held: held ?? 0,
          total: purchase.total,
          usdcBalance: chain.wallet?.usdcBalance ?? BigInt(0),
          ethBalance: chain.wallet?.ethBalance ?? BigInt(0),
          ethNeeded: networkFee ?? BigInt(0),
        })
      : null;
  const blockMessage = block ? getBlockMessage(block, { usdcDecimals: decimals, chainName: contractChain?.name ?? "the right network" }) : null;

  const orderLabel = lines.map(({ tier, quantity }) => `${quantity} × ${tier.name}`).join(" + ");
  const totalLabel = `${formatTokenAmount(purchase.total, decimals)} USDC`;

  const availability =
    contractEventId !== null && !chain.tiers
      ? null
      : {
          remaining: tiers.reduce((sum, t) => sum + t.remaining, 0),
          supply: tiers.reduce((sum, t) => sum + t.supply, 0),
        };

  // Changing the order starts a new one, so clear a finished or failed one
  function startNewOrder() {
    if (purchase.state.phase !== "idle") purchase.reset();
  }

  return (
    // Bottom padding on phones keeps the fixed buy bar from covering the footer. The page fades in
    // while the card's picture flies into the hero, and out on the way back (#363).
    <PageSwap className="flex min-h-screen flex-col pb-[76px] lg:pb-0">
      <Navbar />

      <main className="page-glow flex-1 pb-12">
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-4 py-5 md:px-8">
          <Link
            href={ROUTES.events}
            onClick={backWithPicture}
            className="group flex w-fit items-center gap-1 rounded-xs text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {/* Steps back 4 px on hover (#367) */}
            <ArrowLeft className="size-3 transition-transform duration-fast group-hover:-translate-x-1" aria-hidden="true" />
            Back to events
          </Link>

          {/* One hero for the loading page and the loaded one, so the picture that flew out of the
              card isn't swapped for another element halfway through (#363) */}
          {(event || heroWhileLoading) && (
            <EventHero
              event={event}
              eventId={id}
              loadingPicture={loadingPicture ?? null}
              availability={availability}
              develop={loadingPicture === undefined}
              arrivedLate={!loadedAtStart}
            />
          )}

          {loading ? (
            <EventPageSkeleton hero={!heroWhileLoading} />
          ) : notFound || !event ? (
            notFound ? (
              <Card className="items-center py-16 text-center">
                <h1 className="type-heading-md text-foreground">Event not found</h1>
                <p className="type-body-md text-muted-foreground">This event doesn&apos;t exist, or it was removed.</p>
                <Link href={ROUTES.events} className={buttonVariants({ variant: "secondary" })}>
                  Browse events
                </Link>
              </Card>
            ) : (
              <Alert
                tone="error"
                title={error ?? "Could not load this event."}
                action={
                  <Button size="sm" onClick={reload}>
                    Try again
                  </Button>
                }
              />
            )
          ) : (
            <>
              {/* Fades in when the event loads after the page opened */}
              <div className={cn("grid grid-cols-1 gap-8 pt-4 lg:grid-cols-12", !loadedAtStart && "animate-[page-in_200ms_ease-out_backwards]")}>
                <section aria-labelledby="tiers-title" className="flex flex-col gap-6 lg:col-span-7">
                  <div className="flex flex-col gap-2">
                    <h2 id="tiers-title" className="type-heading-md tracking-[0.025em] text-foreground">
                      Select Ticket Tier
                    </h2>
                    <p className="text-xs text-muted-foreground">Choose your tickets</p>
                  </div>

                  {chain.error && (
                    <Alert tone="error" title={chain.error} action={<Button size="sm" onClick={() => chain.refetch()}>Try again</Button>} />
                  )}

                  {tiers.length === 0 ? (
                    <Card className="dot-grid items-center py-10 text-center">
                      <p className="type-body-md text-muted-foreground">The organizer hasn&apos;t added ticket types yet.</p>
                    </Card>
                  ) : (
                    tiers.map((tier) => (
                      <TierCard
                        key={tier.key}
                        tier={tier}
                        usdcDecimals={decimals}
                        quantity={lines.find((line) => line.tier.key === tier.key)?.quantity ?? 0}
                        maxQuantity={maxQuantityOf(tier)}
                        onQuantityChange={(value) => {
                          setBasket((current) => {
                            const { [tier.key]: _removed, ...rest } = current; // eslint-disable-line @typescript-eslint/no-unused-vars
                            return value > 0 ? { ...rest, [tier.key]: value } : rest;
                          });
                          startNewOrder();
                        }}
                        disabled={purchase.isBusy}
                      />
                    ))
                  )}
                </section>

                <aside className="self-start lg:sticky lg:top-24 lg:col-span-5">
                  <OrderSummary
                    lines={lines}
                    total={purchase.total}
                    usdcDecimals={decimals}
                    presaleActive={chain.event?.presaleActive ?? false}
                    perWalletLimit={perWalletLimit}
                    held={held}
                    networkFee={networkFee}
                    block={block}
                    walletAddress={wallet}
                  >
                    <PurchasePanel
                      ticket={lines.length > 0 ? { title: event.title, tierName: lines.map(({ tier }) => tier.name).join(" + "), date: formatEventDate(event.start_date) } : null}
                      steps={purchase.steps}
                      state={purchase.state}
                      explorerUrl={purchase.explorerUrl}
                      block={block}
                      blockMessage={blockMessage}
                      ready={ready}
                      walletError={chain.walletError}
                      onRetryWallet={() => chain.refetch()}
                      isBusy={purchase.isBusy}
                      quantity={qty}
                      totalLabel={totalLabel}
                      purchased={purchase.purchased}
                      onBuy={() => purchase.buy()}
                      onStopWaiting={purchase.stopWaiting}
                      onConnect={() => openConnectModal?.()}
                      onSwitchNetwork={() => switchChain({ chainId: TICKET_NFT_CHAIN_ID })}
                      onSignIn={() => signIn()}
                      signingIn={signingIn}
                      finishAccountHref={`${ROUTES.signUp}?next=${encodeURIComponent(`/events/${id}`)}`}
                    />
                    {chain.event && (
                      <ResaleRules
                        resaleCapBps={chain.event.resaleCapBps}
                        royaltyBps={chain.event.royaltyBps}
                        contractUrl={explorer ? `${explorer}/address/${TICKET_NFT_ADDRESS}` : null}
                      />
                    )}
                  </OrderSummary>
                </aside>
              </div>
            </>
          )}
        </div>
      </main>

      <Footer />

      {event && tiers.length > 0 && (
        <MobileBuyBar
          tierName={lines.length > 0 ? orderLabel : "No tickets added yet"}
          totalLabel={lines.length > 0 ? totalLabel : "—"}
          onReview={() => document.getElementById("order-summary")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        />
      )}
    </PageSwap>
  );
}

// Placeholder shapes while the event loads, so the layout doesn't jump. Without `hero`, the real
// hero is already on the page with the picture of the card that was clicked. The orange band
// sweeps down each block (#365); the page's arrival is the event page sub-issue's (#367).
function EventPageSkeleton({ hero }: { hero: boolean }) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading event">
      {hero && <Skeleton sweep className="h-[340px] rounded-lg bg-card md:h-[450px]" />}
      <div className="grid grid-cols-1 gap-8 pt-4 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <Skeleton sweep className="h-8 w-56 rounded-sm bg-card" />
          <Skeleton sweep className="h-40 rounded-lg bg-card" />
          <Skeleton sweep className="h-40 rounded-lg bg-card" />
        </div>
        <Skeleton sweep className="h-[520px] rounded-lg bg-card lg:col-span-5" />
      </div>
    </div>
  );
}
