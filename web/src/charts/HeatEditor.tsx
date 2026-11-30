import * as d3 from "d3";
import { useRef, useState } from "react";

import { shortName } from "@/lib/meta";

import { Tooltip, TooltipRow, useWidth, type TooltipState } from "./core";

const STEPS = ["--seq-0", "--seq-1", "--seq-2", "--seq-3", "--seq-4", "--seq-5", "--seq-6", "--seq-7"];

/** Sequential colour (one hue) for a value in [0, vmax]. */
export function seqColor(v: number, vmax: number): string {
  const t = Math.max(0, Math.min(1, v / (vmax || 1)));
  return `var(${STEPS[Math.round(t * (STEPS.length - 1))]})`;
}

/** Text colour that stays legible on the sequential step. */
function inkOn(v: number, vmax: number): string {
  const t = v / (vmax || 1);
  return t > 0.55 ? "#ffffff" : "var(--ink-1)";
}

interface Props {
  values: number[][]; // [t][app]
  apps: string[];
  hours: string[];
  editable: boolean;
  onChange: (values: number[][]) => void;
  /** Optimal plan (sets of apps per period), outlined on the grid. */
  highlight?: number[][];
  highlightColor?: string;
  vmax?: number;
}

/**
 * The instance as an editable heatmap: rows are apps, columns are periods.
 * Drag a cell up or down to change its predicted value; the solvers re-run
 * live through the API. Cells in the optimal plan are outlined.
 */
export function HeatEditor({
  values,
  apps,
  hours,
  editable,
  onChange,
  highlight,
  highlightColor = "var(--ink-1)",
  vmax = 3.5,
}: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState | null>(null);
  const drag = useRef<{ t: number; a: number; y0: number; v0: number } | null>(null);
  const T = values.length;
  const n = apps.length;
  const labelW = 82;
  const cell = Math.max(24, Math.min(48, (width - labelW) / Math.max(T, 1)));
  const rowH = 30;
  const height = n * rowH + 24;
  const x = d3.scaleBand<number>().domain(d3.range(T)).range([labelW, labelW + cell * T]).paddingInner(0.08);

  const onDown = (e: React.PointerEvent, t: number, a: number) => {
    if (!editable) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { t, a, y0: e.clientY, v0: values[t][a] };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const v = Math.max(0, Math.min(5, Math.round((d.v0 + (d.y0 - e.clientY) / 30) * 10) / 10));
    if (v !== values[d.t][d.a]) {
      const next = values.map((row) => row.slice());
      next[d.t][d.a] = v;
      onChange(next);
    }
  };
  const onUp = () => {
    drag.current = null;
  };

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          className="heat-editor"
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          role="img"
          aria-label="Predicted value per app and period"
        >
          {hours.map((h, t) => (
            <text key={h + t} x={(x(t) ?? 0) + x.bandwidth() / 2} y={12} textAnchor="middle" className="axis" style={{ fill: "var(--ink-3)", fontSize: 11 }}>
              {h}h
            </text>
          ))}
          {apps.map((app, a) => (
            <g key={app + a} transform={`translate(0,${20 + a * rowH})`}>
              <text x={labelW - 8} y={rowH / 2} dy="0.32em" textAnchor="end" style={{ fill: "var(--ink-2)", fontSize: 12 }}>
                {shortName(app, 11)}
              </text>
              {values.map((row, t) => {
                const v = row[a];
                const on = highlight?.[t]?.includes(a);
                return (
                  <g key={t}>
                    <rect
                      className="cell"
                      x={x(t)}
                      y={2}
                      width={x.bandwidth()}
                      height={rowH - 4}
                      rx={5}
                      style={{ fill: seqColor(v, vmax), cursor: editable ? "ns-resize" : "default" }}
                      onPointerDown={(e) => onDown(e, t, a)}
                      onDoubleClick={() => {
                        if (!editable) return;
                        const next = values.map((r) => r.slice());
                        next[t][a] = 0;
                        onChange(next);
                      }}
                      onPointerEnter={() => {
                        setTip({
                          x: (x(t) ?? 0) + x.bandwidth() / 2,
                          y: 20 + a * rowH,
                          content: (
                            <>
                              <div className="tooltip-title">
                                {app} · {hours[t]}:00
                              </div>
                              <TooltipRow label="predicted value" value={v.toFixed(2)} />
                              {on && <TooltipRow color={highlightColor} label="in the optimal plan" value="✓" />}
                              {editable && <div className="muted" style={{ marginTop: 4 }}>Drag to change · double-click to zero</div>}
                            </>
                          ),
                        });
                      }}
                      onPointerLeave={() => setTip(null)}
                    />
                    {on && (
                      <rect
                        x={(x(t) ?? 0) + 1.5}
                        y={3.5}
                        width={x.bandwidth() - 3}
                        height={rowH - 7}
                        rx={4}
                        style={{ fill: "none", stroke: highlightColor, strokeWidth: 2.5, pointerEvents: "none" }}
                      />
                    )}
                    {x.bandwidth() >= 26 && (
                      <text
                        x={(x(t) ?? 0) + x.bandwidth() / 2}
                        y={rowH / 2}
                        dy="0.32em"
                        textAnchor="middle"
                        className="num"
                        style={{ fill: inkOn(v, vmax), fontSize: 10.5, fontWeight: 550, pointerEvents: "none" }}
                      >
                        {v.toFixed(1)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      )}
      <Tooltip state={tip} width={width} />
    </div>
  );
}

/**
 * Plan ribbon: the layouts a solver chose (rows = apps, columns = periods),
 * with replaced shortcuts marked above each column.
 */
export function PlanRibbon({
  plan,
  layouts,
  apps,
  color,
  label,
}: {
  plan: number[];
  layouts: number[][];
  apps: string[];
  color: string;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const T = plan.length;
  const labelW = 82;
  const rowH = 14;
  const height = apps.length * rowH + 30;
  const cellW = Math.max(18, Math.min(48, (width - labelW) / Math.max(T, 1)));
  const x = d3.scaleBand<number>().domain(d3.range(T)).range([labelW, labelW + cellW * T]).paddingInner(0.08);
  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`${label} plan`}>
          <text x={0} y={11} style={{ fill: "var(--ink-1)", fontSize: 12, fontWeight: 600 }}>
            {label}
          </text>
          {plan.map((j, t) => {
            if (t === 0) return null;
            const prev = layouts[plan[t - 1]];
            const sw = layouts[j].filter((a) => !prev.includes(a)).length;
            return d3.range(sw).map((i) => (
              <rect
                key={`${t}-${i}`}
                x={(x(t) ?? 0) + x.bandwidth() / 2 - (sw * 4 - 1) / 2 + i * 4}
                y={16}
                width={3}
                height={5}
                rx={1}
                style={{ fill: "var(--ink-2)" }}
              />
            ));
          })}
          {apps.map((app, a) => (
            <g key={app + a} transform={`translate(0,${24 + a * rowH})`}>
              <text x={labelW - 8} y={rowH / 2} dy="0.32em" textAnchor="end" style={{ fill: "var(--ink-3)", fontSize: 10.5 }}>
                {shortName(app, 11)}
              </text>
              {plan.map((j, t) => (
                <rect
                  key={t}
                  x={x(t)}
                  y={1}
                  width={x.bandwidth()}
                  height={rowH - 2}
                  rx={3}
                  style={{ fill: layouts[j].includes(a) ? color : "var(--surface-2)" }}
                />
              ))}
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}
