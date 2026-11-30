import * as d3 from "d3";
import { useMemo, useState } from "react";

import { HBars } from "@/charts/Bars";
import { LineChart, type LineSeries } from "@/charts/LineChart";
import { RegimeMap, regimeCells } from "@/charts/RegimeMap";
import { ChartCard, Legend } from "@/charts/core";
import { Loading, PageHead, Segmented, Stat } from "@/components/Controls";
import { useJson } from "@/lib/data";
import { big, dec2, duration, int, ms } from "@/lib/format";
import { SOLVERS, SOLVER_ORDER } from "@/lib/meta";
import type { Race, Scalability, ScalabilityRow, SolverId, Tradeoff } from "@/lib/types";
import { oneOf, useUrlState } from "@/lib/url";

const SCAL_BUDGET = 20;
const REGIME_BUDGET = 5;

type Metric = "time" | "memory";

/** λ values of the λ sweep; plotted at equal steps because the grid includes 0. */
const LAM_GRID = [0, 0.05, 0.1, 0.2, 0.5, 1, 2];

const SWEEPS = [
  { id: "n", col: "n_apps", title: "Candidate apps n", sub: "T = 6, k = 3, λ = 0.2" },
  { id: "T", col: "horizon", title: "Horizon T", sub: "n = 10, k = 3, λ = 0.2" },
  { id: "lam", col: "lam", title: "Penalty λ", sub: "n = 10, T = 6, k = 3" },
] as const;

/** Expected growth exponents from the complexity analysis (README / report). */
const THEORY: Record<string, Record<SolverId, string>> = {
  L: {
    greedy: "≈ 0 · O(T·n log n), independent of L",
    dp: "2 · O(T·L²)",
    bnb: "≤ T · O(L^T) worst case",
    cpsat: "no polynomial bound (NP-hard in general)",
  },
  T: {
    greedy: "1 · linear in T",
    dp: "1 · linear in T",
    bnb: "exponential in T",
    cpsat: "no polynomial bound",
  },
};

function sweepSeries(rows: ScalabilityRow[], sweep: string, col: keyof ScalabilityRow, metric: Metric): LineSeries[] {
  const key = metric === "time" ? "time_median_s" : "peak_python_mb";
  return SOLVER_ORDER.map((s) => {
    const sub = rows.filter((r) => r.sweep === sweep && r.solver === s && r[key] !== null && (r[key] as number) > 0);
    const groups = d3.groups(sub, (r) => r[col] as number).sort((a, b) => a[0] - b[0]);
    return {
      id: s,
      label: SOLVERS[s].short,
      color: SOLVERS[s].color,
      shape: SOLVERS[s].marker,
      points: groups.map(([x, g]) => ({
        x: sweep === "lam" ? LAM_GRID.indexOf(x) : x,
        y: d3.median(g, (r) => r[key] as number) as number,
        lo: d3.min(g, (r) => r[key] as number),
        hi: d3.max(g, (r) => r[key] as number),
      })),
    };
  }).filter((s) => s.points.length);
}

