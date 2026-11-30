/**
 * Chart primitives shared by every visualisation: responsive sizing, axes,
 * gridlines, marker shapes, the tooltip and the legend. Charts render SVG with
 * React and use d3 only for scales, shapes and layouts.
 */
import type { ScaleContinuousNumeric, ScaleBand } from "d3";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { MarkerShape } from "@/lib/meta";

/** Width of a container, updated on resize. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      setWidth((prev) => (Math.abs(prev - w) > 0.5 ? w : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

export interface Margin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

type NumScale = ScaleContinuousNumeric<number, number>;

interface AxisProps {
  scale: NumScale;
  ticks?: number[];
  count?: number;
  format?: (v: number) => string;
}

export function YAxis({
  scale,
  ticks,
  count = 5,
  format = String,
  width,
  title,
}: AxisProps & { width: number; title?: string }) {
  const values = ticks ?? scale.ticks(count);
  const [y0, y1] = scale.range();
  return (
    <g className="axis">
      {values.map((v) => (
        <g key={v} transform={`translate(0,${scale(v)})`}>
          <line className="gridline" x1={0} x2={width} />
          <text x={-8} dy="0.32em" textAnchor="end">
            {format(v)}
          </text>
        </g>
      ))}
      {title && (
        <text
          className="axis-title"
          transform={`translate(${-44},${(y0 + y1) / 2}) rotate(-90)`}
          textAnchor="middle"
        >
          {title}
        </text>
      )}
    </g>
  );
}

export function XAxis({
  scale,
  ticks,
  count = 6,
  format = String,
  height,
  title,
  grid = false,
}: AxisProps & { height: number; title?: string; grid?: boolean }) {
  const values = ticks ?? scale.ticks(count);
  const [x0, x1] = scale.range();
  return (
    <g className="axis">
      <line x1={x0} x2={x1} y1={height} y2={height} />
      {values.map((v) => (
        <g key={v} transform={`translate(${scale(v)},0)`}>
          {grid && <line className="gridline" y1={0} y2={height} />}
          <line y1={height} y2={height + 4} />
          <text y={height + 17} textAnchor="middle">
            {format(v)}
          </text>
        </g>
      ))}
      {title && (
        <text className="axis-title" x={(x0 + x1) / 2} y={height + 36} textAnchor="middle">
          {title}
        </text>
      )}
    </g>
  );
}

export function BandXAxis({
  scale,
  height,
  format = String,
  every = 1,
  title,
}: {
  scale: ScaleBand<number>;
  height: number;
  format?: (v: number) => string;
  every?: number;
  title?: string;
}) {
  const [x0, x1] = scale.range();
  return (
    <g className="axis">
      <line x1={x0} x2={x1} y1={height} y2={height} />
      {scale.domain().map((v, i) =>
        i % every === 0 ? (
          <text
            key={v}
            x={(scale(v) ?? 0) + scale.bandwidth() / 2}
            y={height + 16}
            textAnchor="middle"
          >
            {format(v)}
          </text>
        ) : null,
      )}
      {title && (
        <text className="axis-title" x={(x0 + x1) / 2} y={height + 34} textAnchor="middle">
          {title}
        </text>
      )}
    </g>
  );
}

/** Ticks at powers of ten (and 2×, 5× when the range is short) for log axes. */
export function logTicks(domain: [number, number], dense = false): number[] {
  const [a, b] = domain;
  const out: number[] = [];
  const lo = Math.floor(Math.log10(a));
  const hi = Math.ceil(Math.log10(b));
  // Keep about six labels: skip decades on very wide ranges.
  const stride = Math.max(1, Math.ceil((hi - lo) / 6));
  for (let e = lo; e <= hi; e += stride) {
    for (const m of dense && stride === 1 ? [1, 2, 5] : [1]) {
      const v = m * 10 ** e;
      if (v >= a * 0.999 && v <= b * 1.001) out.push(v);
    }
  }
  return out;
}

