import * as d3 from "d3";
import { useEffect, useMemo, useRef, useState } from "react";

import { HeatEditor, PlanRibbon } from "@/charts/HeatEditor";
import { LineChart } from "@/charts/LineChart";
import { SearchTree } from "@/charts/SearchTree";
import { Trellis } from "@/charts/Trellis";
import { Legend } from "@/charts/core";
import { Loading, PageHead, RangeSlider, Segmented } from "@/components/Controls";
import { IconBolt, IconCheck, IconPause, IconPlay, IconRestart, IconShuffle } from "@/components/Icons";
import { TeX } from "@/components/Math";
import { solveLab, useApiStatus } from "@/lib/api";
import { useJson } from "@/lib/data";
import { big, dec2, duration, int, ms, signed } from "@/lib/format";
import { SOLVERS } from "@/lib/meta";
import type { LabPreset, LabResult, SolverId } from "@/lib/types";
import { oneOf, useUrlState } from "@/lib/url";

const MAX_LAYOUTS = 126;
const choose = (n: number, k: number) => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};

interface Working {
  values: number[][];
  k: number;
  lam: number;
  apps: string[];
  hours: string[];
}

type Tab = "dp" | "bnb" | "cpsat";

/** Step through 0..max with play/pause; restarts from 0 when played at the end. */
function usePlayer(max: number, msPerStep: number) {
  const [step, setStep] = useState(max);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    setStep(max);
    setPlaying(false);
  }, [max]);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setStep((s) => {
        if (s >= max) {
          setPlaying(false);
          return max;
        }
        return s + Math.max(1, Math.ceil(max / 120));
      });
    }, msPerStep);
    return () => clearInterval(id);
  }, [playing, max, msPerStep]);
  const toggle = () => {
    if (!playing && step >= max) setStep(0);
    setPlaying((p) => !p);
  };
  return { step: Math.min(step, max), setStep, playing, setPlaying, toggle };
}

function Player({
  player,
  max,
  label,
}: {
  player: ReturnType<typeof usePlayer>;
  max: number;
  label: (s: number) => string;
}) {
  return (
    <div className="player">
      <button className="btn btn-primary" onClick={player.toggle} style={{ minWidth: 86 }}>
        {player.playing ? <IconPause /> : <IconPlay />}
        {player.playing ? "Pause" : "Animate"}
      </button>
      <button
        className="btn btn-icon"
        aria-label="Back to start"
        onClick={() => {
          player.setPlaying(false);
          player.setStep(0);
        }}
      >
        <IconRestart />
      </button>
      <input
        type="range"
        min={0}
        max={max}
        value={player.step}
        aria-label="Algorithm step"
        onChange={(e) => {
          player.setPlaying(false);
          player.setStep(Number(e.target.value));
        }}
      />
      <span className="num" style={{ minWidth: 150, fontSize: 12.5, color: "var(--ink-2)" }}>
        {label(player.step)}
      </span>
    </div>
  );
}

function randomValues(T: number, n: number): number[][] {
  const base = d3.shuffle(d3.range(n).map((i) => 2.6 / (i + 1) ** 0.8));
  const phase = d3.range(n).map(() => Math.random() * Math.PI * 2);
  return d3.range(T).map((t) =>
    base.map((b, a) => Math.round(Math.max(0, b * (1 + 0.8 * Math.sin(t / 1.6 + phase[a])) * (0.7 + Math.random() * 0.6)) * 10) / 10),
  );
}

