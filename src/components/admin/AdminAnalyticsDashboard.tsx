"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AnalyticsPayload, AnalyticsRange, DayBucket } from "@/lib/admin-analytics";
import { formatTokenCount } from "@/lib/admin-analytics";

const RANGE_OPTIONS: { value: AnalyticsRange; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "365d", label: "Last year" },
];

const CHART_W = 1000;
const CHART_H = 220;

/** X-axis: "4/5" style (compact). */
function axisTickFromDayKey(key: string): string {
  const parts = key.split("-");
  if (parts.length !== 3) return key;
  const mo = Number(parts[1]);
  const da = Number(parts[2]);
  if (!mo || !da) return key;
  return `${mo}/${da}`;
}

/** Tooltip title: "Apr 5, 2026". */
function tooltipDateTitle(key: string): string {
  const [y, mo, da] = key.split("-").map(Number);
  if (!y || !mo || !da) return key;
  return new Date(Date.UTC(y, mo - 1, da)).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const STROKE_PALETTE = [
  "#3b82f6",
  "#22c55e",
  "#a855f7",
  "#eab308",
  "#ec4899",
];

/** Catmull–Rom–style cubic segments for gently rounded corners between points. */
function smoothLinePathD(pts: { x: number; y: number }[], tension: number): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  if (pts.length === 2) {
    const a = pts[0]!;
    const b = pts[1]!;
    return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} L ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
  }
  let d = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

/**
 * X-axis tick indices with a minimum gap in *day* space so label centers stay
 * ~minPx apart on screen (avoids "4/10" + "4/19" drawn on top of each other).
 */
function computeXAxisTickIndicesFromPlotWidth(
  dayCount: number,
  plotWidthPx: number,
  viewBoxWidth: number,
  innerW: number,
  minPxBetweenCenters: number
): number[] {
  if (dayCount <= 0) return [];
  if (dayCount === 1) return [0];
  const w = Math.max(plotWidthPx, 200);
  const scale = w / viewBoxWidth;
  const pxPerDayIndex = (innerW / (dayCount - 1)) * scale;
  const minGap = Math.max(1, Math.ceil(minPxBetweenCenters / Math.max(pxPerDayIndex, 1e-6)));
  const out: number[] = [0];
  let i = 0;
  while (i + minGap < dayCount - 1) {
    i += minGap;
    out.push(i);
  }
  const last = dayCount - 1;
  if (out[out.length - 1] !== last) {
    const prev = out[out.length - 1]!;
    if (last - prev < minGap) {
      out[out.length - 1] = last;
    } else {
      out.push(last);
    }
  }
  return out;
}

function topModelsForChart(daily: DayBucket[], max: number): string[] {
  const scores = new Map<string, number>();
  for (const d of daily) {
    for (const [m, v] of Object.entries(d.byModel)) {
      scores.set(m, (scores.get(m) ?? 0) + v.messages);
    }
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([name]) => name);
}

type TooltipState = {
  dayIndex: number;
  clientX: number;
  clientY: number;
} | null;

/** Minimum horizontal space per date label (digits vary; be conservative). */
const X_AXIS_MIN_PX_PER_LABEL = 54;

