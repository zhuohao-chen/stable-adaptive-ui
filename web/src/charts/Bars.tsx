import * as d3 from "d3";
import { useState } from "react";

import { BandXAxis, Tooltip, TooltipRow, useWidth, YAxis, type TooltipState } from "./core";

/** Path for a bar with 4px rounded data-end and a square baseline. */
function barPath(x: number, y: number, w: number, h: number, horizontal: boolean): string {
  const r = Math.min(4, (horizontal ? h : w) / 2, horizontal ? w : h);
  if (horizontal) {
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
  }
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Single-series column chart (one colour), with a per-bar tooltip. */
export function Columns({
  values,
  labels,
  height = 200,
  color = "var(--accent)",
  yFormat = d3.format("~s"),
  valueLabel,
  every = 1,
  highlight,
  xTitle,
}: {
  values: number[];
  labels: (i: number) => string;
  height?: number;
  color?: string;
  yFormat?: (v: number) => string;
  valueLabel: string;
  every?: number;
  highlight?: (i: number) => boolean;
  xTitle?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const m = { top: 10, right: 8, bottom: xTitle ? 40 : 26, left: 44 };
  const iw = Math.max(10, width - m.left - m.right);
  const ih = height - m.top - m.bottom;
  const x = d3.scaleBand<number>().domain(d3.range(values.length)).range([0, iw]).paddingInner(0.12);
  const y = d3.scaleLinear().domain([0, d3.max(values) ?? 1]).nice().range([ih, 0]);
  const bw = Math.min(24, x.bandwidth());

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={valueLabel}>
          <g transform={`translate(${m.left},${m.top})`}>
            <YAxis scale={y} count={4} format={yFormat} width={iw} />
            <BandXAxis scale={x} height={ih} format={(i) => labels(i)} every={every} title={xTitle} />
            {values.map((v, i) => {
              const bx = (x(i) ?? 0) + (x.bandwidth() - bw) / 2;
              const dim = highlight ? !highlight(i) : false;
              return (
                <g key={i}>
                  <path
                    d={barPath(bx, y(v), bw, ih - y(v), false)}
                    style={{ fill: color, opacity: hover === i ? 0.75 : dim ? 0.45 : 1 }}
                  />
                  <rect
                    x={x(i)}
                    width={x.bandwidth()}
                    y={0}
                    height={ih}
                    fill="transparent"
                    onPointerMove={() => {
                      setHover(i);
                      setTip({
                        x: m.left + bx + bw / 2,
                        y: m.top + y(v),
                        content: (
                          <>
                            <div className="tooltip-title">{labels(i)}</div>
                            <TooltipRow label={valueLabel} value={d3.format(",")(v)} />
                          </>
                        ),
                      });
                    }}
                    onPointerLeave={() => {
                      setHover(null);
                      setTip(null);
                    }}
                  />
                </g>
              );
            })}
          </g>
        </svg>
      )}
      <Tooltip state={tip} width={width} />
    </div>
  );
}

/** Ranked horizontal bars with the value at the bar tip. */
export function HBars({
  items,
  color = "var(--accent)",
  format = d3.format(","),
  barHeight = 14,
  labelWidth = 130,
}: {
  items: { label: string; value: number }[];
  color?: string;
  format?: (v: number) => string;
  barHeight?: number;
  labelWidth?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const row = barHeight + 12;
  const height = items.length * row;
  const valueW = 58;
  const x = d3
    .scaleLinear()
    .domain([0, d3.max(items, (d) => d.value) ?? 1])
    .range([0, Math.max(10, width - labelWidth - valueW)]);
  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Ranked bars">
          {items.map((d, i) => (
            <g key={d.label} transform={`translate(0,${i * row})`}>
              <text x={labelWidth - 10} y={row / 2} dy="0.32em" textAnchor="end" style={{ fill: "var(--ink-2)", fontSize: 12 }}>
                {d.label}
              </text>
              <path d={barPath(labelWidth, (row - barHeight) / 2, Math.max(1, x(d.value)), barHeight, true)} style={{ fill: color }} />
              <text
                x={labelWidth + x(d.value) + 6}
                y={row / 2}
                dy="0.32em"
                className="num"
                style={{ fill: "var(--ink-2)", fontSize: 11.5 }}
              >
                {format(d.value)}
              </text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}
