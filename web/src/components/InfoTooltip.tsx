"use client";

import { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

interface InfoTooltipProps {
  title: string;
  body: string;
  align?: "left" | "center" | "right";
}

export function InfoTooltip({ title, body, align = "center" }: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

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
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Explain ${title}`}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-fgMuted transition hover:text-fg focus:outline-none"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <span
          role="tooltip"
          className={`absolute bottom-full z-50 mb-2 w-60 rounded-xl bg-elevated p-3 text-left text-[11px] font-normal normal-case tracking-normal leading-relaxed text-fg shadow-2xl ${posClass}`}
        >
          <span className="block font-semibold text-fg">{title}</span>
          <span className="mt-1 block text-fgSecondary">{body}</span>
        </span>
      )}
    </span>
  );
}
