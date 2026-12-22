"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, X } from "lucide-react";

interface InfoTooltipProps {
  title: string;
  body: string;
  align?: "left" | "center" | "right";
  label?: React.ReactNode;
}

export function InfoTooltip({ title, body, align = "center", label }: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const posClass =
    align === "left"
      ? "left-0"
      : align === "right"
        ? "right-0"
        : "left-1/2 -translate-x-1/2";

  return (
    <span
      ref={ref}
      className="relative inline-flex items-center"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setOpen(false);
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Explain ${title}`}
        className={
          label
            ? "inline-flex cursor-help items-center underline decoration-dotted decoration-fgMuted/60 underline-offset-4 transition hover:text-fg focus:outline-none"
            : "inline-flex h-4 w-4 items-center justify-center rounded-full text-fgMuted transition hover:text-fg focus:outline-none"
        }
      >
        {label ?? <HelpCircle className="h-3.5 w-3.5" />}
      </button>

      {/* Desktop anchored popover */}
      {open && (
        <span
          role="tooltip"
          className={`absolute bottom-full z-50 mb-2 hidden w-60 rounded-xl bg-elevated p-3 text-left text-[11px] font-normal normal-case tracking-normal leading-relaxed text-fg shadow-2xl sm:block ${posClass}`}
        >
          <span className="block font-semibold text-fg">{title}</span>
          <span className="mt-1 block text-fgSecondary">{body}</span>
        </span>
      )}

      {/* Mobile viewport-safe floating card (never clips off 360px edges) */}
      {open &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[115] flex items-end bg-black/40 p-4 pb-[calc(76px+max(0.75rem,env(safe-area-inset-bottom)))] backdrop-blur-[1px] sm:hidden"
            onClick={() => setOpen(false)}
          >
            <div
              role="tooltip"
              className="w-full rounded-2xl bg-elevated p-4 text-left shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-fg">{title}</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close tooltip"
                  className="rounded-lg bg-inset p-1 text-fgMuted"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">{body}</p>
            </div>
          </div>,
          document.body
        )}
    </span>
  );
}
