import * as d3 from "d3";
import { useMemo, useState, type ReactNode } from "react";

import type { MarkerShape } from "@/lib/meta";

import { logTicks, Marker, Tooltip, TooltipRow, useWidth, XAxis, YAxis, type TooltipState } from "./core";

export interface LinePoint {
  x: number;
  y: number;
  lo?: number;
  hi?: number;
}

export interface LineSeries {
  id: string;
  label: string;
  color: string;
  shape: MarkerShape;
  points: LinePoint[];
  /** Draw markers on every point (default) or only at the end. */
  markers?: "all" | "end" | "none";
  width?: number;
  opacity?: number;
}

export interface RefLine {
  x?: number;
  y?: number;
  label: string;
}

interface Props {
  series: LineSeries[];
  height?: number;
  xLog?: boolean;
  yLog?: boolean;
  xDomain?: [number, number];
  yDomain?: [number, number];
  xTicks?: number[];
  yTicks?: number[];
  xFormat?: (v: number) => string;
  yFormat?: (v: number) => string;
  valueFormat?: (v: number) => string;
  tooltipTitle?: (x: number) => ReactNode;
  xTitle?: string;
  yTitle?: string;
  refLines?: RefLine[];
  step?: boolean;
  directLabels?: boolean;
  marginRight?: number;
}

/**
 * Multi-series line chart with a snapping crosshair, optional min–max bands,
 * log axes, reference lines and direct end labels (leader lines when labels
 * would collide).
 */
