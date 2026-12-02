"use client";

import { Trash2 } from "lucide-react";
import { useMemo } from "react";

import { FlapText, MotionRows, RowCell, Unfold } from "@/components/motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { shortAddress } from "@/lib/format";
import { newestFirst } from "@/lib/organizer-manage";

interface WalletEntry {
  id: string;
  wallet: string;
  synced_to_chain: boolean;
  created_at: string;
}

interface WalletListProps {
  entries: WalletEntry[];
  loading: boolean;
  loadingText: string;
  emptyText: string;
  /** The wallet whose removal is being sent */
  removing: string | null;
  locked: boolean;
  onRemove: (wallet: string) => void;
}

// The guest list's and the scanners' wallets (#191, #194), newest first. Wallets added now open in at
// the top and push the others down (300 ms); a removed one folds away (200 ms) and the rows below
// move up. "Pending" flips to "On-chain" once the listener has seen the wallet on the chain (#443).
// The first rows show at once, and the empty note opens and closes with the list.
export function WalletList({ entries, loading, loadingText, emptyText, removing, locked, onRemove }: WalletListProps) {
  // The same array while the entries don't change, so the rows only move when they do
  const rows = useMemo(() => newestFirst(entries), [entries]);

  if (loading) {
    return (
      <p className="type-body-sm text-muted-foreground" role="status">
        {loadingText}
      </p>
    );
  }

  return (
    <div>
      <Unfold open={entries.length === 0}>
        <p className="rounded-md border border-dashed border-border px-4 py-6 text-center type-body-sm text-secondary-foreground">{emptyText}</p>
      </Unfold>
      {/* Hidden once it has no rows left, after the last one has folded away */}
      <ul className="divide-y divide-border rounded-md border border-border empty:hidden">
        <MotionRows as="li" items={rows} itemKey={(entry) => entry.id} rowClassName="px-4 py-3">
          {(entry) => (
            <RowCell>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono type-body-sm text-foreground" title={entry.wallet}>
                    {shortAddress(entry.wallet)}
                  </span>
                  <Badge tone={entry.synced_to_chain ? "success" : "warning"}>
                    <FlapText text={entry.synced_to_chain ? "On-chain" : "Pending"} stagger={20} />
                  </Badge>
                </div>
                <Button variant="ghost" size="sm" onClick={() => onRemove(entry.wallet)} disabled={locked} loading={removing === entry.wallet}>
                  <Trash2 aria-hidden="true" />
                  Remove
                </Button>
              </div>
            </RowCell>
          )}
        </MotionRows>
      </ul>
    </div>
  );
}
