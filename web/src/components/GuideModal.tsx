"use client";

import Link from "next/link";
import { ArrowRight, ShieldCheck, X } from "lucide-react";

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
  showLaunchCta?: boolean;
}

const STEPS = [
  {
    num: "01",
    title: "Deposit USDC once",
    body: "You receive a vault receipt token (like yxNVDA). It automatically grows in value as hourly yield arrives — no claiming or manual trades.",
  },
  {
    num: "02",
    title: "Auto-hedged 24/7 ($0 stock risk)",
    body: "Half buys tokenized spot stock on Elysium. Half backs a 1× short perpetual on Hyperliquid. If the stock rises or falls, both sides cancel out.",
  },
  {
    num: "03",
    title: "Protected by dual live guards",
    body: "EL1Read checks HyperCore 70ms orderbook depth & margin every block, while CoinGecko Pro verifies Elysium pool liquidity and independent prices.",
  },
];

export function GuideModal({ open, onClose, showLaunchCta = false }: GuideModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm md:items-center md:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl bg-surface p-6 shadow-2xl pb-safe md:rounded-3xl md:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <span className="inline-block rounded-full bg-inset px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fgSecondary">
              Plain-English Guide
            </span>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-fg">
              How YieldX Works
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close guide"
            className="rounded-xl bg-inset p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          {STEPS.map((s) => (
            <div key={s.num} className="rounded-2xl bg-inset p-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-cta font-mono text-[10px] font-semibold text-ctaFg">
                  {s.num}
                </span>
                <h3 className="text-sm font-medium text-fg">{s.title}</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-fgSecondary">{s.body}</p>
            </div>
          ))}
        </div>

        <div
          className="mt-4 flex items-center gap-2.5 rounded-2xl p-3.5 text-xs text-success"
          style={{ backgroundColor: "var(--success-bg)" }}
        >
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            Non-custodial: the trade-only HyperCore API agent can place or cancel orders, never
            withdraw funds.
          </span>
        </div>

        <div className="mt-5 flex gap-2.5">
          {showLaunchCta ? (
            <>
              <button
                onClick={onClose}
                className="flex-1 rounded-xl bg-inset py-3 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
              >
                Close
              </button>
              <Link
                href="/app"
                onClick={onClose}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cta py-3 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
              >
                Launch Vaults
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          ) : (
            <button
              onClick={onClose}
              className="w-full rounded-xl bg-cta py-3 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
            >
              Got It
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
