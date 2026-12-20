"use client";

import { useId, useMemo, useRef, useState } from "react";
import { fmtUsd } from "./types";

export interface ChartPoint {
  timestamp: number;
  value: number;
  subValue?: number;
}

interface DottedAreaChartProps {
  points: ChartPoint[];
  tone: "success" | "danger" | "mono";
  heightClass?: string;
  showZeroLine?: boolean;
  formatValue: (v: number) => string;
  formatSub?: (sub: number) => string;
  headerLabel: string;
  footerMode?: "dates" | "range";
}

interface XY {
  x: number;
  y: number;
}

// Monotone cubic Hermite spline (Fritsch-Carlson) so curves are smooth without overshooting flat regions
function buildSmoothPath(pts: XY[]): string {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (n === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const dx = new Array<number>(n - 1);
  const dy = new Array<number>(n - 1);
  const slopes = new Array<number>(n - 1);

  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x || 1;
    dy[i] = pts[i + 1].y - pts[i].y;
    slopes[i] = dy[i] / dx[i];
  }

  const tangents = new Array<number>(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const m0 = slopes[i - 1];
    const m1 = slopes[i];
    if (m0 * m1 <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m0 + m1) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        tangents[i] = t * a * slopes[i];
        tangents[i + 1] = t * b * slopes[i];
      }
    }
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const h = dx[i] / 3;
    const cp1x = p0.x + h;
    const cp1y = p0.y + tangents[i] * h;
    const cp2x = p1.x - h;
    const cp2y = p1.y - tangents[i + 1] * h;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function fmtShortDate(ts: number, includeTime = false): string {
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  if (includeTime) {
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function DottedAreaChart({
  points,
  tone,
  heightClass = "h-40",
  showZeroLine = false,
  formatValue,
  formatSub,
  headerLabel,
  footerMode = "dates",
}: DottedAreaChartProps) {
  const rawId = useId();
  const uid = rawId.replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const w = 520;
  const h = 152;
  const padX = 8;
  const padTop = 14;
  const padBottom = 14;
  const plotH = h - padTop - padBottom;
  const baselineY = h - padBottom;

  const geometry = useMemo(() => {
    const vals = points.map((p) => p.value);
    const minData = Math.min(...vals);
    const maxData = Math.max(...vals);
    const minVal = showZeroLine ? Math.min(0, minData) : minData;
    const maxVal = showZeroLine ? Math.max(1e-6, maxData) : maxData;
    const span = maxVal - minVal || 1;
    const padSpan = showZeroLine ? span : span * 0.08;
    const lo = showZeroLine ? minVal : minVal - padSpan;
    const hi = showZeroLine ? maxVal : maxVal + padSpan;
    const range = hi - lo || 1;

    const coords: XY[] = points.map((p, i) => ({
      x: padX + (i / Math.max(1, points.length - 1)) * (w - padX * 2),
      y: padTop + (1 - (p.value - lo) / range) * plotH,
    }));

    const linePath = buildSmoothPath(coords);
    const first = coords[0];
    const last = coords[coords.length - 1];
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

    const zeroY = padTop + (1 - (0 - lo) / range) * plotH;
    const midY = padTop + plotH * 0.5;
    const topY = Math.min(...coords.map((c) => c.y));

    return {
      coords,
      linePath,
      areaPath,
      zeroY,
      midY,
      topY,
      minData,
      maxData,
      lastVal: vals[vals.length - 1],
    };
  }, [points, showZeroLine, plotH, baselineY]);

  if (points.length < 2) {
    return (
      <div className="flex h-40 items-center justify-center rounded-xl bg-inset px-4 text-center text-xs text-fgMuted">
        No chart series available.
      </div>
    );
  }

  const colorVar =
    tone === "success" ? "var(--success)" : tone === "danger" ? "var(--danger)" : "var(--fg-primary)";
  const valueToneClass =
    tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : "text-fg";

  const activePoint = activeIndex !== null ? points[activeIndex] : null;
  const focusXY = activeIndex !== null ? geometry.coords[activeIndex] : geometry.coords[geometry.coords.length - 1];
  const midIdx = Math.floor((points.length - 1) / 2);

  function updateFromClientX(clientX: number) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(relX * (points.length - 1));
    setActiveIndex(Math.max(0, Math.min(points.length - 1, idx)));
  }

  return (
    <div className="rounded-xl bg-inset p-4">
      {/* Header Readout (updates live when hovering/scrubbing) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-fgMuted">
          {activePoint ? fmtShortDate(activePoint.timestamp, true) : headerLabel}
        </span>
        <div className="flex items-baseline gap-2">
          {activePoint && activePoint.subValue !== undefined && formatSub && (
            <span className="font-mono text-[10px] text-fgMuted tabular-nums">
              {formatSub(activePoint.subValue)}
            </span>
          )}
          <span className={`font-mono text-sm font-semibold tabular-nums ${valueToneClass}`}>
            {formatValue(activePoint ? activePoint.value : geometry.lastVal)}
          </span>
        </div>
      </div>

      {/* Halftone Dot-Matrix Area Chart */}
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          className={`${heightClass} w-full cursor-crosshair select-none touch-none overflow-visible`}
          onMouseMove={(e) => updateFromClientX(e.clientX)}
          onMouseLeave={() => setActiveIndex(null)}
          onTouchStart={(e) => {
            if (e.touches[0]) updateFromClientX(e.touches[0].clientX);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) updateFromClientX(e.touches[0].clientX);
          }}
          onTouchEnd={() => setActiveIndex(null)}
        >
          <defs>
            {/* Subtle ambient wash behind the dot field */}
            <linearGradient
              id={`${uid}-wash`}
              x1="0"
              y1={geometry.topY}
              x2="0"
              y2={baselineY}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" style={{ stopColor: colorVar, stopOpacity: tone === "mono" ? 0.08 : 0.1 }} />
              <stop offset="100%" style={{ stopColor: colorVar, stopOpacity: 0 }} />
            </linearGradient>

            {/* Halftone Dot Pattern */}
            <pattern id={`${uid}-dots`} width="6" height="6" patternUnits="userSpaceOnUse">
              <circle cx="3" cy="3" r="1.15" style={{ fill: colorVar }} />
            </pattern>

            {/* Vertical Fade Mask for Dots (dense under line -> faded at bottom) */}
            <linearGradient
              id={`${uid}-fade`}
              x1="0"
              y1={geometry.topY}
              x2="0"
              y2={baselineY}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="white" stopOpacity="0.72" />
              <stop offset="48%" stopColor="white" stopOpacity="0.32" />
              <stop offset="82%" stopColor="white" stopOpacity="0.06" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </linearGradient>

            <mask id={`${uid}-mask`}>
              <rect x="0" y="0" width={w} height={h} fill={`url(#${uid}-fade)`} />
            </mask>

            {/* Clip Path strictly under smooth curve */}
            <clipPath id={`${uid}-clip`}>
              <path d={geometry.areaPath} />
            </clipPath>
          </defs>

          {/* Subtle horizontal guide line */}
          <line
            x1={padX}
            y1={geometry.midY}
            x2={w - padX}
            y2={geometry.midY}
            strokeDasharray="2 4"
            style={{ stroke: "var(--bar-1)", opacity: 0.45 }}
            strokeWidth="1"
          />

          {/* Zero baseline guide */}
          {showZeroLine && (
            <line
              x1={padX}
              y1={geometry.zeroY}
              x2={w - padX}
              y2={geometry.zeroY}
              strokeDasharray="3 3"
              style={{ stroke: "var(--bar-1)", opacity: 0.9 }}
              strokeWidth="1"
            />
          )}

          {/* Ambient soft gradient fill + halftone dot matrix faded below line */}
          <path d={geometry.areaPath} fill={`url(#${uid}-wash)`} />
          <g clipPath={`url(#${uid}-clip)`} mask={`url(#${uid}-mask)`}>
            <rect x="0" y="0" width={w} height={h} fill={`url(#${uid}-dots)`} />
          </g>

          {/* Smooth Curve Line */}
          <path
            d={geometry.linePath}
            fill="none"
            style={{ stroke: colorVar }}
            strokeWidth={tone === "mono" ? 1.8 : 2.1}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Interactive Crosshair when Hovering/Scrubbing */}
          {activeIndex !== null && (
            <line
              x1={focusXY.x}
              y1={padTop}
              x2={focusXY.x}
              y2={baselineY}
              strokeDasharray="2 3"
              style={{ stroke: "var(--fg-muted)", opacity: 0.5 }}
              strokeWidth="1"
            />
          )}

          {/* Live Endpoint / Active Scrub Marker */}
          <circle
            cx={focusXY.x}
            cy={focusXY.y}
            r={activeIndex !== null ? 7 : 6}
            style={{ fill: colorVar, opacity: activeIndex !== null ? 0.22 : 0.18 }}
          />
          <circle
            cx={focusXY.x}
            cy={focusXY.y}
            r={activeIndex !== null ? 3.2 : 2.8}
            style={{ fill: colorVar }}
          />
        </svg>

        {/* Minimal right-edge peak reference label */}
        <span className="pointer-events-none absolute right-0 top-0 font-mono text-[9px] text-fgMuted/80 tabular-nums">
          {formatValue(geometry.maxData)}
        </span>
      </div>

      {/* Footer Axis Labels */}
      {footerMode === "range" ? (
        <div className="mt-2 flex justify-between font-mono text-[10px] text-fgMuted tabular-nums">
          <span>Low {fmtUsd(geometry.minData, 4)}</span>
          <span className="text-fg">Last {fmtUsd(geometry.lastVal, 4)}</span>
          <span>High {fmtUsd(geometry.maxData, 4)}</span>
        </div>
      ) : (
        <div className="mt-2 flex justify-between font-mono text-[10px] text-fgMuted tabular-nums">
          <span>{fmtShortDate(points[0].timestamp)}</span>
          <span>{fmtShortDate(points[midIdx].timestamp)}</span>
          <span>{fmtShortDate(points[points.length - 1].timestamp)}</span>
        </div>
      )}
    </div>
  );
}
