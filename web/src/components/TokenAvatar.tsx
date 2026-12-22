"use client";

import { useEffect, useRef, useState } from "react";

interface TokenAvatarProps {
  src?: string | null;
  symbol: string;
  size?: number;
  className?: string;
}

export function TokenAvatar({ src, symbol, size = 24, className = "" }: TokenAvatarProps) {
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setFailed(false);
    // Catch images that already errored during SSR before React hydrated onError
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth === 0) {
      setFailed(true);
    }
  }, [src]);

  const label = (symbol || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  const fontSize = Math.max(8, Math.round(size * 0.36));

  if (!src || failed) {
    return (
      <span
        style={{ width: size, height: size, fontSize }}
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-elevated font-mono font-medium text-fgSecondary select-none ${className}`}
        title={symbol}
      >
        {label}
      </span>
    );
  }

  return (
    <span
      style={{ width: size, height: size, fontSize }}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-elevated font-mono font-medium text-fgSecondary select-none ${className}`}
    >
      <span aria-hidden="true">{label}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt={symbol}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="absolute inset-0 h-full w-full rounded-full object-cover"
        loading="eager"
        decoding="async"
      />
    </span>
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