export function LineChart({
  series,
  height = 280,
  xLog = false,
  yLog = false,
  xDomain,
  yDomain,
  xTicks,
  yTicks,
  xFormat = (v) => d3.format("~g")(v),
  yFormat = (v) => d3.format("~s")(v),
  valueFormat,
  tooltipTitle,
  xTitle,
  yTitle,
  refLines = [],
  step = false,
  directLabels = true,
  marginRight,
}: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [tip, setTip] = useState<TooltipState | null>(null);

  const m = {
    top: 12,
    right: marginRight ?? (directLabels ? 112 : 16),
    bottom: xTitle ? 44 : 28,
    left: yTitle ? 58 : 44,
  };
  const iw = Math.max(10, width - m.left - m.right);
  const ih = height - m.top - m.bottom;

  const all = series.flatMap((s) => s.points);
  const xs = Array.from(new Set(all.map((p) => p.x))).sort((a, b) => a - b);

  const xDom =
    xDomain ?? ((d3.extent(all, (p) => p.x) as [number, number]) || [0, 1]);
  const yVals = all.flatMap((p) => [p.y, p.lo ?? p.y, p.hi ?? p.y]).filter((v) => !yLog || v > 0);
  const yExt = (d3.extent(yVals) as [number, number]) ?? [0, 1];
  const yDom: [number, number] =
    yDomain ?? (yLog ? [yExt[0] / 1.6, yExt[1] * 1.6] : [Math.min(0, yExt[0]), yExt[1] * 1.08]);

  const x = (xLog ? d3.scaleLog() : d3.scaleLinear()).domain(xDom).range([0, iw]);
  const y = (yLog ? d3.scaleLog() : d3.scaleLinear()).domain(yDom).range([ih, 0]);
  if (!yLog && !yDomain) (y as d3.ScaleLinear<number, number>).nice();

  const line = d3
    .line<LinePoint>()
    .x((p) => x(p.x))
    .y((p) => y(p.y))
    .curve(step ? d3.curveStepAfter : d3.curveLinear);
  const band = d3
    .area<LinePoint>()
    .x((p) => x(p.x))
    .y0((p) => y(p.lo ?? p.y))
    .y1((p) => y(p.hi ?? p.y));

  // End labels: place at the series' last point, then push apart; if any had
  // to move, draw a short leader line back to the point.
  const labels = useMemo(() => {
    if (!directLabels) return [];
    const items = series
      .filter((s) => s.points.length)
      .map((s) => {
        const last = s.points[s.points.length - 1];
        return { s, px: x(last.x), py: y(last.y), ly: y(last.y) };
      })
      .sort((a, b) => a.py - b.py);
    const gap = 14;
    for (let i = 1; i < items.length; i++) {
      if (items[i].ly - items[i - 1].ly < gap) items[i].ly = items[i - 1].ly + gap;
    }
    const overflow = items.length ? items[items.length - 1].ly - ih : 0;
    if (overflow > 0) items.forEach((it) => (it.ly -= overflow));
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, iw, ih, yDom[0], yDom[1], xDom[0], xDom[1]]);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!xs.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const xv = x.invert(px);
    const nearest = xs.reduce((best, v) =>
      Math.abs(x(v) - x(xv)) < Math.abs(x(best) - x(xv)) ? v : best,
    );
    setHoverX(nearest);
    const rows = series
      .map((s) => ({ s, p: s.points.find((p) => p.x === nearest) }))
      .filter((r) => r.p)
      .sort((a, b) => (b.p as LinePoint).y - (a.p as LinePoint).y);
    setTip({
      x: m.left + x(nearest),
      y: m.top + Math.min(...rows.map((r) => y((r.p as LinePoint).y))),
      content: (
        <>
          <div className="tooltip-title">{tooltipTitle ? tooltipTitle(nearest) : xFormat(nearest)}</div>
          {rows.map(({ s, p }) => (
            <TooltipRow
              key={s.id}
              color={s.color}
              label={s.label}
              value={(valueFormat ?? yFormat)((p as LinePoint).y)}
            />
          ))}
        </>
      ),
    });
  };

  const xt = xTicks ?? (xLog ? logTicks(xDom) : undefined);
  const yt = yTicks ?? (yLog ? logTicks(yDom) : undefined);

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={yTitle ?? "line chart"}>
          <g transform={`translate(${m.left},${m.top})`}>
            <YAxis scale={y} ticks={yt} format={yFormat} width={iw} title={yTitle} />
            <XAxis scale={x} ticks={xt} format={xFormat} height={ih} title={xTitle} />
            {refLines
              .filter((r) =>
                r.y !== undefined
                  ? r.y >= Math.min(...y.domain()) && r.y <= Math.max(...y.domain())
                  : (r.x as number) >= Math.min(...x.domain()) && (r.x as number) <= Math.max(...x.domain()),
              )
              .map((r) =>
              r.y !== undefined ? (
                <g key={r.label}>
                  <line
                    x1={0}
                    x2={iw}
                    y1={y(r.y)}
                    y2={y(r.y)}
                    style={{ stroke: "var(--ink-3)", strokeWidth: 1 }}
                  />
                  <text x={4} y={y(r.y) - 5} className="direct-label" style={{ fill: "var(--ink-3)" }}>
                    {r.label}
                  </text>
                </g>
              ) : (
                <g key={r.label}>
                  <line
                    x1={x(r.x as number)}
                    x2={x(r.x as number)}
                    y1={0}
                    y2={ih}
                    style={{ stroke: "var(--ink-3)", strokeWidth: 1 }}
                  />
                  <text
                    x={x(r.x as number) + 5}
                    y={10}
                    className="direct-label"
                    style={{ fill: "var(--ink-3)" }}
                  >
                    {r.label}
                  </text>
                </g>
              ),
            )}
            {series.map((s) =>
              s.points.some((p) => p.lo !== undefined) ? (
                <path key={`${s.id}-band`} d={band(s.points) ?? ""} style={{ fill: s.color, opacity: 0.12 }} />
              ) : null,
            )}
            {series.map((s) => (
              <g key={s.id} style={{ opacity: s.opacity ?? 1 }}>
                <path
                  d={line(s.points) ?? ""}
                  style={{
                    fill: "none",
                    stroke: s.color,
                    strokeWidth: s.width ?? 2,
                    strokeLinejoin: "round",
                    strokeLinecap: "round",
                  }}
                />
                {(s.markers ?? "all") !== "none" &&
                  (s.markers === "end" ? s.points.slice(-1) : s.points).map((p) => (
                    <Marker
                      key={p.x}
                      shape={s.shape}
                      x={x(p.x)}
                      y={y(p.y)}
                      r={hoverX === p.x ? 5.5 : 4}
                      color={s.color}
                    />
                  ))}
              </g>
            ))}
            {labels.map(({ s, px, py, ly }) => (
              <g key={`${s.id}-label`}>
                {Math.abs(ly - py) > 2 && (
                  <path
                    d={`M${px + 7},${py}L${iw + 6},${ly}`}
                    style={{ stroke: "var(--axis)", fill: "none", strokeWidth: 1 }}
                  />
                )}
                <text x={iw + 10} y={ly} dy="0.32em" className="direct-label">
                  {s.label}
                </text>
              </g>
            ))}
            {hoverX !== null && (
              <line
                x1={x(hoverX)}
                x2={x(hoverX)}
                y1={0}
                y2={ih}
                style={{ stroke: "var(--ink-3)", strokeWidth: 1, pointerEvents: "none" }}
              />
            )}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              onPointerMove={onMove}
              onPointerLeave={() => {
                setHoverX(null);
                setTip(null);
              }}
            />
          </g>
        </svg>
      )}
      <Tooltip state={tip} width={width} />
    </div>
  );
}
