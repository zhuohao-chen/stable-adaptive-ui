import * as d3 from "d3";
import { useMemo, useState } from "react";

import { TeX } from "@/components/Math";
import { monogram } from "@/lib/meta";
import type { DPTraceData } from "@/lib/types";

import { Tooltip, TooltipRow, useWidth, type TooltipState } from "./core";
import { seqColor } from "./HeatEditor";

interface Props {
  trace: DPTraceData;
  layouts: number[][];
  apps: string[];
  hours: string[];
  plan: number[];
  greedyPlan: number[];
  lam: number;
  k: number;
  /** Number of computed columns shown (0..T). */
  step: number;
}

interface Focus {
  t: number;
  j: number;
}

const sw = (a: number[], b: number[]) => b.filter((x) => !a.includes(x)).length;

/**
 * The DP as a trellis (Viterbi-style lattice): one column per period, one
 * node per layout. Node shade is F_t(j), the best utility of any plan that
 * ends in layout j at period t. Grey edges are the back-pointers (each node's
 * best predecessor); the blue path is the optimum recovered from them, the
 * orange path is what Greedy did.
 */
export function Trellis({ trace, layouts, apps, hours, plan, greedyPlan, lam, k, step }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [focus, setFocus] = useState<Focus | null>(null);
  const [tip, setTip] = useState<TooltipState | null>(null);
  const T = trace.f.length;
  const L = layouts.length;
  const showLabels = L <= 40;
  const rowH = L <= 12 ? 26 : L <= 24 ? 18 : L <= 40 ? 13 : Math.max(4, 520 / L);
  const top = 26;
  const height = top + L * rowH + 12;
  const left = showLabels ? 92 : 24;
  const x = d3
    .scalePoint<number>()
    .domain(d3.range(T))
    .range([left + 20, Math.max(left + 60, width - 30)]);
  const y = (j: number) => top + j * rowH + rowH / 2;
  const r = Math.max(2, Math.min(rowH * 0.36, 7.5));

  const colExtent = useMemo(
    () => trace.f.map((col) => [d3.min(col) ?? 0, d3.max(col) ?? 1] as [number, number]),
    [trace.f],
  );
  const label = (j: number) => layouts[j].map((a) => monogram(apps[a])).join("·");
  const names = (j: number) => layouts[j].map((a) => apps[a]).join(", ");

  // Path to highlight: hovered node's ancestry, else the optimum (when
  // complete), else the best partial plan of the last computed column.
  const path = useMemo(() => {
    let end: Focus | null = focus && focus.t < step ? focus : null;
    if (!end && step === T) return plan.map((j, t) => ({ t, j }));
    if (!end && step > 0) {
      const col = trace.f[step - 1];
      end = { t: step - 1, j: col.indexOf(d3.max(col) as number) };
    }
    if (!end) return [];
    const out = [end];
    for (let t = end.t; t > 0; t--) out.unshift({ t: t - 1, j: trace.back[t][out[0].j] });
    return out;
  }, [focus, step, T, plan, trace]);

  const focusNode = focus && focus.t < step ? focus : path[path.length - 1];
  const eq = focusNode
    ? (() => {
        const { t, j } = focusNode;
        const val = trace.layout_values[t][j];
        if (t === 0) {
          return String.raw`F_{0}(${label(j).replace(/·/g, "\\cdot ")}) = \mathrm{val}_0 = ${val.toFixed(2)}`;
        }
        const i = trace.back[t][j];
        const cost = sw(layouts[i], layouts[j]);
        return String.raw`F_{${t}}(j) = \underbrace{${val.toFixed(2)}}_{\mathrm{val}_{${t}}(j)} + \max_i\big[F_{${t - 1}}(i) - \lambda\,\mathrm{sw}(i,j)\big] = ${val.toFixed(2)} + \big(${trace.f[t - 1][i].toFixed(2)} - ${lam}\cdot ${cost}\big) = ${trace.f[t][j].toFixed(2)}`;
      })()
    : String.raw`F_t(j) = \mathrm{val}_t(j) + \max_i\big[F_{t-1}(i) - \lambda\,\mathrm{sw}(i,j)\big]`;

  const pathLine = d3
    .line<Focus>()
    .x((p) => x(p.t) ?? 0)
    .y((p) => y(p.j));

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div ref={ref} className="chart-wrap" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label="Dynamic programming trellis">
            {d3.range(T).map((t) => (
              <text
                key={t}
                x={x(t)}
                y={12}
                textAnchor="middle"
                style={{ fill: t < step ? "var(--ink-2)" : "var(--ink-3)", fontSize: 11, fontWeight: 600 }}
              >
                {hours[t]}h
              </text>
            ))}
            {showLabels &&
              layouts.map((_, j) => (
                <text key={j} x={left - 6} y={y(j)} dy="0.32em" textAnchor="end" style={{ fill: "var(--ink-3)", fontSize: Math.min(11, rowH - 2) }}>
                  {label(j)}
                </text>
              ))}
            {/* back-pointer edges */}
            <g style={{ stroke: "var(--axis)", strokeWidth: 1, fill: "none" }}>
              {d3.range(1, Math.min(step, T)).flatMap((t) =>
                layouts.map((_, j) => (
                  <line
                    key={`${t}-${j}`}
                    x1={x(t - 1)}
                    y1={y(trace.back[t][j])}
                    x2={x(t)}
                    y2={y(j)}
                    opacity={L > 40 ? 0.35 : 0.7}
                  />
                )),
              )}
            </g>
            {step === T && (
              <path
                d={pathLine(greedyPlan.map((j, t) => ({ t, j }))) ?? ""}
                style={{ fill: "none", stroke: "var(--c-greedy)", strokeWidth: 2, strokeLinejoin: "round", opacity: 0.9 }}
              />
            )}
            <path
              d={pathLine(path) ?? ""}
              style={{ fill: "none", stroke: "var(--c-dp)", strokeWidth: 3, strokeLinejoin: "round", strokeLinecap: "round" }}
            />
            {d3.range(T).map((t) =>
              layouts.map((_, j) => {
                const done = t < step;
                const [lo, hi] = colExtent[t];
                const v = trace.f[t][j];
                const onPath = path.some((p) => p.t === t && p.j === j);
                return (
                  <circle
                    key={`${t}-${j}`}
                    className="trellis-node"
                    cx={x(t)}
                    cy={y(j)}
                    r={onPath ? r + 1.5 : r}
                    style={{
                      fill: done ? seqColor(v - lo, hi - lo) : "var(--surface)",
                      stroke: onPath ? "var(--c-dp)" : done ? "var(--surface)" : "var(--axis)",
                      strokeWidth: onPath ? 2.5 : 1.5,
                    }}
                    onPointerEnter={() => {
                      if (!done) return;
                      setFocus({ t, j });
                      const i = t > 0 ? trace.back[t][j] : -1;
                      setTip({
                        x: x(t) ?? 0,
                        y: y(j) - r,
                        content: (
                          <>
                            <div className="tooltip-title">
                              {hours[t]}:00 · {names(j)}
                            </div>
                            <TooltipRow label="F, best utility up to here" value={v.toFixed(2)} />
                            <TooltipRow label="value of this layout" value={trace.layout_values[t][j].toFixed(2)} />
                            {i >= 0 && <TooltipRow label={`best predecessor: ${names(i)}`} value={`${sw(layouts[i], layouts[j])} swap${sw(layouts[i], layouts[j]) === 1 ? "" : "s"}`} />}
                          </>
                        ),
                      });
                    }}
                    onPointerLeave={() => {
                      setFocus(null);
                      setTip(null);
                    }}
                  />
                );
              }),
            )}
          </svg>
        )}
        <Tooltip state={tip} width={width} />
      </div>
      <div className="equation">
        <TeX block>{eq}</TeX>
      </div>
      <p className="muted" style={{ fontSize: 12 }}>
        {L} layouts × {T} periods = {L * T} states, {L * L * Math.max(T - 1, 0)} transitions evaluated
        (O(T·L²)). Each state keeps one back-pointer, which is all the memory the optimal plan
        needs. k = {k}, λ = {lam}.
      </p>
    </div>
  );
}