function RaceChart({ race }: { race: Race }) {
  const gap = (u: number) => (100 * (race.optimum - u)) / Math.abs(race.optimum);
  const end = 1000 * Math.max(race.bnb.seconds, race.cpsat.seconds);
  const bnbPts = race.bnb.incumbents.map((i) => ({ x: Math.max(0.01, 1000 * i.seconds), y: gap(i.utility) }));
  const cpPts = race.cpsat.points.map((p) => ({ x: Math.max(0.01, 1000 * p.seconds), y: gap(p.objective) }));
  const boundPts = race.cpsat.points.map((p) => ({ x: Math.max(0.01, 1000 * p.seconds), y: (100 * (p.bound - race.optimum)) / Math.abs(race.optimum) }));
  const series: LineSeries[] = [
    {
      id: "bnb",
      label: "B&B incumbent gap",
      color: SOLVERS.bnb.color,
      shape: "triangle",
      points: [...bnbPts, { x: 1000 * race.bnb.seconds, y: bnbPts[bnbPts.length - 1]?.y ?? 0 }],
    },
    {
      id: "cpsat",
      label: "CP-SAT incumbent gap",
      color: SOLVERS.cpsat.color,
      shape: "diamond",
      points: [...cpPts, { x: 1000 * race.cpsat.seconds, y: cpPts[cpPts.length - 1]?.y ?? 0 }],
    },
    {
      id: "bound",
      label: "CP-SAT bound gap",
      color: "var(--ink-3)",
      shape: "circle",
      points: boundPts.length ? [...boundPts, { x: 1000 * race.cpsat.seconds, y: race.cpsat.final_bound !== null ? (100 * (race.cpsat.final_bound - race.optimum)) / Math.abs(race.optimum) : boundPts[boundPts.length - 1].y }] : [],
      markers: "none",
    },
  ].filter((s) => s.points.length) as LineSeries[];
  const xMin = Math.min(0.01, ...series.flatMap((s) => s.points.map((p) => p.x)));
  return (
    <div className="stack" style={{ gap: 10 }}>
      <Legend items={series.map((s) => ({ id: s.id, label: s.label, color: s.color, shape: s.shape }))} />
      <LineChart
        series={series}
        step
        xLog
        xDomain={[xMin, end * 1.3]}
        height={300}
        xTitle="Wall-clock time (ms, log scale)"
        yTitle="Distance from the optimum (%)"
        xFormat={(v) => d3.format("~g")(v)}
        yFormat={(v) => `${d3.format("~g")(v)}%`}
        valueFormat={(v) => `${v.toFixed(2)}%`}
        tooltipTitle={(v) => duration(v / 1000)}
        refLines={[
          { x: race.dp_ms, label: `DP proves the optimum (${ms(race.dp_ms)})` },
          { y: 0, label: "" },
        ]}
        directLabels={false}
      />
    </div>
  );
}

