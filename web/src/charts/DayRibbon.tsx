import * as d3 from "d3";
import { useState } from "react";

import { hour as fmtHour } from "@/lib/format";
import { hasApp, switchCost } from "@/lib/layout";
import { shortName } from "@/lib/meta";

import { Tooltip, TooltipRow, useWidth, type TooltipState } from "./core";

export interface RibbonPolicy {
  id: string;
  label: string;
  color: string;
  /** One mask per hour of the day. */
  masks: number[];
  /** Layout shown just before the first hour (for the switch count at 00:00). */
  prev: number | null;
}

interface Props {
  apps: string[];
  policies: RibbonPolicy[];
  /** Actual launches, [hour][app]. */
  counts: number[][];
  current: number;
  onSeek: (hour: number) => void;
}

const ROW = 15;
const LABEL_W = 104;
const HEAD = 22;
const GAP = 18;

/**
 * Layout timeline: for each policy, rows are apps and columns are hours. A
 * filled cell means the app was on the shortcut bar. Dots are actual
 * launches: filled = caught by a shortcut (hit), hollow = missed. Ticks above
 * a column count replaced shortcuts. Click a column to jump the replay there.
 */
export function DayRibbon({ apps, policies, counts, current, onSeek }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState | null>(null);
  const n = apps.length;
  const panelH = HEAD + n * ROW;
  const height = policies.length * panelH + (policies.length - 1) * GAP + 26;
  const x = d3
    .scaleBand<number>()
    .domain(d3.range(24))
    .range([LABEL_W, Math.max(LABEL_W + 24, width)])
    .paddingInner(0.08);
  const maxCount = Math.max(1, d3.max(counts.flat()) ?? 1);
  const r = d3.scaleSqrt().domain([0, maxCount]).range([0, Math.min(ROW, x.bandwidth()) * 0.42]);

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Shortcut layout per hour for each policy">
          <rect
            x={(x(current) ?? 0) - 2}
            y={0}
            width={x.bandwidth() + 4}
            height={height - 22}
            rx={4}
            style={{ fill: "var(--accent-soft)" }}
          />
          {policies.map((pol, pi) => {
            const top = pi * (panelH + GAP);
            return (
              <g key={pol.id} transform={`translate(0,${top})`}>
                <rect x={0} y={3} width={10} height={10} rx={2.5} style={{ fill: pol.color }} />
                <text x={16} y={12} style={{ fill: "var(--ink-1)", fontSize: 12, fontWeight: 600 }}>
                  {pol.label}
                </text>
                {pol.masks.map((mask, h) => {
                  const sw = switchCost(h === 0 ? pol.prev : pol.masks[h - 1], mask);
                  return sw > 0 ? (
                    <g key={`sw-${h}`}>
                      {d3.range(sw).map((i) => (
                        <rect
                          key={i}
                          x={(x(h) ?? 0) + x.bandwidth() / 2 - (sw * 4 - 1) / 2 + i * 4}
                          y={HEAD - 8}
                          width={3}
                          height={5}
                          rx={1}
                          style={{ fill: "var(--ink-2)" }}
                        />
                      ))}
                    </g>
                  ) : null;
                })}
                {apps.map((app, a) => (
                  <g key={app} transform={`translate(0,${HEAD + a * ROW})`}>
                    <text x={LABEL_W - 8} y={ROW / 2} dy="0.32em" textAnchor="end" className="axis" style={{ fontSize: 11, fill: "var(--ink-2)" }}>
                      {shortName(app, 14)}
                    </text>
                    {d3.range(24).map((h) => {
                      const on = hasApp(pol.masks[h], a);
                      const c = counts[h]?.[a] ?? 0;
                      return (
                        <g key={h}>
                          <rect
                            className="ribbon-cell"
                            x={x(h)}
                            y={1}
                            width={x.bandwidth()}
                            height={ROW - 2}
                            rx={3}
                            style={{
                              fill: on ? pol.color : "var(--surface-2)",
                              opacity: on ? 0.92 : 1,
                            }}
                            onClick={() => onSeek(h)}
                            onPointerMove={(e) => {
                              const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                              setTip({
                                x: e.clientX - box.left,
                                y: e.clientY - box.top,
                                content: (
                                  <>
                                    <div className="tooltip-title">
                                      {app} · {fmtHour(h)}
                                    </div>
                                    <TooltipRow color={pol.color} label={pol.label} value={on ? "On the bar" : "Not shown"} shape="dot" />
                                    <TooltipRow label="actual launches" value={c} />
                                    {c > 0 && <TooltipRow label="" value={on ? `${c} hit${c > 1 ? "s" : ""}` : `${c} missed`} />}
                                  </>
                                ),
                              });
                            }}
                            onPointerLeave={() => setTip(null)}
                          />
                          {c > 0 && (
                            <circle
                              cx={(x(h) ?? 0) + x.bandwidth() / 2}
                              cy={ROW / 2}
                              r={Math.max(2.5, r(c))}
                              style={{
                                fill: on ? "#fff" : "none",
                                stroke: on ? "rgba(0,0,0,0.25)" : "var(--ink-2)",
                                strokeWidth: on ? 1 : 1.5,
                                pointerEvents: "none",
                              }}
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                ))}
              </g>
            );
          })}
          <g className="axis">
            {d3.range(0, 24, width < 600 ? 6 : 3).map((h) => (
              <text key={h} x={(x(h) ?? 0) + x.bandwidth() / 2} y={height - 6} textAnchor="middle">
                {fmtHour(h)}
              </text>
            ))}
          </g>
        </svg>
      )}
      <Tooltip state={tip} width={width} />
    </div>
  );
}

/** Hour × app heatmap of predicted value with actual launches overlaid. */
export function ExpectationMap({
  apps,
  predictions,
  counts,
  current,
  onSeek,
  row = ROW,
}: {
  row?: number;
  apps: string[];
  predictions: number[][];
  counts: number[][];
  current: number;
  onSeek: (h: number) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState | null>(null);
  const n = apps.length;
  const height = n * row + 26;
  const x = d3
    .scaleBand<number>()
    .domain(d3.range(24))
    .range([LABEL_W, Math.max(LABEL_W + 24, width)])
    .paddingInner(0.08);
  const vmax = Math.max(1e-6, d3.max(predictions.flat()) ?? 1);
  const steps = ["--seq-0", "--seq-1", "--seq-2", "--seq-3", "--seq-4", "--seq-5", "--seq-6", "--seq-7"];
  const color = (v: number) => {
    const t = Math.sqrt(v / vmax);
    return `var(${steps[Math.min(steps.length - 1, Math.round(t * (steps.length - 1)))]})`;
  };
  const maxCount = Math.max(1, d3.max(counts.flat()) ?? 1);
  const r = d3.scaleSqrt().domain([0, maxCount]).range([0, Math.min(row, x.bandwidth()) * 0.42]);

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Predicted value per app and hour">
          <rect
            x={(x(current) ?? 0) - 2}
            y={0}
            width={x.bandwidth() + 4}
            height={n * row + 2}
            rx={4}
            style={{ fill: "none", stroke: "var(--ink-1)", strokeWidth: 1.5 }}
          />
          {apps.map((app, a) => (
            <g key={app} transform={`translate(0,${a * row})`}>
              <text x={LABEL_W - 8} y={row / 2} dy="0.32em" textAnchor="end" style={{ fontSize: 11, fill: "var(--ink-2)" }}>
                {shortName(app, 14)}
              </text>
              {d3.range(24).map((h) => {
                const v = predictions[h]?.[a] ?? 0;
                const c = counts[h]?.[a] ?? 0;
                return (
                  <g key={h}>
                    <rect
                      className="ribbon-cell"
                      x={x(h)}
                      y={1}
                      width={x.bandwidth()}
                      height={row - 2}
                      rx={3}
                      style={{ fill: color(v) }}
                      onClick={() => onSeek(h)}
                      onPointerMove={(e) => {
                        const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                        setTip({
                          x: e.clientX - box.left,
                          y: e.clientY - box.top,
                          content: (
                            <>
                              <div className="tooltip-title">
                                {app} · {fmtHour(h)}
                              </div>
                              <TooltipRow label="predicted value (normalised)" value={v.toFixed(2)} />
                              <TooltipRow label="actual launches" value={c} />
                            </>
                          ),
                        });
                      }}
                      onPointerLeave={() => setTip(null)}
                    />
                    {c > 0 && (
                      <circle
                        cx={(x(h) ?? 0) + x.bandwidth() / 2}
                        cy={row / 2}
                        r={Math.max(2.5, r(c))}
                        style={{ fill: "none", stroke: "var(--ink-1)", strokeWidth: 1.4, pointerEvents: "none" }}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          <g className="axis">
            {d3.range(0, 24, width < 600 ? 6 : 3).map((h) => (
              <text key={h} x={(x(h) ?? 0) + x.bandwidth() / 2} y={height - 6} textAnchor="middle">
                {fmtHour(h)}
              </text>
            ))}
          </g>
        </svg>
      )}
      <Tooltip state={tip} width={width} />
    </div>
  );
}
