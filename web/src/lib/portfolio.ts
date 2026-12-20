export interface VaultPosition {
  coin: string;
  symbol: string;
  logoUrl: string;
  shares: number;
  depositedUsd: number;
  spotUsd: number;
  shortUsd: number;
  unhedgedUsd: number;
  lastNonce: number;
  updatedAt: string;
}

export interface ActivityItem {
  id: string;
  type: "DEPOSIT" | "WITHDRAW" | "REPLAY_BLOCKED";
  coin: string;
  symbol: string;
  amountUsd: number;
  nonce?: number;
  status: string;
  timestamp: string;
}

export interface PortfolioState {
  positions: Record<string, VaultPosition>;
  activities: ActivityItem[];
}

function keyFor(address?: string | null): string {
  const suffix = address ? address.toLowerCase() : "guest";
  return `yieldx-portfolio-v2:${suffix}`;
}

export function loadPortfolio(address?: string | null): PortfolioState {
  if (typeof window === "undefined") return { positions: {}, activities: [] };
  try {
    const raw = localStorage.getItem(keyFor(address));
    if (!raw) return { positions: {}, activities: [] };
    const parsed = JSON.parse(raw) as PortfolioState;
    return {
      positions: parsed.positions ?? {},
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
    };
  } catch {
    return { positions: {}, activities: [] };
  }
}

export function savePortfolio(state: PortfolioState, address?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(keyFor(address), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}
