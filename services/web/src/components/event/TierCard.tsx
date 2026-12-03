"use client";

import { Plus, Users } from "lucide-react";
import { useEffect, useRef } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QuantityStepper } from "@/components/ui/quantity-stepper";
import type { EventTier } from "@/lib/event-details";
import { getStockStatus } from "@/lib/ticket-stock";
import { formatTokenAmount } from "@/lib/token-amount";
import { cn } from "@/lib/utils";

interface TierCardProps {
  tier: EventTier;
  usdcDecimals: number;
  quantity: number; // how many of this type are in the order; 0 = not in it
  maxQuantity: number; // the most this type can have in the order; 0 = no room left
  onQuantityChange: (quantity: number) => void; // 0 takes the type out of the order
  disabled?: boolean; // while a purchase is running
}

// Tier Card from the Figma Design System page (#290): Default, Selected (orange 2px border,
// orange price, quantity stepper) and Sold Out (dimmed with the muted text color, not opacity, so
// its text keeps a 4.5:1 contrast, #416). The side notches on the selected card
// come from the event page frame.
// An order can have several types (#485): each card has its own Add button, which turns into the
// quantity stepper. Lowering it to 0 takes the type out of the order and brings Add back.
// Adding one (#367), as in the Motion Guide: the border turns orange (140 ms), the notches are
// punched into its sides (180 ms) and "Added" is stamped on (200 ms). The quantity rolls.
export function TierCard({ tier, usdcDecimals, quantity, maxQuantity, onQuantityChange, disabled = false }: TierCardProps) {
  const stock = getStockStatus(tier.remaining, tier.supply);
  const soldOut = stock === "soldOut";
  const selected = quantity > 0;

  // Add, lowering the type to 0 and Remove each replace the button that was used. Instead of being
  // dropped to the page body, the focus moves to what replaced it: the stepper's Increase (Decrease
  // when no more can be added), the Add button, or the card when there's no button left.
  const cardRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<"stepper" | "add" | "card" | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const buttons = Array.from(controlsRef.current?.querySelectorAll("button") ?? []).filter((button) => !button.disabled);
    const next = target === "stepper" ? buttons.at(-1) : target === "add" ? buttons[0] : undefined;
    (next ?? cardRef.current)?.focus();
  });

  return (
    <div
      ref={cardRef}
      role="group"
      aria-label={tier.name}
      tabIndex={-1}
      className={cn(
        // The second pixel of the selected border is an inset ring, so the border can fade in and out
        "relative flex flex-col rounded-lg border bg-card p-6 transition-[border-color,box-shadow] duration-[140ms] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        selected
          ? "border-primary shadow-[inset_0_0_0_1px_var(--primary),0_10px_15px_-3px_var(--primary-tint)]"
          : "border-border shadow-[inset_0_0_0_0_transparent,0_0_0_0_transparent] hover:border-border-accent",
      )}
    >
      <div className="flex w-full items-start justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn("type-title-lg", soldOut ? "text-muted-foreground" : "text-foreground")}>{tier.name}</span>
            {soldOut ? (
              <Badge tone="danger">Sold out</Badge>
            ) : selected ? (
              <Badge tone="selected" className="animate-[stamp-on_200ms_var(--ease-snap)_backwards]">
                Added
              </Badge>
            ) : stock === "low" ? (
              <Badge tone="warning" dot>
                Low stock · {tier.remaining} left
              </Badge>
            ) : null}
          </span>
          {tier.description && <span className="type-body-sm text-muted-foreground">{tier.description}</span>}
        </span>

        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="flex items-baseline gap-2">
            <span className={cn("type-price transition-colors duration-[140ms]", soldOut ? "text-muted-foreground" : selected ? "text-primary" : "text-foreground")}>
              {formatTokenAmount(tier.price, usdcDecimals)}
            </span>
            <span className="type-body-sm text-muted-foreground">USDC</span>
          </span>
          <span className="type-label-sm text-muted-foreground">{soldOut ? "None left" : `${tier.remaining.toLocaleString("en-US")} left`}</span>
        </span>
      </div>

      {soldOut && selected && (
        // Sold out while in the order: the order summary says so, and this takes it out
        <div className="mt-4 flex items-center justify-between gap-4 border-t border-border pt-4">
          <span className="type-body-sm text-muted-foreground">In your order, but none are left</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              focusNext.current = "card";
              onQuantityChange(0);
            }}
            disabled={disabled}
            aria-label={`Remove ${tier.name}`}
          >
            Remove
          </Button>
        </div>
      )}

      {!soldOut && (
        <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
          <div ref={controlsRef} className="flex min-h-9 items-center justify-between gap-4">
            <span className="flex items-center gap-2 type-body-md-strong text-foreground">
              <Users className="size-4 text-primary" aria-hidden="true" />
              Quantity
            </span>
            {selected ? (
              <QuantityStepper
                value={quantity}
                min={0}
                max={Math.max(maxQuantity, quantity)}
                onChange={(value) => {
                  if (value === 0) focusNext.current = "add";
                  onQuantityChange(value);
                }}
                disabled={disabled}
                label={`${tier.name} tickets`}
              />
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  focusNext.current = "stepper";
                  onQuantityChange(1);
                }}
                disabled={disabled || maxQuantity < 1}
                aria-label={`Add ${tier.name}`}
              >
                <Plus aria-hidden="true" /> Add
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Ticket-stub notches on both sides: punched in while the type is in the order, gone when it isn't */}
      <span
        className={cn(
          "pointer-events-none absolute top-1/2 -left-[10px] size-[18px] -translate-y-1/2 rounded-full border-r-2 border-primary bg-background transition-transform duration-[180ms] ease-[var(--ease-snap)]",
          selected ? "scale-100" : "scale-0",
        )}
        aria-hidden="true"
      />
      <span
        className={cn(
          "pointer-events-none absolute top-1/2 -right-[10px] size-[18px] -translate-y-1/2 rounded-full border-l-2 border-primary bg-background transition-transform duration-[180ms] ease-[var(--ease-snap)]",
          selected ? "scale-100" : "scale-0",
        )}
        aria-hidden="true"
      />
    </div>
  );
}