export default function Lab() {
  const presets = useJson<LabPreset[]>("lab-presets.json");
  const api = useApiStatus();
  const ids = useMemo(() => presets.data?.map((p) => p.id) ?? [], [presets.data]);
  const [presetId, setPresetId] = useUrlState<string>("preset", "commute", oneOf(ids.length ? ids : ["commute"]));
  const preset = presets.data?.find((p) => p.id === presetId) ?? presets.data?.[0];

  const [work, setWork] = useState<Working | null>(null);
  const [result, setResult] = useState<LabResult | null>(null);
  const [dirty, setDirty] = useState(false);
  const [solving, setSolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("dp");
  const abort = useRef<AbortController | null>(null);

  // Load a preset (precomputed result, works without the API).
  useEffect(() => {
    if (!preset) return;
    setWork({
      values: preset.instance.values,
      k: preset.instance.k,
      lam: preset.instance.lam,
      apps: preset.apps,
      hours: preset.hours,
    });
    setResult(preset);
    setDirty(false);
    setError(null);
  }, [preset]);

  // Re-solve live whenever the instance is edited.
  useEffect(() => {
    if (!work || !dirty || api !== "live") return;
    const timer = setTimeout(() => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setSolving(true);
      solveLab(work.values, work.k, work.lam, ctrl.signal)
        .then((r) => {
          setResult(r);
          setError(null);
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError") setError(e.message);
        })
        .finally(() => {
          if (abort.current === ctrl) setSolving(false);
        });
    }, 180);
    return () => clearTimeout(timer);
  }, [work, dirty, api]);

  const editable = api === "live";
  const edit = (patch: Partial<Working>) => {
    if (!work || !editable) return;
    setWork({ ...work, ...patch });
    setDirty(true);
  };

  const T = result?.instance.values.length ?? 0;
  const dpPlayer = usePlayer(T, 650);
  const bnbMax = result?.bnb.trace.nodes.length ?? 0;
  const bnbPlayer = usePlayer(bnbMax, 60);

  if (presets.error) return <Loading error={presets.error} />;
  if (!presets.data || !work || !result) return <Loading />;

  const n = work.apps.length;
  const L = choose(n, work.k);
  const kOptions = [1, 2, 3, 4].filter((k) => k < n && choose(n, k) <= MAX_LAYOUTS);
  const optimum = result.dp.utility;
  // Hours aligned with the solved result (the editor may be one edit ahead).
  const hours = d3.range(T).map((t) => work.hours[t] ?? String(t));
  const optimalSets = result.dp.plan.map((j) => result.layouts[j]);
  const exactAgree =
    Math.abs(result.bnb.utility - optimum) < 1e-6 && Math.abs(result.cpsat.utility - optimum) < 1e-3;
  const appsShown = result.instance.values[0]?.length === n ? work.apps : work.apps.slice(0, result.instance.values[0]?.length);

  const solverCard = (id: SolverId) => {
    const s = result[id];
    const gap = optimum - s.utility;
    return (
      <div key={id} className="card solver-card" style={{ ["--solver-color" as string]: SOLVERS[id].color }}>
        <div className="row-wrap" style={{ justifyContent: "space-between", gap: 4 }}>
          <span style={{ fontWeight: 600, whiteSpace: "nowrap" }} title={SOLVERS[id].label}>
            {SOLVERS[id].short}
          </span>
          {s.optimal ? (
            <span className="badge badge-good">
              <IconCheck width={12} height={12} /> optimal
            </span>
          ) : (
            <span className="badge">{gap > 1e-9 ? "suboptimal" : "not proved"}</span>
          )}
        </div>
        <div className="stat-value">{dec2(s.utility)}</div>
        <div className="kv">
          <dt>Gap</dt>
          <dd title={gap > 1e-9 ? `${dec2(gap)} below the optimum` : undefined}>
            {gap > 1e-9 ? `−${((100 * gap) / Math.abs(optimum)).toFixed(1)}%` : "0"}
          </dd>
          <dt>Replacements</dt>
          <dd>{s.switches}</dd>
          <dt>Time</dt>
          <dd>{ms(s.ms)}</dd>
          {id === "bnb" && (
            <>
              <dt>Nodes</dt>
              <dd>{int(result.bnb.nodes_expanded)}</dd>
            </>
          )}
          {id === "cpsat" && (
            <>
              <dt>Branches</dt>
              <dd>{int(result.cpsat.branches)}</dd>
            </>
          )}
          {id === "dp" && (
            <>
              <dt>States</dt>
              <dd>{int(result.instance.n_layouts * T)}</dd>
            </>
          )}
          {id === "greedy" && (
            <>
              <dt>Look-ahead</dt>
              <dd>none</dd>
            </>
          )}
        </div>
      </div>
    );
  };

  const inc = result.bnb.trace.incumbents;
  const bnbSeries = [
    {
      id: "incumbent",
      label: "Incumbent (best plan found)",
      color: "var(--c-bnb)",
      shape: "triangle" as const,
      points: [...inc.map((i) => ({ x: i.nodes, y: i.utility })), { x: Math.max(1, result.bnb.nodes_expanded), y: inc[inc.length - 1]?.utility ?? optimum }],
      markers: "all" as const,
    },
  ];
  const cpPoints = result.cpsat.trace.points;
  const cpEnd = Math.max(result.cpsat.ms / 1000, cpPoints[cpPoints.length - 1]?.seconds ?? 0.001);
  const cpSeries = cpPoints.length
    ? [
        {
          id: "bound",
          label: "Proven upper bound",
          color: "var(--ink-3)",
          shape: "circle" as const,
          points: [...cpPoints.map((p) => ({ x: 1000 * p.seconds, y: p.bound })), { x: 1000 * cpEnd, y: result.cpsat.trace.final_bound ?? optimum }],
        },
        {
          id: "objective",
          label: "Incumbent objective",
          color: "var(--c-cpsat)",
          shape: "diamond" as const,
          points: [...cpPoints.map((p) => ({ x: 1000 * p.seconds, y: p.objective })), { x: 1000 * cpEnd, y: result.cpsat.utility }],
        },
      ]
    : [];

  return (
    <div className="page">
      <PageHead
        eyebrow="Algorithm lab"
        title="Step inside four planners"
        sub="Pick a scenario or edit the predictions yourself. Every solver runs on the same instance; the views below show how DP fills its table, how branch & bound prunes its tree and how CP-SAT closes its optimality gap."
        right={
          <span className={`badge ${editable ? "badge-good" : ""}`}>
            <IconBolt width={12} height={12} />
            {editable ? "Live solver API" : api === "checking" ? "Connecting…" : "Snapshot mode"}
          </span>
        }
      />

      <div className="lab-layout">
        <div className="stack" style={{ gap: 16 }}>
          <section className="card card-pad stack">
            <h3 className="card-title">Scenarios</h3>
            <div className="preset-list">
              {presets.data.map((p) => (
                <button key={p.id} className="preset" aria-pressed={p.id === preset?.id && !dirty} onClick={() => setPresetId(p.id)}>
                  <div className="preset-title">{p.title}</div>
                  <div className="preset-story">{p.story}</div>
                </button>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h3 className="card-title">Instance</h3>
                <p className="card-sub">
                  Predicted value V<sub>t</sub>(a); outlined cells form the optimal plan.{" "}
                  {editable ? "Drag a cell up or down to edit." : "Start the API to edit live."}
                </p>
              </div>
              <button
                className="btn"
                disabled={!editable}
                onClick={() => edit({ values: randomValues(work.values.length, n) })}
                title="Random Zipf-popularity instance with a daily cycle"
              >
                <IconShuffle /> Random
              </button>
            </div>
            <div className="card-body stack" style={{ gap: 14 }}>
              <HeatEditor
                values={work.values}
                apps={work.apps}
                hours={work.hours}
                editable={editable}
                onChange={(values) => edit({ values })}
                highlight={optimalSets.length === work.values.length ? optimalSets : undefined}
              />
              <div className="row-wrap" style={{ gap: 12 }}>
                <Segmented label="Slots k" options={kOptions} value={work.k} onChange={(k) => edit({ k })} />
                <div className="control">
                  <span className="control-label">Periods T</span>
                  <div className="segmented">
                    <button
                      disabled={!editable || work.values.length <= 2}
                      onClick={() => edit({ values: work.values.slice(0, -1), hours: work.hours.slice(0, -1) })}
                      aria-label="Remove a period"
                    >
                      −
                    </button>
                    <button aria-pressed="true" tabIndex={-1}>
                      {work.values.length}
                    </button>
                    <button
                      disabled={!editable || work.values.length >= 8}
                      onClick={() => {
                        const last = work.values[work.values.length - 1];
                        const h = (Number(work.hours[work.hours.length - 1]) + 1) % 24;
                        edit({
                          values: [...work.values, last.map((v) => Math.round(Math.max(0, v * (0.6 + Math.random() * 0.8)) * 10) / 10)],
                          hours: [...work.hours, String(h).padStart(2, "0")],
                        });
                      }}
                      aria-label="Add a period"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
              <RangeSlider
                label="Penalty λ"
                min={0}
                max={3}
                step={0.1}
                value={work.lam}
                onChange={(lam) => edit({ lam })}
                width={200}
                format={(v) => v.toFixed(1)}
              />
              <dl className="kv">
                <dt>Layouts per period L = C(n, k)</dt>
                <dd>{int(L)}</dd>
                <dt>Possible plans L^T</dt>
                <dd>{big(L ** work.values.length)}</dd>
                <dt>DP transitions T·L²</dt>
                <dd>{int(work.values.length * L * L)}</dd>
              </dl>
              {error && <div className="callout" style={{ color: "var(--critical)" }}>{error}</div>}
            </div>
          </section>
        </div>

        <div className={`stack fade-refetch${solving ? " loading" : ""}`} style={{ gap: 16 }}>
          <div className="solver-cards">{(["greedy", "dp", "bnb", "cpsat"] as SolverId[]).map(solverCard)}</div>

          <section className="card">
            <div className="card-head">
              <div>
                <h3 className="card-title">The plans</h3>
                <p className="card-sub">
                  Which apps each planner puts on the bar, period by period. Ticks mark replaced shortcuts.
                </p>
              </div>
              <span className={`badge ${exactAgree ? "badge-good" : ""}`}>
                {exactAgree ? "DP = B&B = CP-SAT" : "Exact solvers differ (time limit)"}
              </span>
            </div>
            <div className="card-body grid grid-2">
              <PlanRibbon plan={result.greedy.plan} layouts={result.layouts} apps={appsShown} color={SOLVERS.greedy.color} label={`Greedy · ${result.greedy.switches} replacements`} />
              <PlanRibbon plan={result.dp.plan} layouts={result.layouts} apps={appsShown} color={SOLVERS.dp.color} label={`Optimal · ${result.dp.switches} replacements`} />
            </div>
          </section>

          <section className="card">
            <div className="tabs" role="tablist">
              {(["dp", "bnb", "cpsat"] as Tab[]).map((t) => (
                <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                  <span className="dot" style={{ background: SOLVERS[t].color }} />
                  {SOLVERS[t].label}
                </button>
              ))}
            </div>
            <div className="card-body stack" style={{ gap: 14, paddingTop: 16 }}>
              {tab === "dp" && (
                <>
                  <Player player={dpPlayer} max={T} label={(s) => (s === T ? "All columns computed" : `Columns computed: ${s} of ${T}`)} />
                  <Legend
                    items={[
                      { id: "opt", label: dpPlayer.step === T ? "Optimal plan (from back-pointers)" : "Best partial plan", color: SOLVERS.dp.color, kind: "line", shape: "circle" },
                      { id: "greedy", label: "Greedy's plan", color: SOLVERS.greedy.color, kind: "line", shape: "circle" },
                      { id: "edge", label: "Back-pointer", color: "var(--axis)", kind: "line", shape: "circle" },
                    ]}
                  />
                  <Trellis
                    trace={result.dp.trace}
                    layouts={result.layouts}
                    apps={appsShown}
                    hours={hours}
                    plan={result.dp.plan}
                    greedyPlan={result.greedy.plan}
                    lam={result.instance.lam}
                    k={result.instance.k}
                    step={dpPlayer.step}
                  />
                </>
              )}
              {tab === "bnb" && (
                <>
                  <Player
                    player={bnbPlayer}
                    max={bnbMax}
                    label={(s) => `Nodes expanded: ${int(s)} of ${int(result.bnb.nodes_expanded)}`}
                  />
                  {result.bnb.trace.nodes_truncated && (
                    <div className="callout">The tree view shows the first {int(bnbMax)} nodes; counts below cover the full search.</div>
                  )}
                  <SearchTree
                    trace={result.bnb.trace}
                    layouts={result.layouts}
                    apps={appsShown}
                    hours={hours}
                    horizon={T}
                    step={bnbPlayer.step}
                  />
                  <div className="grid grid-2">
                    <div>
                      <h4 className="card-title" style={{ marginBottom: 4 }}>Incumbent versus bound</h4>
                      <p className="card-sub" style={{ marginBottom: 8 }}>
                        Starts from the Greedy plan; every improvement tightens which branches can be cut.
                      </p>
                      <LineChart
                        series={bnbSeries}
                        step
                        height={220}
                        xTitle="Nodes expanded"
                        yFormat={(v) => d3.format(".2f")(v)}
                        valueFormat={dec2}
                        xFormat={(v) => d3.format("~s")(v)}
                        refLines={[
                          { y: result.bnb.trace.root_bound, label: `Root bound ${dec2(result.bnb.trace.root_bound)}` },
                          { x: Math.max(0, bnbPlayer.step), label: "" },
                        ]}
                        yDomain={[
                          Math.min(...inc.map((i) => i.utility)) - 0.3,
                          result.bnb.trace.root_bound + 0.3,
                        ]}
                        directLabels={false}
                      />
                    </div>
                    <dl className="kv" style={{ alignContent: "start" }}>
                      <dt>Nodes expanded</dt>
                      <dd>{int(result.bnb.nodes_expanded)}</dd>
                      <dt>Children pruned</dt>
                      <dd>{int(result.bnb.nodes_pruned)}</dd>
                      <dt>Full tree size L + L² + … + L^T</dt>
                      <dd>{big(d3.sum(d3.range(1, T + 1), (t) => result.instance.n_layouts ** t))}</dd>
                      <dt>Share of the tree explored</dt>
                      <dd>
                        {(
                          (100 * result.bnb.nodes_expanded) /
                          d3.sum(d3.range(1, T + 1), (t) => result.instance.n_layouts ** t)
                        ).toPrecision(2)}
                        %
                      </dd>
                      <dt>Incumbent improvements</dt>
                      <dd>{inc.length - 1}</dd>
                      <dt>Greedy warm start</dt>
                      <dd>{dec2(inc[0]?.utility ?? 0)} ({signed((inc[0]?.utility ?? 0) - optimum)} vs optimum)</dd>
                    </dl>
                  </div>
                </>
              )}
              {tab === "cpsat" && (
                <div className="grid grid-2">
                  <div className="stack" style={{ gap: 12 }}>
                    <h4 className="card-title">The integer program</h4>
                    <div className="equation">
                      <TeX block>{String.raw`\begin{aligned}\max\ & \textstyle\sum_{t,a} V_t(a)\,x_{t,a} - \lambda \sum_{t,a} s_{t,a}\\ \text{s.t.}\ & \textstyle\sum_a x_{t,a} = k \quad \forall t\\ & s_{t,a} \ge x_{t,a} - x_{t-1,a} \quad \forall t,a\\ & x, s \in \{0,1\}\end{aligned}`}</TeX>
                    </div>
                    <p className="muted" style={{ fontSize: 12.5 }}>
                      x marks a shown app, s an added one. Because every layout has exactly k apps,
                      additions equal removals, so Σs counts replaced shortcuts. The model is linear
                      in n, unlike the C(n, k) layout states of DP and B&B.
                    </p>
                    <dl className="kv">
                      <dt>Boolean variables</dt>
                      <dd>{int(result.cpsat.trace.n_variables)}</dd>
                      <dt>Constraints</dt>
                      <dd>{int(result.cpsat.trace.n_constraints)}</dd>
                      <dt>Search branches</dt>
                      <dd>{int(result.cpsat.branches)}</dd>
                      <dt>Conflicts learned</dt>
                      <dd>{int(result.cpsat.conflicts)}</dd>
                      <dt>Wall time (incl. model build)</dt>
                      <dd>{ms(result.cpsat.ms)}</dd>
                    </dl>
                  </div>
                  <div>
                    <h4 className="card-title" style={{ marginBottom: 4 }}>Closing the gap</h4>
                    <p className="card-sub" style={{ marginBottom: 8 }}>
                      Each improving solution CP-SAT reports, with the bound it has proved. Optimality is
                      proved when the two meet.
                    </p>
                    {cpSeries.length ? (
                      <>
                        <Legend items={cpSeries.map((s) => ({ id: s.id, label: s.label, color: s.color, shape: s.shape }))} />
                        <LineChart
                          series={cpSeries}
                          step
                          height={240}
                          xTitle="Solver time (ms)"
                          xFormat={(v) => d3.format("~g")(v)}
                          yFormat={(v) => d3.format(".2f")(v)}
                          valueFormat={dec2}
                          tooltipTitle={(v) => duration(v / 1000)}
                          refLines={[{ y: optimum, label: `Optimum ${dec2(optimum)}` }]}
                          directLabels={false}
                        />
                      </>
                    ) : (
                      <div className="empty">CP-SAT proved optimality during presolve, before any callback.</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
