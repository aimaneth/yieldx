"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { CATEGORY_SHORT_LABEL } from "@/lib/hyperliquid";
import type { YxUsdSleeve } from "@/lib/strategies";
import { TokenAvatar } from "./TokenAvatar";

interface ExposureTooltipProps {
  sleeves: YxUsdSleeve[];
  avatarSize?: number;
  ringBgClass?: string;
  align?: "left" | "center" | "right";
}

export function ExposureTooltip({
  sleeves,
  avatarSize = 20,
  ringBgClass = "bg-surface",
  align = "center",
}: ExposureTooltipProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; transformX: string } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (align === "left") {
      setPos({ top: rect.bottom + 8, left: rect.left, transformX: "0%" });
    } else if (align === "right") {
      setPos({ top: rect.bottom + 8, left: rect.right, transformX: "-100%" });
    } else {
      setPos({ top: rect.bottom + 8, left: rect.left + rect.width / 2, transformX: "-50%" });
    }
  };

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (sleeves.length === 0) return null;

  const extra = Math.max(0, sleeves.length - 4);
  const overlapClass = avatarSize >= 22 ? "-space-x-2" : "-space-x-1.5";

  return (
    <div
      ref={triggerRef}
      className="inline-flex cursor-pointer items-center"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          updatePosition();
          setOpen(true);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setOpen(false);
      }}
      onClick={(e) => {
        // Mobile tap opens the safe bottom sheet instead of navigating the parent row
        if (typeof window !== "undefined" && window.innerWidth < 640) {
          e.stopPropagation();
          setOpen(true);
        }
      }}
    >
      <div className={`flex ${overlapClass}`}>
        {sleeves.slice(0, 4).map((s) => (
          <span key={s.coin} className={`inline-flex rounded-full p-0.5 ${ringBgClass}`}>
            <TokenAvatar src={s.logoUrl} symbol={s.symbol} size={avatarSize} />
          </span>
        ))}
      </div>
      {extra > 0 && (
        <span className="ml-1.5 font-mono text-[11px] text-fgMuted">+{extra}</span>
      )}

      {/* Desktop portaled fixed popover (never clips inside overflow-auto tables) */}
      {open &&
        mounted &&
        pos &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[120] hidden w-64 rounded-xl bg-elevated p-3.5 text-left shadow-2xl sm:block"
            style={{
              top: pos.top,
              left: pos.left,
              transform: `translateX(${pos.transformX})`,
            }}
          >
            <div className="mb-2.5 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-fg">Live Exposure</span>
              <span className="font-mono text-fgMuted">{sleeves.length} vaults</span>
            </div>
            <div className="space-y-2">
              {sleeves.map((s) => (
                <div key={s.coin} className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex min-w-0 items-center gap-2">
                    <TokenAvatar src={s.logoUrl} symbol={s.symbol} size={18} />
                    <span className="truncate font-medium text-fg">{s.symbol}</span>
                    <span className="text-[10px] text-fgMuted">
                      {CATEGORY_SHORT_LABEL[s.category]}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
                    <span className="text-fgSecondary">{s.weightPct}%</span>
                    <span className={s.fundingAprPct > 0 ? "text-success" : "text-fgMuted"}>
                      {s.fundingAprPct > 0 ? "+" : ""}
                      {s.fundingAprPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>,
          document.body
        )}

      {/* Mobile portaled bottom sheet */}
      {open &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-end bg-black/45 p-4 pb-[calc(76px+max(0.75rem,env(safe-area-inset-bottom)))] backdrop-blur-[1px] sm:hidden"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <div
              role="tooltip"
              className="w-full rounded-2xl bg-elevated p-4 text-left shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-fg">Live Exposure</div>
                  <div className="text-[10px] text-fgMuted">{sleeves.length} active delta-neutral sleeves</div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close exposure"
                  className="rounded-lg bg-inset p-1.5 text-fgMuted"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-2.5">
                {sleeves.map((s) => (
                  <div key={s.coin} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <TokenAvatar src={s.logoUrl} symbol={s.symbol} size={22} />
                      <span className="truncate font-medium text-fg">{s.symbol}</span>
                      <span className="text-[10px] text-fgMuted">
                        {CATEGORY_SHORT_LABEL[s.category]}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 font-mono tabular-nums">
                      <span className="text-fgSecondary">{s.weightPct}%</span>
                      <span className={s.fundingAprPct > 0 ? "text-success" : "text-fgMuted"}>
                        {s.fundingAprPct > 0 ? "+" : ""}
                        {s.fundingAprPct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
