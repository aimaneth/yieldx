"use client";

import { useEffect, useState } from "react";

interface TokenAvatarProps {
  src?: string | null;
  symbol: string;
  size?: number;
  className?: string;
}

export function TokenAvatar({ src, symbol, size = 24, className = "" }: TokenAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const label = (symbol || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";

  if (!src || failed) {
    return (
      <span
        style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.36)) }}
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-elevated font-mono font-medium text-fgSecondary select-none ${className}`}
        title={symbol}
      >
        {label}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={symbol}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
      className={`inline-block shrink-0 rounded-full bg-inset object-cover select-none ${className}`}
      loading="lazy"
    />
  );
}

interface PoolPairAvatarProps {
  baseSrc?: string | null;
  baseSymbol: string;
  quoteSrc?: string | null;
  quoteSymbol: string;
  size?: number;
}

export function PoolPairAvatar({
  baseSrc,
  baseSymbol,
  quoteSrc,
  quoteSymbol,
  size = 22,
}: PoolPairAvatarProps) {
  return (
    <span className="inline-flex shrink-0 items-center">
      <TokenAvatar src={baseSrc} symbol={baseSymbol} size={size} className="z-10" />
      <TokenAvatar src={quoteSrc} symbol={quoteSymbol} size={size} className="-ml-2" />
    </span>
  );
}