/** Data marker with a 2px surface ring so it stays legible over lines. */
export function Marker({
  shape,
  x,
  y,
  r = 4,
  color,
  ring = true,
  style,
}: {
  shape: MarkerShape;
  x: number;
  y: number;
  r?: number;
  color: string;
  ring?: boolean;
  style?: CSSProperties;
}) {
  const common = {
    style: {
      fill: color,
      stroke: ring ? "var(--surface)" : "none",
      strokeWidth: 2,
      paintOrder: "stroke",
      ...style,
    } as CSSProperties,
  };
  switch (shape) {
    case "square":
      return (
        <rect x={x - r} y={y - r} width={2 * r} height={2 * r} rx={1.5} {...common} />
      );
    case "triangle": {
      const h = r * 1.25;
      return <path d={`M${x},${y - h}L${x + h},${y + h * 0.8}L${x - h},${y + h * 0.8}Z`} {...common} />;
    }
    case "diamond": {
      const h = r * 1.3;
      return <path d={`M${x},${y - h}L${x + h},${y}L${x},${y + h}L${x - h},${y}Z`} {...common} />;
    }
    default:
      return <circle cx={x} cy={y} r={r} {...common} />;
  }
}

export function LegendMarker({ shape, color }: { shape: MarkerShape; color: string }) {
  return (
    <svg width={22} height={12} aria-hidden>
      <line x1={1} x2={21} y1={6} y2={6} style={{ stroke: color, strokeWidth: 2 }} />
      <Marker shape={shape} x={11} y={6} r={3.6} color={color} />
    </svg>
  );
}

export interface LegendEntry {
  id: string;
  label: string;
  color: string;
  shape?: MarkerShape;
  kind?: "line" | "rect" | "dot";
}

export function Legend({
  items,
  hidden,
  onToggle,
}: {
  items: LegendEntry[];
  hidden?: Set<string>;
  onToggle?: (id: string) => void;
}) {
  return (
    <div className="legend" role="list">
      {items.map((it) => {
        const off = hidden?.has(it.id);
        const key =
          it.kind === "rect" ? (
            <span style={{ width: 12, height: 12, borderRadius: 3, background: it.color }} />
          ) : it.kind === "dot" ? (
            <span className="dot" style={{ background: it.color }} />
          ) : (
            <LegendMarker shape={it.shape ?? "circle"} color={it.color} />
          );
        return onToggle ? (
          <button
            key={it.id}
            role="listitem"
            className={`legend-item toggle${off ? " off" : ""}`}
            onClick={() => onToggle(it.id)}
            aria-pressed={!off}
            style={{ border: 0, background: "none", padding: 0 }}
          >
            {key}
            {it.label}
          </button>
        ) : (
          <span key={it.id} role="listitem" className="legend-item">
            {key}
            {it.label}
          </span>
        );
      })}
    </div>
  );
}

export interface TooltipState {
  x: number;
  y: number;
  content: ReactNode;
}

/** Tooltip positioned in the chart container's coordinates; flips near edges. */
export function Tooltip({ state, width }: { state: TooltipState | null; width: number }) {
  if (!state) return null;
  const nearLeft = state.x < 110;
  const nearRight = state.x > width - 110;
  const nearTop = state.y < 90;
  const transform = `translate(${nearLeft ? "8px" : nearRight ? "calc(-100% - 8px)" : "-50%"}, ${
    nearTop ? "16px" : "calc(-100% - 12px)"
  })`;
  return (
    <div className="tooltip" style={{ left: state.x, top: state.y, transform }} role="status">
      {state.content}
    </div>
  );
}

export function TooltipRow({
  color,
  label,
  value,
  shape,
}: {
  color?: string;
  label: ReactNode;
  value: ReactNode;
  shape?: "line" | "dot";
}) {
  return (
    <div className="tooltip-row">
      {color &&
        (shape === "dot" ? (
          <span className="dot" style={{ background: color }} />
        ) : (
          <span className="line-key" style={{ background: color }} />
        ))}
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

/** Card with a header, an optional chart/table toggle and a footer note. */
export function ChartCard({
  title,
  subtitle,
  actions,
  legend,
  table,
  footer,
  children,
  className = "",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  legend?: ReactNode;
  table?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={`card ${className}`}>
      <div className="card-head">
        <div>
          <h3 className="card-title">{title}</h3>
          {subtitle && <p className="card-sub">{subtitle}</p>}
        </div>
        <div className="row">
          {actions}
          {table && (
            <div className="segmented" aria-label="View">
              <button aria-pressed={!showTable} onClick={() => setShowTable(false)}>
                Chart
              </button>
              <button aria-pressed={showTable} onClick={() => setShowTable(true)}>
                Table
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="card-body">
        {legend && !showTable && <div style={{ marginBottom: 10 }}>{legend}</div>}
        {showTable ? <div className="table-wrap">{table}</div> : children}
      </div>
      {footer && <div className="card-foot">{footer}</div>}
    </section>
  );
}
