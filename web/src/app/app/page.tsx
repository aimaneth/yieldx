import { Suspense } from "react";
import { YieldXApp } from "@/components/YieldXApp";

export default function AppRoutePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-xs text-fgMuted">
          Loading YieldX Vaults…
        </div>
      }
    >
      <YieldXApp />
    </Suspense>
  );
}
