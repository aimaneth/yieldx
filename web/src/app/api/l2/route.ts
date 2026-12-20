import { NextRequest, NextResponse } from "next/server";
import { fetchSingleL2Book, type L2Metrics } from "@/lib/hyperliquid";

export const dynamic = "force-dynamic";

const COIN_RE = /^[A-Za-z0-9:_-]{1,24}$/;
const CACHE_TTL_MS = 10_000;
const MAX_CACHE_ENTRIES = 64;

const l2Cache = new Map<string, { l2: L2Metrics | null; ts: number }>();

export async function GET(req: NextRequest) {
  const coin = req.nextUrl.searchParams.get("coin") || "";
  if (!COIN_RE.test(coin)) {
    return NextResponse.json({ error: "Invalid market coin identifier" }, { status: 400 });
  }

  const now = Date.now();
  const hit = l2Cache.get(coin);
  if (hit && now - hit.ts < CACHE_TTL_MS) {
    return NextResponse.json(
      {
        coin,
        l2: hit.l2,
        cached: true,
        fetchedAt: new Date(hit.ts).toISOString(),
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=8, stale-while-revalidate=15",
        },
      }
    );
  }

  const l2 = await fetchSingleL2Book(coin);
  if (l2Cache.size >= MAX_CACHE_ENTRIES && !l2Cache.has(coin)) {
    const oldest = l2Cache.keys().next().value;
    if (oldest !== undefined) l2Cache.delete(oldest);
  }
  l2Cache.set(coin, { l2, ts: now });

  return NextResponse.json(
    {
      coin,
      l2,
      cached: false,
      fetchedAt: new Date(now).toISOString(),
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=8, stale-while-revalidate=15",
      },
    }
  );
}
