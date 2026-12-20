import { NextResponse } from "next/server";
import { fetchHip3Markets } from "@/lib/hyperliquid";
import { fetchCoinGeckoElysiumData } from "@/lib/coingecko";
import { fetchElysiumTestnetStatus } from "@/lib/elysium";
import { detectUsEquityRegime } from "@/lib/vaultEngine";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 12_000;

interface MarketsResponse {
  timestamp: string;
  regime: ReturnType<typeof detectUsEquityRegime>;
  elysium: Awaited<ReturnType<typeof fetchElysiumTestnetStatus>>;
  hyperliquid: Awaited<ReturnType<typeof fetchHip3Markets>>;
  coingecko: Awaited<ReturnType<typeof fetchCoinGeckoElysiumData>>;
}

let cachedPayload: { data: MarketsResponse; ts: number } | null = null;
let inflight: Promise<MarketsResponse> | null = null;

async function loadMarkets(): Promise<MarketsResponse> {
  const [hl, cg, elysium] = await Promise.all([
    fetchHip3Markets(),
    fetchCoinGeckoElysiumData(),
    fetchElysiumTestnetStatus(),
  ]);

  return {
    timestamp: new Date().toISOString(),
    regime: detectUsEquityRegime(new Date()),
    elysium,
    hyperliquid: hl,
    coingecko: cg,
  };
}

export async function GET() {
  const now = Date.now();
  if (cachedPayload && now - cachedPayload.ts < CACHE_TTL_MS) {
    return NextResponse.json(cachedPayload.data, {
      headers: {
        "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
        "X-YieldX-Cache": "HIT",
      },
    });
  }

  if (!inflight) {
    inflight = loadMarkets()
      .then((data) => {
        cachedPayload = { data, ts: Date.now() };
        return data;
      })
      .finally(() => {
        inflight = null;
      });
  }

  const payload = await inflight;
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
      "X-YieldX-Cache": "MISS",
    },
  });
}
