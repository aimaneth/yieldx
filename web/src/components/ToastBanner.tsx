"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Info, X } from "lucide-react";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "success" | "info" | "danger";
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || toasts.length === 0) return null;

  return createPortal(
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 top-16 z-[120] flex flex-col items-center gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:top-auto md:items-end"
    >
      {toasts.map((t) => {
        const tone = t.tone ?? "info";
        return (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-2xl bg-elevated px-3.5 py-2.5 text-xs font-medium text-fg shadow-2xl"
          >
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                tone === "success"
                  ? "text-success"
                  : tone === "danger"
                    ? "text-danger"
                    : "bg-inset text-fgMuted"
              }`}
              style={
                tone === "success"
                  ? { backgroundColor: "var(--success-bg)" }
                  : tone === "danger"
                    ? { backgroundColor: "var(--danger-bg)" }
                    : undefined
              }
            >
              {tone === "success" ? (
                <Check className="h-3 w-3" />
              ) : tone === "danger" ? (
                <AlertCircle className="h-3 w-3" />
              ) : (
                <Info className="h-3 w-3" />
              )}
            </span>
            <span className="min-w-0 flex-1 truncate">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded-lg p-1 text-fgMuted transition hover:bg-inset hover:text-fg"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
}