export function AdminAnalyticsDashboard() {
  const [range, setRange] = useState<AnalyticsRange>("7d");
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState>(null);
  const chartPlotRef = useRef<HTMLDivElement>(null);
  const [chartPlotWidthPx, setChartPlotWidthPx] = useState(0);

  useLayoutEffect(() => {
    const el = chartPlotRef.current;
    if (!el) return;
    const measure = () => setChartPlotWidthPx(el.getBoundingClientRect().width);
    measure();
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [data?.daily?.length]);

  const load = useCallback(async (r: AnalyticsRange) => {
    setLoadError(null);
    try {
      const res = await fetch(`/api/admin/analytics?range=${encodeURIComponent(r)}`);
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setLoadError(j.error ?? `HTTP ${res.status}`);
        setData(null);
        return;
      }
      setData((await res.json()) as AnalyticsPayload);
    } catch {
      setLoadError("Network error");
      setData(null);
    }
  }, []);

  useEffect(() => {
    void load(range);
  }, [range, load]);

  const chartModels = useMemo(
    () => (data ? topModelsForChart(data.daily, 5) : []),
    [data]
  );

  const chartGeometry = useMemo(() => {
    if (!data || data.daily.length === 0) return null;
    const W = CHART_W;
    const H = CHART_H;
    /** Extra right inset so the last x-label is not clipped by the card/viewBox. */
    const padL = 10;
    const padR = 28;
    const padT = 6;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const days = data.daily;
    const n = days.length;
    const maxVal = Math.max(
      1,
      ...chartModels.map((model) =>
        Math.max(0, ...days.map((d) => d.byModel[model]?.messages ?? 0))
      ),
      ...days.map((d) => d.messages)
    );

    const xAt = (i: number) => padL + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
    const yAt = (v: number) => padT + innerH - (v / maxVal) * innerH;

    /** Very small → almost straight segments, slight softening at corners only. */
    const curveTension = 0.068;
    const paths = chartModels.map((model, mi) => {
      const pts = days.map((d, i) => {
        const v = d.byModel[model]?.messages ?? 0;
        return { x: xAt(i), y: yAt(v), v };
      });
      const lineD = smoothLinePathD(pts, curveTension);
      const baseY = (padT + innerH).toFixed(2);
      const lastX = pts[pts.length - 1]!.x.toFixed(2);
      const firstX = pts[0]!.x.toFixed(2);
      let areaD = `${lineD} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
      if (mi > 0) areaD = "";
      return { model, lineD, areaD, pts, color: STROKE_PALETTE[mi % STROKE_PALETTE.length] };
    });

    return { W, H, padL, padR, padT, padB, innerW, innerH, days, xAt, yAt, maxVal, paths, n };
  }, [data, chartModels]);

  const xAxisTickIndices = useMemo(() => {
    if (!chartGeometry) return [];
    const n = chartGeometry.n;
    if (n === 0) return [];
    const w = chartPlotWidthPx > 8 ? chartPlotWidthPx : 720;
    return computeXAxisTickIndicesFromPlotWidth(
      n,
      w,
      chartGeometry.W,
      chartGeometry.innerW,
      X_AXIS_MIN_PX_PER_LABEL
    );
  }, [chartGeometry, chartPlotWidthPx]);

  const xAxisTickIndexSet = useMemo(() => new Set(xAxisTickIndices), [xAxisTickIndices]);

  const tooltipDay = tooltip && data ? data.daily[tooltip.dayIndex] : null;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-[var(--background)]">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="w-full border-b border-[var(--sidebar-border)] bg-[var(--inset)] px-4 py-4 sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-lg font-semibold text-[var(--foreground)] sm:text-xl">Analytics</h1>
              <p className="mt-0.5 text-sm text-[var(--muted)]">
                Assistant messages, estimated tokens, and usage by model and user for the selected period.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <label className="sr-only" htmlFor="analytics-range">
                Date range
              </label>
              <select
                id="analytics-range"
                value={range}
                onChange={(e) => setRange(e.target.value as AnalyticsRange)}
                className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
              >
                {RANGE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loadError ? (
            <p className="mt-4 text-sm text-[var(--error-fg)]">{loadError}</p>
          ) : !data ? (
            <p className="mt-4 text-sm text-[var(--muted)]">Loading…</p>
          ) : (
            <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: "Messages", value: String(data.summary.assistantMessages), sub: "Assistant replies" },
                { label: "Tokens (est.)", value: formatTokenCount(data.summary.tokens), sub: "From stream stats or text" },
                { label: "Chats", value: String(data.summary.chats), sub: "With activity" },
                { label: "Users", value: String(data.summary.users), sub: "Active in period" },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-3"
                >
                  <div className="text-xs font-medium text-[var(--muted)]">{m.label}</div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
                    {m.value}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--muted)]">{m.sub}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {data && chartGeometry ? (
          <div className="w-full max-w-none space-y-4 px-4 py-4 sm:px-6 sm:py-6">
            <section className="w-full rounded-lg border border-[var(--sidebar-border)] bg-[var(--inset)]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[var(--sidebar-border)] px-2 py-2 sm:px-3 sm:py-2.5">
                {chartGeometry.paths.map((p) => (
                  <span key={p.model} className="flex max-w-[min(100%,220px)] items-center gap-1.5 text-[11px]">
                    <span
                      className="h-2 w-2 shrink-0 rounded-sm"
                      style={{ backgroundColor: p.color }}
                      aria-hidden
                    />
                    <span className="truncate font-medium text-[var(--foreground)]" title={p.model}>
                      {p.model}
                    </span>
                  </span>
                ))}
              </div>
              <div
                ref={chartPlotRef}
                className="relative w-full px-2 pb-1.5 pt-1.5 sm:px-2.5"
                onMouseLeave={() => setTooltip(null)}
              >
                <svg
                  width="100%"
                  className="block h-auto w-full max-w-none overflow-visible"
                  viewBox={`0 0 ${chartGeometry.W} ${chartGeometry.H}`}
                  preserveAspectRatio="xMidYMid meet"
                  style={{ aspectRatio: `${CHART_W} / ${CHART_H}` }}
                  role="img"
                  aria-label="Assistant messages by model over time"
                >
                  <defs>
                    <linearGradient id="adminAnalyticsAreaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.18" />
                      <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const y = chartGeometry.padT + chartGeometry.innerH * (1 - t);
                    return (
                      <line
                        key={t}
                        x1={chartGeometry.padL}
                        x2={chartGeometry.padL + chartGeometry.innerW}
                        y1={y}
                        y2={y}
                        stroke="var(--sidebar-border)"
                        strokeOpacity={0.55}
                        strokeWidth={1}
                      />
                    );
                  })}
                  {chartGeometry.paths.map((p, i) => (
                    <g key={p.model}>
                      {i === 0 && p.areaD ? (
                        <path d={p.areaD} fill="url(#adminAnalyticsAreaFill)" stroke="none" />
                      ) : null}
                      <path
                        d={p.lineD}
                        fill="none"
                        stroke={p.color}
                        strokeWidth={i === 0 ? 2 : 1.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.95}
                      />
                    </g>
                  ))}
                  {tooltip !== null ? (
                    <g pointerEvents="none">
                      <line
                        x1={chartGeometry.xAt(tooltip.dayIndex)}
                        x2={chartGeometry.xAt(tooltip.dayIndex)}
                        y1={chartGeometry.padT}
                        y2={chartGeometry.padT + chartGeometry.innerH + 2}
                        stroke="var(--foreground)"
                        strokeOpacity={0.45}
                        strokeWidth={1}
                      />
                      {chartGeometry.paths.map((p) => {
                        const pt = p.pts[tooltip.dayIndex];
                        if (!pt) return null;
                        return (
                          <circle
                            key={`dot-${p.model}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={4}
                            fill={p.color}
                            stroke="var(--background)"
                            strokeWidth={1.5}
                          />
                        );
                      })}
                    </g>
                  ) : null}
                  {chartGeometry.days.map((d, i) => {
                    if (!xAxisTickIndexSet.has(i)) return null;
                    const cx = chartGeometry.xAt(i);
                    const y = chartGeometry.padT + chartGeometry.innerH + 13;
                    const active = tooltip?.dayIndex === i;
                    const n = chartGeometry.n;
                    const tickPos = xAxisTickIndices.indexOf(i);
                    const anchor: "start" | "middle" | "end" =
                      n <= 2
                        ? "middle"
                        : tickPos === 0
                          ? "start"
                          : tickPos === xAxisTickIndices.length - 1
                            ? "end"
                            : "middle";
                    return (
                      <text
                        key={`xlabel-${d.key}`}
                        x={cx}
                        y={y}
                        textAnchor={anchor}
                        style={{
                          fill: active ? "var(--foreground)" : "var(--muted)",
                          fontSize: 8,
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        {axisTickFromDayKey(d.key)}
                      </text>
                    );
                  })}
                  {chartGeometry.days.map((d, i) => {
                    const cx = chartGeometry.xAt(i);
                    const hitW = Math.max(
                      20,
                      chartGeometry.innerW / Math.max(1, chartGeometry.n - 1) * 0.85
                    );
                    return (
                      <rect
                        key={`hit-${d.key}`}
                        x={cx - hitW / 2}
                        y={0}
                        width={hitW}
                        height={chartGeometry.H}
                        fill="transparent"
                        className="cursor-crosshair"
                        onMouseEnter={(e) =>
                          setTooltip({ dayIndex: i, clientX: e.clientX, clientY: e.clientY })
                        }
                        onMouseMove={(e) =>
                          setTooltip({ dayIndex: i, clientX: e.clientX, clientY: e.clientY })
                        }
                      />
                    );
                  })}
                </svg>
                {tooltip && tooltipDay ? (
                  <div
                    className="pointer-events-none fixed z-[3200] min-w-[220px] max-w-[min(92vw,300px)] rounded-lg border border-[var(--sidebar-border)] bg-[var(--modal-shell)] px-3 py-2.5 shadow-lg"
                    style={{
                      left: Math.min(window.innerWidth - 320, Math.max(12, tooltip.clientX + 14)),
                      top: Math.min(window.innerHeight - 140, Math.max(12, tooltip.clientY + 14)),
                    }}
                  >
                    <div className="text-[11px] text-[var(--muted)]">
                      {tooltipDateTitle(tooltipDay.key)}
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {Object.entries(tooltipDay.byModel)
                        .map(([name, v]) => ({ name, ...v }))
                        .filter((row) => row.messages > 0)
                        .sort((a, b) => b.messages - a.messages)
                        .slice(0, 8)
                        .map((row) => {
                          const pct =
                            tooltipDay.messages > 0
                              ? Math.round((row.messages / tooltipDay.messages) * 100)
                              : 0;
                          return (
                            <div key={row.name} className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0 truncate text-[11px] text-[var(--muted)]">
                                {row.name}
                              </span>
                              <span className="shrink-0 text-right tabular-nums">
                                <span className="text-sm font-semibold text-[var(--foreground)]">
                                  {row.messages}
                                </span>
                                <span className="text-[11px] text-[var(--muted)]"> ({pct}%)</span>
                              </span>
                            </div>
                          );
                        })}
                      {tooltipDay.messages === 0 ? (
                        <span className="text-[11px] text-[var(--muted)]">No messages</span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </section>

            <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-2">
              <section className="w-full min-w-0 rounded-lg border border-[var(--sidebar-border)] bg-[var(--inset)]">
                <div className="border-b border-[var(--sidebar-border)] px-4 py-3 sm:px-5">
                  <h2 className="text-sm font-semibold text-[var(--foreground)]">Model usage</h2>
                </div>
                <div className="overflow-x-auto px-2 py-2 sm:px-4 sm:py-3">
                  <table className="w-full min-w-[360px] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--sidebar-border)] bg-[var(--background)] text-left">
                        <th className="px-3 py-2 font-medium text-[var(--muted)]">#</th>
                        <th className="px-3 py-2 font-medium text-[var(--muted)]">Model</th>
                        <th className="px-3 py-2 text-right font-medium text-[var(--muted)]">Messages</th>
                        <th className="px-3 py-2 text-right font-medium text-[var(--muted)]">Tokens</th>
                        <th className="px-3 py-2 text-right font-medium text-[var(--muted)]">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byModel.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-8 text-center text-[var(--muted)]">
                            No data for this range.
                          </td>
                        </tr>
                      ) : (
                        data.byModel.map((row) => (
                          <tr
                            key={row.model}
                            className="border-b border-[var(--sidebar-border)] last:border-0 hover:bg-[var(--surface-hover)]/40"
                          >
                            <td className="px-3 py-2.5 tabular-nums text-[var(--muted)]">{row.rank}</td>
                            <td className="max-w-0 px-3 py-2.5 font-medium text-[var(--foreground)]">
                              <span className="truncate block" title={row.model}>
                                {row.model}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{row.messages}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-[var(--muted)]">
                              {formatTokenCount(row.tokens)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-[var(--muted)]">
                              {row.pctMessages.toFixed(1)}%
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="w-full min-w-0 rounded-lg border border-[var(--sidebar-border)] bg-[var(--inset)]">
                <div className="border-b border-[var(--sidebar-border)] px-4 py-3 sm:px-5">
                  <h2 className="text-sm font-semibold text-[var(--foreground)]">User activity</h2>
                </div>
                <div className="overflow-x-auto px-2 py-2 sm:px-4 sm:py-3">
                  <table className="w-full min-w-[320px] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--sidebar-border)] bg-[var(--background)] text-left">
                        <th className="px-3 py-2 font-medium text-[var(--muted)]">#</th>
                        <th className="px-3 py-2 font-medium text-[var(--muted)]">User</th>
                        <th className="px-3 py-2 text-right font-medium text-[var(--muted)]">Messages</th>
                        <th className="px-3 py-2 text-right font-medium text-[var(--muted)]">Tokens</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byUser.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-8 text-center text-[var(--muted)]">
                            No data for this range.
                          </td>
                        </tr>
                      ) : (
                        data.byUser.map((row) => (
                          <tr
                            key={row.userId}
                            className="border-b border-[var(--sidebar-border)] last:border-0 hover:bg-[var(--surface-hover)]/40"
                          >
                            <td className="px-3 py-2.5 tabular-nums text-[var(--muted)]">{row.rank}</td>
                            <td className="px-3 py-2.5">
                              <span className="flex min-w-0 items-center gap-2">
                                <span
                                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-hover)] text-[10px] font-semibold text-[var(--foreground)]"
                                  aria-hidden
                                >
                                  {row.initials}
                                </span>
                                <span className="min-w-0 truncate font-medium text-[var(--foreground)]">
                                  {row.label}
                                </span>
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{row.messages}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-[var(--muted)]">
                              {formatTokenCount(row.tokens)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            <p className="text-xs text-[var(--muted)]">
              Counts include <span className="text-[var(--foreground)]">assistant</span> messages only.
              Tokens use Ollama eval fields when saved in message metadata; otherwise length-based estimate.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
