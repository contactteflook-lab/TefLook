"use client";

import React, { useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DailySeriesPoint {
  date: string;
  label?: string;
  grossRevenue: number;
  deliveredRevenue: number;
  expenses: number;
  netProfit: number;
  ordersCount?: number;
}

export interface StatusBreakdownItem {
  key: string;
  label: string;
  count: number;
  amountMad: number;
  color: string;
}

export interface ProductProfitChartRow {
  id: string;
  title: string;
  unitsSold: number;
  revenueMad: number;
  cogsMad: number;
  netMarginMad: number;
  marginPct: number;
}

/* ──────────────────────────────────────────────────────────────────────────
 * 1. Smooth SVG Area & Multi-Line Chart: Revenue vs Net Profit & Gross
 * ────────────────────────────────────────────────────────────────────────── */
export function RevenueProfitAreaChart({
  data,
}: {
  data: DailySeriesPoint[];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showGross, setShowGross] = useState(true);
  const [showDelivered, setShowDelivered] = useState(true);
  const [showNet, setShowNet] = useState(true);

  const width = 760;
  const height = 270;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const { minVal, maxVal, zeroY, ticks } = useMemo(() => {
    let rawMin = 0;
    let rawMax = 100;
    for (const d of data) {
      if (showGross) {
        rawMax = Math.max(rawMax, d.grossRevenue);
        rawMin = Math.min(rawMin, d.grossRevenue);
      }
      if (showDelivered) {
        rawMax = Math.max(rawMax, d.deliveredRevenue);
        rawMin = Math.min(rawMin, d.deliveredRevenue);
      }
      if (showNet) {
        rawMax = Math.max(rawMax, d.netProfit);
        rawMin = Math.min(rawMin, d.netProfit);
      }
    }
    const span = Math.max(100, rawMax - rawMin);
    const paddedMax = rawMax + span * 0.12;
    const paddedMin = rawMin < 0 ? rawMin - span * 0.1 : 0;
    const totalSpan = Math.max(1, paddedMax - paddedMin);

    const yFor = (val: number) =>
      padTop + ((paddedMax - val) / totalSpan) * innerH;

    const stepCount = 4;
    const tickList: { val: number; y: number }[] = [];
    for (let i = 0; i <= stepCount; i++) {
      const val = paddedMin + (totalSpan * i) / stepCount;
      tickList.push({ val: Math.round(val), y: yFor(val) });
    }

    return {
      minVal: paddedMin,
      maxVal: paddedMax,
      zeroY: yFor(0),
      ticks: tickList,
    };
  }, [data, showGross, showDelivered, showNet, innerH]);

  const totalSpan = Math.max(1, maxVal - minVal);
  const xFor = (idx: number) => {
    if (data.length <= 1) return padLeft + innerW / 2;
    return padLeft + (idx / (data.length - 1)) * innerW;
  };
  const yFor = (val: number) => padTop + ((maxVal - val) / totalSpan) * innerH;

  const buildSmoothPath = (pts: { x: number; y: number }[]) => {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  };

  const buildAreaPath = (pts: { x: number; y: number }[]) => {
    if (pts.length === 0) return "";
    const line = buildSmoothPath(pts);
    return `${line} L ${pts[pts.length - 1].x} ${zeroY} L ${pts[0].x} ${zeroY} Z`;
  };

  const grossPts = data.map((d, i) => ({ x: xFor(i), y: yFor(d.grossRevenue) }));
  const delivPts = data.map((d, i) => ({ x: xFor(i), y: yFor(d.deliveredRevenue) }));
  const netPts = data.map((d, i) => ({ x: xFor(i), y: yFor(d.netProfit) }));

  const activePoint =
    hoveredIdx !== null && data[hoveredIdx] ? data[hoveredIdx] : null;
  const activeX = hoveredIdx !== null ? xFor(hoveredIdx) : 0;

  const labelStep = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-foreground">
            Courbe Revenu Encaissé vs. Bénéfice Net
          </h2>
          <p className="text-xs text-muted-foreground">
            Évolution chronologique du CA brut, cash livré (Livrée) et bénéfice net
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setShowGross((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border transition cursor-pointer",
              showGross
                ? "border-amber-400/50 bg-amber-500/10 text-foreground"
                : "border-border opacity-45"
            )}
          >
            <span className="size-2.5 rounded-full bg-[#F59E0B]" />
            CA Brut
          </button>
          <button
            type="button"
            onClick={() => setShowDelivered((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border transition cursor-pointer",
              showDelivered
                ? "border-[#2A7B7B]/40 bg-[#2A7B7B]/10 text-foreground"
                : "border-border opacity-45"
            )}
          >
            <span className="size-2.5 rounded-full bg-[#2A7B7B]" />
            Revenu Encaissé
          </button>
          <button
            type="button"
            onClick={() => setShowNet((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border transition cursor-pointer",
              showNet
                ? "border-emerald-500/40 bg-emerald-500/10 text-foreground"
                : "border-border opacity-45"
            )}
          >
            <span className="size-2.5 rounded-full bg-[#10B981]" />
            Bénéfice Net
          </button>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-56 grid place-items-center text-xs text-muted-foreground">
          Aucune donnée sur cette période.
        </div>
      ) : (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto select-none overflow-visible"
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <defs>
              <linearGradient id="teflookDeliveredGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2A7B7B" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#2A7B7B" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="teflookNetGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Gridlines & Y-Axis ticks */}
            {ticks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={tick.y}
                  x2={width - padRight}
                  y2={tick.y}
                  stroke="currentColor"
                  strokeOpacity={0.09}
                  strokeDasharray={tick.val === 0 ? undefined : "4 4"}
                />
                <text
                  x={padLeft - 8}
                  y={tick.y + 3}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px] font-medium tabular-nums"
                >
                  {tick.val >= 1000 || tick.val <= -1000
                    ? `${(tick.val / 1000).toFixed(1)}k`
                    : tick.val}
                </text>
              </g>
            ))}

            {/* Zero baseline when negative exists */}
            {minVal < 0 && (
              <line
                x1={padLeft}
                y1={zeroY}
                x2={width - padRight}
                y2={zeroY}
                stroke="currentColor"
                strokeOpacity={0.25}
              />
            )}

            {/* Area & Line: Delivered Revenue */}
            {showDelivered && (
              <>
                <path
                  d={buildAreaPath(delivPts)}
                  fill="url(#teflookDeliveredGrad)"
                />
                <path
                  d={buildSmoothPath(delivPts)}
                  fill="none"
                  stroke="#2A7B7B"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </>
            )}

            {/* Line: Gross Pipeline */}
            {showGross && (
              <path
                d={buildSmoothPath(grossPts)}
                fill="none"
                stroke="#F59E0B"
                strokeWidth="2"
                strokeDasharray="5 4"
                strokeLinecap="round"
              />
            )}

            {/* Area & Line: Net Profit */}
            {showNet && (
              <>
                <path d={buildAreaPath(netPts)} fill="url(#teflookNetGrad)" />
                <path
                  d={buildSmoothPath(netPts)}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </>
            )}

            {/* X-Axis Labels */}
            {data.map((d, i) => {
              if (i % labelStep !== 0 && i !== data.length - 1) return null;
              return (
                <text
                  key={d.date}
                  x={xFor(i)}
                  y={height - 10}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[10px] font-medium"
                >
                  {d.label || d.date.slice(5)}
                </text>
              );
            })}

            {/* Hover crosshair & active dots */}
            {hoveredIdx !== null && activePoint && (
              <g>
                <line
                  x1={activeX}
                  y1={padTop}
                  x2={activeX}
                  y2={height - padBottom}
                  stroke="#2A7B7B"
                  strokeOpacity={0.35}
                  strokeWidth="1.5"
                />
                {showGross && grossPts[hoveredIdx] && (
                  <circle
                    cx={activeX}
                    cy={grossPts[hoveredIdx].y}
                    r={4}
                    fill="#F59E0B"
                    stroke="#fff"
                    strokeWidth={2}
                  />
                )}
                {showDelivered && delivPts[hoveredIdx] && (
                  <circle
                    cx={activeX}
                    cy={delivPts[hoveredIdx].y}
                    r={4.5}
                    fill="#2A7B7B"
                    stroke="#fff"
                    strokeWidth={2}
                  />
                )}
                {showNet && netPts[hoveredIdx] && (
                  <circle
                    cx={activeX}
                    cy={netPts[hoveredIdx].y}
                    r={4.5}
                    fill="#10B981"
                    stroke="#fff"
                    strokeWidth={2}
                  />
                )}
              </g>
            )}

            {/* Invisible hover columns for snappy interaction */}
            {data.map((d, i) => {
              const colW = data.length > 1 ? innerW / data.length : innerW;
              const colX =
                data.length > 1 ? xFor(i) - colW / 2 : padLeft;
              return (
                <rect
                  key={d.date}
                  x={Math.max(padLeft, colX)}
                  y={padTop}
                  width={colW}
                  height={innerH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoveredIdx(i)}
                />
              );
            })}
          </svg>

          {/* Floating Tooltip */}
          {activePoint && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
                <CalendarDays aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
                <span>
                  {activePoint.date}
                  {typeof activePoint.ordersCount === "number"
                    ? ` (${activePoint.ordersCount} cmd)`
                    : ""}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-4">
                {showGross && (
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    CA Brut: {activePoint.grossRevenue.toLocaleString("fr-FR")} MAD
                  </span>
                )}
                {showDelivered && (
                  <span className="font-bold text-[#2A7B7B]">
                    Encaissé: {activePoint.deliveredRevenue.toLocaleString("fr-FR")} MAD
                  </span>
                )}
                {showNet && (
                  <span
                    className={cn(
                      "font-extrabold",
                      activePoint.netProfit >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600"
                    )}
                  >
                    Net: {activePoint.netProfit.toLocaleString("fr-FR")} MAD
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
 * 2. COD Order Status Donut & Distribution Chart
 * ────────────────────────────────────────────────────────────────────────── */
export function CodStatusDonutChart({
  breakdown,
  totalOrders,
}: {
  breakdown: StatusBreakdownItem[];
  totalOrders: number;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const radius = 58;
  const strokeW = 20;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    const safeTotal = Math.max(1, totalOrders);
    let cumulative = 0;
    return breakdown.map((item) => {
      const ratio = item.count / safeTotal;
      const len = ratio * circumference;
      const offset = -cumulative * circumference;
      cumulative += ratio;
      return {
        ...item,
        pct: totalOrders > 0 ? Math.round(ratio * 1000) / 10 : 0,
        dashArray: `${len} ${circumference}`,
        dashOffset: offset,
      };
    });
  }, [breakdown, totalOrders, circumference]);

  const activeItem =
    segments.find((s) => s.key === hoveredKey) || segments[0] || null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-base font-bold text-foreground">
          Répartition Commandes COD
        </h2>
        <p className="text-xs text-muted-foreground">
          Volume et valeur (MAD) par statut pour détecter les blocages
        </p>
      </div>

      <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5">
        <div className="relative size-40 shrink-0">
          <svg viewBox="0 0 156 156" className="size-full -rotate-90">
            <circle
              cx="78"
              cy="78"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeOpacity={0.08}
              strokeWidth={strokeW}
            />
            {totalOrders > 0 &&
              segments.map((seg) =>
                seg.count > 0 ? (
                  <circle
                    key={seg.key}
                    cx="78"
                    cy="78"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={hoveredKey === seg.key ? strokeW + 4 : strokeW}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredKey(seg.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  />
                ) : null
              )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
            <span className="font-display text-2xl font-black text-foreground tabular-nums">
              {hoveredKey && activeItem ? activeItem.count : totalOrders}
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate max-w-[85px]">
              {hoveredKey && activeItem ? activeItem.label : "Commandes"}
            </span>
          </div>
        </div>

        <div className="flex-1 w-full space-y-2">
          {segments.map((seg) => (
            <div
              key={seg.key}
              onMouseEnter={() => setHoveredKey(seg.key)}
              onMouseLeave={() => setHoveredKey(null)}
              className={cn(
                "flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs transition cursor-default",
                hoveredKey === seg.key ? "bg-muted/60" : "hover:bg-muted/30"
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="truncate font-semibold text-foreground">
                  {seg.label}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-bold text-foreground">{seg.count}</span>
                <span className="text-[11px] text-muted-foreground">
                  ({seg.pct}%) · {seg.amountMad.toLocaleString("fr-FR")} MAD
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
 * 3. Top Profitable Products Horizontal Bar Chart
 * ────────────────────────────────────────────────────────────────────────── */
export function TopProductsProfitBarChart({
  products,
}: {
  products: ProductProfitChartRow[];
}) {
  const topList = products.slice(0, 7);
  const maxRev = Math.max(
    1,
    ...topList.map((p) => Math.max(p.revenueMad, p.netMarginMad, 1))
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-foreground">
            Top Produits Rentables (Livrés)
          </h2>
          <p className="text-xs text-muted-foreground">
            Classement des kits par chiffre d&apos;affaires encaissé et marge nette (hors COGS)
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-[#2A7B7B]" /> CA Encaissé
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-[#10B981]" /> Marge Produit
          </span>
        </div>
      </div>

      {topList.length === 0 ? (
        <div className="py-10 text-center text-xs text-muted-foreground">
          Aucune vente livrée sur la période sélectionnée.
        </div>
      ) : (
        <div className="space-y-3">
          {topList.map((item, idx) => {
            const revPct = Math.max(3, Math.round((item.revenueMad / maxRev) * 100));
            const marginPctW = Math.max(
              2,
              Math.round((Math.max(0, item.netMarginMad) / maxRev) * 100)
            );
            return (
              <div key={item.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-bold text-foreground">
                    <span className="text-muted-foreground mr-1.5">#{idx + 1}</span>
                    {item.title}
                    <span className="ml-2 text-[10px] font-semibold text-muted-foreground">
                      ({item.unitsSold} unité{item.unitsSold > 1 ? "s" : ""})
                    </span>
                  </span>
                  <div className="shrink-0 tabular-nums text-right">
                    <span className="font-bold text-[#2A7B7B]">
                      {item.revenueMad.toLocaleString("fr-FR")} MAD
                    </span>
                    <span className="mx-1.5 text-muted-foreground">·</span>
                    <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                      +{item.netMarginMad.toLocaleString("fr-FR")} MAD ({item.marginPct}%)
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="h-2.5 w-full rounded-full bg-muted/50 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#2A7B7B] transition-all duration-300"
                      style={{ width: `${revPct}%` }}
                    />
                  </div>
                  <div className="h-2 w-full rounded-full bg-muted/40 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#10B981] transition-all duration-300"
                      style={{ width: `${marginPctW}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
