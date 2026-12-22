import type { Hip3Market } from "@/lib/hyperliquid";
import type { CoinGeckoData } from "@/lib/coingecko";
import type { ElysiumRpcStatus } from "@/lib/elysium";
import type { CrossVenueArb, YxUsdStrategy } from "@/lib/strategies";
import type { MarketRegimeInfo } from "@/lib/vaultEngine";

export interface MarketsPayload {
  timestamp: string;
  regime: MarketRegimeInfo;
  elysium: ElysiumRpcStatus;
  hyperliquid: {
    markets: Hip3Market[];
    fetchedAt: string;
    cached: boolean;
    error?: string;
  };
  coingecko: CoinGeckoData;
  yxUsd: YxUsdStrategy;
  crossVenueArbs: CrossVenueArb[];
}

export function fmtUsd(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return "$0";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

export function fmtCompactUsd(n: number): string {
  if (!Number.isFinite(n)) return "$0";
  if (Math.abs(n) >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

export function shortHash(h: string, start = 6, end = 4): string {
  if (!h || h.length <= start + end + 3) return h;
  return `${h.slice(0, start)}…${h.slice(-end)}`;
}
