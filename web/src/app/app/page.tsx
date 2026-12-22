import { Suspense } from "react";
import { YieldXApp } from "@/components/YieldXApp";
import { getMarketsSnapshot } from "@/lib/markets";

export const dynamic = "force-dynamic";

export default async function AppRoutePage() {
  const initialData = await getMarketsSnapshot({ timeoutMs: 2500 })
    .then((r) => r?.data ?? null)
    .catch(() => null);

  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-xs text-fgMuted">
          Loading YieldX Vaults…
        </div>
      }
    >
      <YieldXApp initialData={initialData} />
    </Suspense>
  );
}