export default function Complexity() {
  const scal = useJson<Scalability>("scalability.json");
  const races = useJson<Race[]>("race.json");
  const trade = useJson<Tradeoff>("tradeoff.json");
  const [metric, setMetric] = useUrlState<Metric>("metric", "time", oneOf(["time", "memory"] as const));
  const [raceIdx, setRaceIdx] = useState(1);

  const pruning = useMemo(() => {
    if (!scal.data) return [];
    const bnb = scal.data.rows.filter((r) => r.sweep === "T" && r.solver === "bnb" && r.nodes_expanded);
    const g = d3.groups(bnb, (r) => r.horizon).sort((a, b) => a[0] - b[0]);
    return [
      {
        id: "full",
        label: "Full tree L^T",
        color: "var(--ink-3)",
        shape: "circle" as const,
        points: g.map(([T, rows]) => ({ x: T, y: rows[0].L ** T })),
      },
      {
        id: "expanded",
        label: "Nodes expanded",
        color: SOLVERS.bnb.color,
        shape: "triangle" as const,
        points: g.map(([T, rows]) => ({
          x: T,
          y: d3.median(rows, (r) => r.nodes_expanded as number) as number,
          lo: d3.min(rows, (r) => r.nodes_expanded as number),
          hi: d3.max(rows, (r) => r.nodes_expanded as number),
        })),
      },
    ];
  }, [scal.data]);

  if (scal.error) return <Loading error={scal.error} />;
  if (!scal.data) return <Loading />;
  const { rows, fits, regime } = scal.data;

  const legend = (
    <Legend items={SOLVER_ORDER.map((s) => ({ id: s, label: SOLVERS[s].label, color: SOLVERS[s].color, shape: SOLVERS[s].marker }))} />
  );
  const cells = regime ? regimeCells(regime) : [];
  const wins = d3.rollup(cells, (v) => v.length, (c) => c.winner ?? "none");
  const race = races.data?.[raceIdx];

  const realMs = trade.data?.solver_ms_real ?? [];

  return (
    <div className="page">
      <PageHead
        eyebrow="Complexity"
        title="Where each algorithm hits its wall"
        sub="Measured running time and memory on synthetic instances that mimic app-usage predictions (Zipf popularity, daily cycle, log-normal noise). Lines are the median over seeds; bands span the minimum to maximum."
      />
      <div className="toolbar">
        <Segmented
          label="Metric"
          options={["time", "memory"] as const}
          value={metric}
          onChange={setMetric}
          format={(m) => (m === "time" ? "Running time" : "Peak Python heap")}
        />
        {legend}
      </div>

      <div className="grid grid-3">
        {SWEEPS.map((sw) => (
          <ChartCard key={sw.id} title={`Scaling with ${sw.title}`} subtitle={sw.sub}>
            <LineChart
              series={sweepSeries(rows, sw.id, sw.col as keyof ScalabilityRow, metric)}
              yLog
              xTicks={sw.id === "lam" ? LAM_GRID.map((_, i) => i) : undefined}
              xFormat={sw.id === "lam" ? (i) => String(LAM_GRID[i] ?? "") : (v) => String(v)}
              tooltipTitle={sw.id === "lam" ? (i) => `λ = ${LAM_GRID[i]}` : (v) => `${sw.id} = ${v}`}
              yFormat={metric === "time" ? (v) => duration(v) : (v) => `${d3.format("~g")(v)} MB`}
              valueFormat={metric === "time" ? (v) => duration(v) : (v) => `${v.toFixed(2)} MB`}
              xTitle={sw.id === "lam" ? `${sw.title} (grid steps)` : sw.title}
              refLines={metric === "time" ? [{ y: SCAL_BUDGET, label: `${SCAL_BUDGET} s budget` }] : []}
              height={280}
              marginRight={64}
            />
          </ChartCard>
        ))}
      </div>
      {metric === "memory" && (
        <div className="callout">
          <span>
            tracemalloc sees only Python-heap allocations. CP-SAT allocates inside the OR-Tools C++
            core, so its true memory is higher than shown here.
          </span>
        </div>
      )}

      <div className="grid grid-2">
        <ChartCard
          title="Measured growth exponents"
          subtitle="Least-squares slope of log(time) on log(size), fitted on runs that finished within the budget, next to the exponent the analysis predicts."
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Solver</th>
                  <th>Size variable</th>
                  <th className="r">Measured slope</th>
                  <th className="r">R²</th>
                  <th>Theory</th>
                </tr>
              </thead>
              <tbody>
                {SOLVER_ORDER.flatMap((s) =>
                  fits
                    .filter((f) => f.solver === s)
                    .map((f) => (
                      <tr key={`${s}-${f.x}`}>
                        <td>
                          <span className="row">
                            <span className="dot" style={{ background: SOLVERS[s].color }} />
                            {SOLVERS[s].short}
                          </span>
                        </td>
                        <td>{f.x === "L" ? "L = C(n, 3)" : "T"}</td>
                        <td className="r">{f.slope.toFixed(2)}</td>
                        <td className="r">{f.r2.toFixed(2)}</td>
                        <td className="muted" style={{ whiteSpace: "normal", minWidth: 180 }}>
                          {THEORY[f.x][s]}
                        </td>
                      </tr>
                    )),
                )}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
            For small L, NumPy's fixed per-call overhead dominates, so DP's measured slope is below
            the asymptotic 2. A straight fit to B&B or CP-SAT does not imply polynomial growth; it
            only summarises the measured range.
          </p>
        </ChartCard>
        <ChartCard
          title="How much of the tree branch & bound never visits"
          subtitle="Nodes B&B expanded versus the size of the full search tree, n = 10, k = 3 (L = 120)."
          legend={<Legend items={pruning.map((s) => ({ id: s.id, label: s.label, color: s.color, shape: s.shape }))} />}
        >
          <LineChart
            series={pruning}
            yLog
            xTitle="Horizon T"
            yFormat={(v) => big(v)}
            valueFormat={(v) => big(v)}
            tooltipTitle={(v) => `T = ${v}`}
            height={260}
            directLabels={false}
          />
        </ChartCard>
      </div>

      {regime && (
        <ChartCard
          title="Solver regime map: which exact algorithm to use"
          subtitle={`Each cell is coloured by the fastest solver that proved optimality within ${REGIME_BUDGET} s (median of 2 seeds, k = 3, λ = 0.2); the label is its time. Grey cells: nobody finished.`}
          legend={
            <div className="regime-legend">
              {(["dp", "bnb", "cpsat"] as const).map((s) => (
                <span key={s} className="legend-item">
                  <span style={{ width: 12, height: 12, borderRadius: 3, background: SOLVERS[s].color }} />
                  {SOLVERS[s].label} fastest · {wins.get(s) ?? 0} cells
                </span>
              ))}
              <span className="legend-item">
                <span style={{ width: 12, height: 12, borderRadius: 3, background: "var(--surface-2)", border: "1px solid var(--border)" }} />
                none within budget · {wins.get("none") ?? 0} cells
              </span>
            </div>
          }
          footer="Reading the map: up to n = 8 DP is fastest everywhere. From n = 10, B&B wins short horizons, because the greedy warm start plus the admissible bound cut almost everything, while DP keeps the long horizons. From n = 30, DP's L × L overlap matrix holds over 16 million entries and CP-SAT, whose model is linear in n, takes over at short and moderate horizons."
        >
          <RegimeMap rows={regime} budget={REGIME_BUDGET} />
        </ChartCard>
      )}

      {races.data && race && (
        <ChartCard
          title="Anytime race: how fast does each solver get close?"
          subtitle="Distance of the best plan found so far from the true optimum (computed by DP), over time. CP-SAT also reports a proven bound; B&B is warm-started with Greedy."
          actions={
            <div className="segmented">
              {races.data.map((r, i) => (
                <button key={r.label} aria-pressed={i === raceIdx} onClick={() => setRaceIdx(i)}>
                  {r.label}
                </button>
              ))}
            </div>
          }
        >
          <div className="grid" style={{ gridTemplateColumns: "minmax(0, 3fr) minmax(220px, 1fr)", gap: 20 }}>
            <RaceChart race={race} />
            <div className="stack" style={{ gap: 10 }}>
              <Stat label="Instance" value={`n = ${race.n}, T = ${race.T}`} delta={`k = ${race.k}, λ = ${race.lam}, L = ${int(race.L)}, ${big(race.L ** race.T)} plans`} />
              <Stat label="DP" accent={SOLVERS.dp.color} value={ms(race.dp_ms)} delta="optimal, by construction" />
              <Stat
                label="Branch & bound"
                accent={SOLVERS.bnb.color}
                value={duration(race.bnb.seconds)}
                delta={race.bnb.optimal ? `optimal after ${int(race.bnb.nodes)} nodes` : `budget hit, gap ${dec2((100 * (race.optimum - (race.bnb.incumbents.at(-1)?.utility ?? 0))) / race.optimum)}%`}
              />
              <Stat
                label="CP-SAT"
                accent={SOLVERS.cpsat.color}
                value={duration(race.cpsat.seconds)}
                delta={race.cpsat.optimal ? "optimal, proved by bound" : `budget hit, gap ${dec2((100 * (race.optimum - race.cpsat.utility)) / race.optimum)}%`}
              />
            </div>
          </div>
        </ChartCard>
      )}

      {realMs.length > 0 && (
        <ChartCard
          title="Cost per decision on real users"
          subtitle="Mean solve time per hourly decision in the LSApp replay (n = 8, k = 2), by solver and look-ahead H. Greedy ignores H."
        >
          <HBars
            items={realMs
              .slice()
              .sort((a, b) => SOLVER_ORDER.indexOf(a.solver) - SOLVER_ORDER.indexOf(b.solver) || a.horizon - b.horizon)
              .filter((r) => r.solver !== "greedy" || r.horizon === 1)
              .map((r) => ({
                label: r.solver === "greedy" ? "Greedy" : `${SOLVERS[r.solver].short}, H = ${r.horizon}`,
                value: r.mean,
              }))}
            format={(v) => ms(v)}
            labelWidth={120}
          />
        </ChartCard>
      )}
    </div>
  );
}
