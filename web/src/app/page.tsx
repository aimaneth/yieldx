import { LandingPage } from "@/components/LandingPage";
import { getMarketsSnapshot } from "@/lib/markets";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialData = await getMarketsSnapshot({ timeoutMs: 2500 })
    .then((r) => r?.data ?? null)
    .catch(() => null);

  return <LandingPage initialData={initialData} />;
}
