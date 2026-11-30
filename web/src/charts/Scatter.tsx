import * as d3 from "d3";
import { useMemo, useState, type ReactNode } from "react";

import type { MarkerShape } from "@/lib/meta";

import { Marker, Tooltip, useWidth, XAxis, YAxis, type TooltipState } from "./core";

export interface ScatterPoint {
  id: string;
  x: number;
  y: number;
  color: string;
  shape?: MarkerShape;
  r?: number;
  /** Emphasised point: larger, with a halo and an optional label. */
  highlight?: boolean;
  label?: string;
  tooltip: ReactNode;
}

export interface ScatterPath {
  id: string;
  color: string;
  points: { x: number; y: number }[];
  label?: string;
}

interface Props {
  points: ScatterPoint[];
  paths?: ScatterPath[];
  height?: number;
  xTitle: string;
  yTitle: string;
  xFormat?: (v: number) => string;
  yFormat?: (v: number) => string;
  xDomain?: [number, number];
  yDomain?: [number, number];
  /** Draw hairlines at x = 0 and y = 0 and label the quadrants. */
  quadrants?: { tl?: string; tr?: string; bl?: string; br?: string };
  zeroLines?: boolean;
  annotation?: { x: number; y: number; text: string; dx?: number; dy?: number };
}

/**
 * Scatter plot with optional connecting paths (e.g. a Pareto front traced
 * across λ). Hover uses a Delaunay nearest-point lookup, so the pointer only
 * has to be closest to a point, not on it.
 */
export function Scatter({
  points,
  paths = [],
  height = 320,
  xTitle,
  yTitle,
  xFormat = d3.format("~g"),
  yFormat = d3.format("~g"),
  xDomain,
  yDomain,
  quadrants,
  zeroLines = false,
  annotation,
}: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [tip, setTip] = useState<TooltipState | null>(null);
  const m = { top: 16, right: 24, bottom: 46, left: 62 };
  const iw = Math.max(10, width - m.left - m.right);
  const ih = height - m.top - m.bottom;

  const allX = [...points.map((p) => p.x), ...paths.flatMap((p) => p.points.map((q) => q.x))];
  const allY = [...points.map((p) => p.y), ...paths.flatMap((p) => p.points.map((q) => q.y))];
  const pad = (lo: number, hi: number, zero: boolean): [number, number] => {
    const a = zero ? Math.min(lo, 0) : lo;
    const b = zero ? Math.max(hi, 0) : hi;
    const span = b - a || Math.abs(b) || 1;
    return [a - span * 0.06, b + span * 0.06];
  };
  const x = d3
    .scaleLinear()
    .domain(xDomain ?? pad(d3.min(allX) ?? 0, d3.max(allX) ?? 1, zeroLines))
    .range([0, iw])
    .nice();
  const y = d3
    .scaleLinear()
    .domain(yDomain ?? pad(d3.min(allY) ?? 0, d3.max(allY) ?? 1, zeroLines))
    .range([ih, 0])
    .nice();

  const delaunay = useMemo(
    () => d3.Delaunay.from(points, (p) => x(p.x), (p) => y(p.y)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, iw, ih, x.domain()[0], x.domain()[1], y.domain()[0], y.domain()[1]],
  );
  const line = d3
    .line<{ x: number; y: number }>()
    .x((p) => x(p.x))
    .y((p) => y(p.y));

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!points.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const i = delaunay.find(px, py);
    const p = points[i];
    if (Math.hypot(x(p.x) - px, y(p.y) - py) > 48) {
      setHover(null);
      setTip(null);
      return;
    }
    setHover(i);
    setTip({ x: m.left + x(p.x), y: m.top + y(p.y), content: p.tooltip });
  };

  const order = points
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(!!a.p.highlight) - Number(!!b.p.highlight));

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`${yTitle} against ${xTitle}`}>
          <g transform={`translate(${m.left},${m.top})`}>
            <YAxis scale={y} format={yFormat} width={iw} title={yTitle} />
            <XAxis scale={x} format={xFormat} height={ih} title={xTitle} grid />
            {zeroLines && (
              <g style={{ stroke: "var(--ink-3)", strokeWidth: 1 }}>
                {x.domain()[0] < 0 && x.domain()[1] > 0 && <line x1={x(0)} x2={x(0)} y1={0} y2={ih} />}
                {y.domain()[0] < 0 && y.domain()[1] > 0 && <line x1={0} x2={iw} y1={y(0)} y2={y(0)} />}
              </g>
            )}
            {quadrants && (
              <g style={{ fill: "var(--ink-3)", fontSize: 11.5, fontWeight: 550 }}>
                {quadrants.tl && <text x={8} y={14}>{quadrants.tl}</text>}
                {quadrants.tr && <text x={iw - 8} y={14} textAnchor="end">{quadrants.tr}</text>}
                {quadrants.bl && <text x={8} y={ih - 8}>{quadrants.bl}</text>}
                {quadrants.br && <text x={iw - 8} y={ih - 8} textAnchor="end">{quadrants.br}</text>}
              </g>
            )}
            {paths.map((p) => (
              <path
                key={p.id}
                d={line(p.points) ?? ""}
                style={{ fill: "none", stroke: p.color, strokeWidth: 2, strokeLinejoin: "round", opacity: 0.9 }}
              />
            ))}
            {order.map(({ p, i }) => (
              <g key={p.id}>
                {p.highlight && (
                  <circle cx={x(p.x)} cy={y(p.y)} r={11} style={{ fill: p.color, opacity: 0.18 }} />
                )}
                <Marker
                  shape={p.shape ?? "circle"}
                  x={x(p.x)}
                  y={y(p.y)}
                  r={(p.r ?? (p.highlight ? 5.5 : 4)) + (hover === i ? 1.5 : 0)}
                  color={p.color}
                />
                {p.label && (
                  <text x={x(p.x) + 12} y={y(p.y) - 10} className="direct-label">
                    {p.label}
                  </text>
                )}
              </g>
            ))}
            {annotation && (
              <g>
                <line
                  x1={x(annotation.x)}
                  y1={y(annotation.y)}
                  x2={x(annotation.x) + (annotation.dx ?? 40)}
                  y2={y(annotation.y) + (annotation.dy ?? -30)}
                  style={{ stroke: "var(--ink-3)", strokeWidth: 1 }}
                />
                <text
                  x={x(annotation.x) + (annotation.dx ?? 40) + 4}
                  y={y(annotation.y) + (annotation.dy ?? -30) - 4}
                  className="direct-label"
                >
                  {annotation.text}
                </text>
              </g>
            )}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              onPointerMove={onMove}
              onPointerLeave={() => {
                setHover(null);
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
