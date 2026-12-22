"use client";

import { Check, ExternalLink, Loader2, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { TokenAvatar } from "./TokenAvatar";
import { YieldXLogo } from "./YieldXLogo";
import { fmtUsd } from "./types";

export type TxModalPhase = "REVIEW" | "EXECUTING" | "SUCCESS" | "ERROR";
export type TxStrategyKind = "basis" | "meta" | "arb";

interface TxModalProps {
  open: boolean;
  onClose: () => void;
  mode: "DEPOSIT" | "WITHDRAW";
  phase: TxModalPhase;
  strategyKind?: TxStrategyKind;
  shareSymbolOverride?: string;
  leg1Label?: string;
  leg1Value?: string;
  leg2Label?: string;
  leg2Value?: string;
  useBrandIcon?: boolean;
  symbol: string;
  coin: string;
  logoUrl?: string | null;
  usdcLogoUrl?: string | null;
  amountUsd: number;
  effectiveLegUsd: number;
  bindingConstraint: string;
  estYearlyYieldUsd: number;
  activeStep: number; // 0..3
  nonce: number;
  outcomeLabel: string;
  unhedgedDeltaUsd: number;
  errorMsg?: string | null;
  newBalanceShares: number;
  explorerUrl?: string | null;
  isOnChain?: boolean;
  onConfirm: () => void;
}

const DEPOSIT_STEPS: Record<TxStrategyKind, string[]> = {
  basis: [
    "Checking EL1Read & CoinGecko guards",
    "Buying tokenized spot stock on Elysium",
    "Emitting CoreWriter short intent",
    "Settling HyperCore callback nonce",
  ],
  meta: [
    "Evaluating active sleeve basis & caps",
    "Checking CoinGecko & EL1Read guards",
    "Allocating USDC across active sleeves",
    "Minting yxUSD meta-vault shares",
  ],
  arb: [
    "Checking dual-venue EL1Read freshness",
    "Verifying mark parity & ±25bps depth",
    "Emitting paired Long + Short intents",
    "Reconciling dual HyperCore callbacks",
  ],
};

const WITHDRAW_STEPS = [
  "Checking live HyperCore position",
  "Emitting reduce-only buy intent",
  "Exiting spot stock on Elysium AMM",
  "Returning USDC to wallet",
];

export function TxModal({
  open,
  onClose,
  mode,
  phase,
  strategyKind = "basis",
  shareSymbolOverride,
  leg1Label,
  leg1Value,
  leg2Label,
  leg2Value,
  useBrandIcon = false,
  symbol,
  coin,
  logoUrl,
  usdcLogoUrl,
  amountUsd,
  effectiveLegUsd,
  bindingConstraint,
  estYearlyYieldUsd,
  activeStep,
  nonce,
  outcomeLabel,
  unhedgedDeltaUsd,
  errorMsg,
  newBalanceShares,
  explorerUrl,
  isOnChain = false,
  onConfirm,
}: TxModalProps) {
  if (!open) return null;

  const shareSymbol = shareSymbolOverride ?? `yx${symbol}`;
  const execSteps = mode === "DEPOSIT" ? DEPOSIT_STEPS[strategyKind] : WITHDRAW_STEPS;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm md:items-center md:p-4"
      onClick={phase === "EXECUTING" ? undefined : onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl bg-surface p-6 shadow-2xl pb-safe md:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-elevated md:hidden" />
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {useBrandIcon ? (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cta text-ctaFg">
                <YieldXLogo className="h-4 w-4" />
              </div>
            ) : (
              <TokenAvatar src={logoUrl} symbol={symbol} size={32} />
            )}
            <div>
              <h2 className="text-base font-semibold text-fg">
                {phase === "REVIEW"
                  ? mode === "DEPOSIT"
                    ? `Confirm ${symbol} Deposit`
                    : `Confirm ${symbol} Withdrawal`
                  : phase === "EXECUTING"
                    ? strategyKind === "meta"
                      ? "Allocating yxUSD Sleeves"
                      : strategyKind === "arb"
                        ? "Executing Paired Arb Cycle"
                        : "Executing Hedge Cycle"
                    : phase === "ERROR"
                      ? "Guard Halted Transaction"
                      : "Position Confirmed"}
              </h2>
              <p className="text-[11px] text-fgMuted">
                {coin} · {shareSymbol}
              </p>
            </div>
          </div>
          {phase !== "EXECUTING" && (
            <button
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-xl bg-inset p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {phase === "REVIEW" && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-inset p-4">
              <div className="text-[11px] uppercase tracking-wider text-fgMuted">
                {mode === "DEPOSIT" ? "You Deposit" : "You Redeem"}
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="font-mono text-2xl font-medium text-fg tabular-nums">
                  {mode === "DEPOSIT"
                    ? fmtUsd(amountUsd)
                    : `${amountUsd.toLocaleString()} ${shareSymbol}`}
                </span>
                {mode !== "DEPOSIT" && useBrandIcon ? (
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cta text-ctaFg">
                    <YieldXLogo className="h-3.5 w-3.5" />
                  </div>
                ) : (
                  <TokenAvatar
                    src={mode === "DEPOSIT" ? usdcLogoUrl : logoUrl}
                    symbol={mode === "DEPOSIT" ? "USDC" : shareSymbol}
                    size={24}
                  />
                )}
              </div>
            </div>

            <div className="space-y-2.5 px-1 text-xs">
              {mode === "DEPOSIT" ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">{leg1Label ?? "Spot leg (Elysium)"}</span>
                    <span className="font-mono text-fg tabular-nums">
                      {leg1Value ?? `+${fmtUsd(effectiveLegUsd)} ${symbol}`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">{leg2Label ?? "Short perp (HyperCore)"}</span>
                    <span className="font-mono text-fg tabular-nums">
                      {leg2Value ?? `−${fmtUsd(effectiveLegUsd)} ${coin}`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Sizing cap applied</span>
                    <span className="font-mono text-fgSecondary">{bindingConstraint}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Stock price risk</span>
                    <span className="font-mono font-medium text-success">$0 · Neutral</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Est. yearly yield</span>
                    <span className="font-mono font-medium text-success tabular-nums">
                      +{fmtUsd(estYearlyYieldUsd)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">You receive</span>
                    <span className="font-mono font-medium text-fg tabular-nums">
                      {fmtUsd(amountUsd)} USDC
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Execution route</span>
                    <span className="text-fgSecondary">Reduce-only + AMM unwind</span>
                  </div>
                </>
              )}
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                onClick={onClose}
                className="flex-1 rounded-xl bg-inset py-3 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
              >
                Cancel
              </button>
              <button
                onClick={onConfirm}
                className="flex-[1.5] rounded-xl bg-cta py-3 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
              >
                {mode === "DEPOSIT"
                  ? isOnChain
                    ? "Sign & Deposit (99801)"
                    : "Confirm Preview"
                  : isOnChain
                    ? "Sign & Withdraw (99801)"
                    : "Confirm Withdraw"}
              </button>
            </div>
          </div>
        )}

        {phase === "EXECUTING" && (
          <div className="space-y-2.5 py-2">
            {execSteps.map((label, idx) => {
              const done = idx < activeStep;
              const current = idx === activeStep;
              return (
                <div
                  key={label}
                  className={`flex items-center gap-3 rounded-xl p-3.5 text-xs transition ${
                    done ? "bg-inset text-fg" : current ? "bg-elevated text-fg" : "bg-inset/60 text-fgMuted"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      done ? "text-success" : current ? "bg-cta text-ctaFg" : "bg-elevated text-fgMuted"
                    }`}
                    style={done ? { backgroundColor: "var(--success-bg)" } : undefined}
                  >
                    {done ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : current ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <span className="font-mono text-[10px]">{idx + 1}</span>
                    )}
                  </span>
                  <span className={current ? "font-medium" : ""}>
                    {idx === 2 && mode === "DEPOSIT" ? `${label} (#${nonce})` : label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {phase === "ERROR" && (
          <div className="space-y-4">
            <div
              className="flex items-start gap-3 rounded-2xl p-4 text-xs text-danger"
              style={{ backgroundColor: "var(--danger-bg)" }}
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">Execution Safely Blocked</div>
                <div className="mt-1 opacity-90">{errorMsg}</div>
              </div>
            </div>
            <button
              onClick={onClose}
              className="w-full rounded-xl bg-cta py-3 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
            >
              Close
            </button>
          </div>
        )}

        {phase === "SUCCESS" && (
          <div className="space-y-4">
            <div
              className={`flex items-center gap-3 rounded-2xl p-4 text-xs ${
                unhedgedDeltaUsd === 0 ? "text-success" : "text-danger"
              }`}
              style={{
                backgroundColor:
                  unhedgedDeltaUsd === 0 ? "var(--success-bg)" : "var(--danger-bg)",
              }}
            >
              {unhedgedDeltaUsd === 0 ? (
                <ShieldCheck className="h-5 w-5 shrink-0" />
              ) : (
                <ShieldAlert className="h-5 w-5 shrink-0" />
              )}
              <div>
                <div className="font-semibold">
                  {mode === "DEPOSIT"
                    ? unhedgedDeltaUsd === 0
                      ? `Hedged & Earning (${outcomeLabel})`
                      : `Partial Fill Tracked (${outcomeLabel})`
                    : "Withdrawal Settled"}
                </div>
                <div className="mt-0.5 font-mono text-[11px] opacity-90">
                  {mode === "DEPOSIT"
                    ? `Nonce #${nonce} · Unhedged delta: ${fmtUsd(unhedgedDeltaUsd)}`
                    : `${fmtUsd(amountUsd)} USDC unlocked`}
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-2xl bg-inset p-4 text-xs">
              <div className="flex justify-between">
                <span className="text-fgMuted">Updated Vault Balance</span>
                <span className="font-mono font-medium text-fg tabular-nums">
                  {newBalanceShares.toLocaleString()} {shareSymbol}
                </span>
              </div>
              {mode === "DEPOSIT" && (
                <div className="flex justify-between">
                  <span className="text-fgMuted">Hedged Short Leg</span>
                  <span className="font-mono text-fg tabular-nums">
                    {fmtUsd(Math.max(0, effectiveLegUsd - unhedgedDeltaUsd))}
                  </span>
                </div>
              )}
            </div>

            {explorerUrl && (
              <a
                href={explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between rounded-xl bg-inset px-4 py-3 text-xs font-medium text-fg transition hover:bg-elevated"
              >
                <span>View transaction on Elysium Explorer</span>
                <ExternalLink className="h-3.5 w-3.5 text-fgMuted" />
              </a>
            )}

            <button
              onClick={onClose}
              className="w-full rounded-xl bg-cta py-3 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
