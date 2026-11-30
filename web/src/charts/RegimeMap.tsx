import * as d3 from "d3";
import { useMemo, useState } from "react";

import { duration } from "@/lib/format";
import { SOLVERS } from "@/lib/meta";
import type { RegimeRow } from "@/lib/types";

import { Tooltip, TooltipRow, useWidth, type TooltipState } from "./core";

type Exact = "dp" | "bnb" | "cpsat";
const EXACT: Exact[] = ["dp", "bnb", "cpsat"];

export interface RegimeCell {
  n: number;
  T: number;
  L: number;
  times: Partial<Record<Exact, number>>;
  winner: Exact | null;
}

/** Median time per solver per (n, T); a solver counts only if every seed proved optimality. */
export function regimeCells(rows: RegimeRow[]): RegimeCell[] {
  const groups = d3.group(rows, (r) => `${r.n_apps}|${r.horizon}`);
  const cells: RegimeCell[] = [];
  for (const [key, list] of groups) {
    const [n, T] = key.split("|").map(Number);
    const times: Partial<Record<Exact, number>> = {};
    for (const s of EXACT) {
      const runs = list.filter((r) => r.solver === s);
      if (runs.length && runs.every((r) => r.optimal && r.time_median_s !== null)) {
        times[s] = d3.median(runs, (r) => r.time_median_s as number);
      }
    }
    const winner = (d3.least(EXACT.filter((s) => times[s] !== undefined), (s) => times[s]) ?? null) as Exact | null;
    cells.push({ n, T, L: list[0].L, times, winner });
  }
  return cells;
}

/**
 * Which exact solver to use at which problem size: rows are the number of
 * candidate apps n, columns the horizon T. Each cell is coloured by the
 * fastest solver that proved optimality within the budget and labelled with
 * its time; grey cells were not solved by anyone within the budget.
 */
export function RegimeMap({ rows, budget }: { rows: RegimeRow[]; budget: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState | null>(null);
  const cells = useMemo(() => regimeCells(rows), [rows]);
  const ns = Array.from(new Set(cells.map((c) => c.n))).sort((a, b) => a - b);
  const Ts = Array.from(new Set(cells.map((c) => c.T))).sort((a, b) => a - b);
  const m = { top: 8, right: 8, bottom: 40, left: 96 };
  const rowH = 34;
  const height = m.top + ns.length * rowH + m.bottom;
  const x = d3.scaleBand<number>().domain(Ts).range([m.left, Math.max(m.left + 10, width - m.right)]).paddingInner(0.06);
  const y = d3.scaleBand<number>().domain(ns).range([m.top, m.top + ns.length * rowH]).paddingInner(0.08);
  const L = new Map(cells.map((c) => [c.n, c.L]));

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Fastest exact solver by problem size">
          {ns.map((n) => (
            <text key={n} x={m.left - 10} y={(y(n) ?? 0) + y.bandwidth() / 2} dy="0.32em" textAnchor="end" style={{ fill: "var(--ink-2)", fontSize: 11.5 }}>
              n = {n} <tspan style={{ fill: "var(--ink-3)" }}>(L = {d3.format("~s")(L.get(n) ?? 0)})</tspan>
            </text>
          ))}
          {Ts.map((T) => (
            <text key={T} x={(x(T) ?? 0) + x.bandwidth() / 2} y={m.top + ns.length * rowH + 16} textAnchor="middle" className="axis" style={{ fill: "var(--ink-3)", fontSize: 11 }}>
              {T}
            </text>
          ))}
          <text x={(m.left + width - m.right) / 2} y={height - 6} textAnchor="middle" className="axis-title">
            Planning horizon T (periods)
          </text>
          {cells.map((c) => {
            const color = c.winner ? SOLVERS[c.winner].color : "var(--surface-2)";
            const t = c.winner ? (c.times[c.winner] as number) : undefined;
            const darkText = c.winner === "cpsat";
            return (
              <g key={`${c.n}-${c.T}`}>
                <rect
                  x={x(c.T)}
                  y={y(c.n)}
                  width={x.bandwidth()}
                  height={y.bandwidth()}
                  rx={5}
                  style={{ fill: color }}
                  onPointerEnter={() =>
                    setTip({
                      x: (x(c.T) ?? 0) + x.bandwidth() / 2,
                      y: y(c.n) ?? 0,
                      content: (
                        <>
                          <div className="tooltip-title">
                            n = {c.n}, T = {c.T} · L = {d3.format(",")(c.L)}
                          </div>
                          {EXACT.map((s) => (
                            <TooltipRow
                              key={s}
                              color={SOLVERS[s].color}
                              label={SOLVERS[s].short}
                              value={c.times[s] !== undefined ? duration(c.times[s] as number) : `> ${budget} s`}
                            />
                          ))}
                        </>
                      ),
                    })
                  }
                  onPointerLeave={() => setTip(null)}
                />
                {x.bandwidth() > 40 && (
                  <text
                    x={(x(c.T) ?? 0) + x.bandwidth() / 2}
                    y={(y(c.n) ?? 0) + y.bandwidth() / 2}
                    dy="0.32em"
                    textAnchor="middle"
                    className="num"
                    style={{
                      fill: c.winner ? (darkText ? "#0b0b0b" : "#ffffff") : "var(--ink-3)",
                      fontSize: 10.5,
                      fontWeight: 600,
                      pointerEvents: "none",
                    }}
                  >
                    {t !== undefined ? duration(t) : "—"}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      <Tooltip state={tip} width={width} />
    </div>
  );
}
