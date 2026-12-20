import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const HL_INFO_URL = "https://api.hyperliquid.xyz/info";

interface RawFundingRow {
  coin: string;
  fundingRate: string;
  premium: string;
  time: number;
}

const rawCache = new Map<string, { rows: RawFundingRow[]; ts: number }>();
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 48;
const COIN_RE = /^[A-Za-z0-9:_-]{1,20}$/;

function finiteClamp(raw: string | null, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

async function fetchFundingRows(coin: string, days: number): Promise<RawFundingRow[]> {
  const key = `${coin}:${days}`;
  const hit = rawCache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
    return hit.rows;
  }

  const startTime = Date.now() - days * 24 * 3600 * 1000;
  const res = await fetch(HL_INFO_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "fundingHistory", coin, startTime }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!res.ok) return [];
  const json = await res.json();
  const rows = Array.isArray(json) ? (json as RawFundingRow[]) : [];

  if (rawCache.size >= MAX_CACHE_ENTRIES && !rawCache.has(key)) {
    const oldestKey = rawCache.keys().next().value;
    if (oldestKey !== undefined) rawCache.delete(oldestKey);
  }
  rawCache.set(key, { rows, ts: Date.now() });
  return rows;
}

export async function GET(req: NextRequest) {
  const coin = req.nextUrl.searchParams.get("coin") || "HYPE";
  if (!COIN_RE.test(coin)) {
    return NextResponse.json({ error: "Invalid market coin identifier" }, { status: 400 });
  }
  const deposit = finiteClamp(req.nextUrl.searchParams.get("deposit"), 100, 10_000_000, 50_000);
  const days = Math.round(finiteClamp(req.nextUrl.searchParams.get("days"), 1, 30, 21));

  try {
    const rows = await fetchFundingRows(coin, days);
    if (rows.length === 0) {
      return NextResponse.json({
        coin,
        deposit,
        daysRequested: days,
        hoursCount: 0,
        daysCovered: 0,
        realizedAprPct: 0,
        positiveHoursPct: 0,
        totalReturnPct: 0,
        earnedUsd: 0,
        worstHourUsd: 0,
        maxDrawdownPct: 0,
        series: [],
        source: "Hyperliquid fundingHistory",
      });
    }

    const sorted = [...rows].sort((a, b) => a.time - b.time);
    const shortLegUsd = deposit / 2;

    let cumRate = 0;
    let posCount = 0;
    let worstHourUsd = 0;
    const allPoints: Array<{ timestamp: number; cumulativeUsd: number; hourlyRateBps: number }> = [];

    for (const r of sorted) {
      const rate = Number(r.fundingRate || 0);
      if (!Number.isFinite(rate)) continue;
      cumRate += rate;
      if (rate > 0) posCount++;
      const hourUsd = shortLegUsd * rate;
      if (hourUsd < worstHourUsd) worstHourUsd = hourUsd;
      allPoints.push({
        timestamp: r.time,
        cumulativeUsd: Number((shortLegUsd * cumRate).toFixed(2)),
        hourlyRateBps: Number((rate * 10_000).toFixed(3)),
      });
    }

    const hoursCount = allPoints.length;
    const daysCovered = Number(
      ((sorted[sorted.length - 1].time - sorted[0].time) / (24 * 3600 * 1000)).toFixed(1)
    );
    const realizedAprPct = hoursCount > 0 ? Number(((cumRate / hoursCount) * 24 * 365 * 100).toFixed(2)) : 0;
    const positiveHoursPct = hoursCount > 0 ? Math.round((posCount / hoursCount) * 100) : 0;
    const totalReturnPct = Number((cumRate * 100).toFixed(3));
    const earnedUsd = Number((shortLegUsd * cumRate).toFixed(2));

    // Downsample to <= 48 crisp chart points while keeping first & last point exact
    const maxPts = 48;
    const series =
      allPoints.length <= maxPts
        ? allPoints
        : allPoints.filter(
            (_, idx) => idx === 0 || idx === allPoints.length - 1 || idx % Math.ceil(allPoints.length / maxPts) === 0
          );

    return NextResponse.json({
      coin,
      deposit,
      daysRequested: days,
      hoursCount,
      daysCovered,
      realizedAprPct,
      positiveHoursPct,
      totalReturnPct,
      earnedUsd,
      worstHourUsd: Number(worstHourUsd.toFixed(2)),
      maxDrawdownPct: 0,
      series,
      source: "Hyperliquid fundingHistory",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load funding history" },
      { status: 500 }
    );
  }
}
