import * as d3 from "d3";
import { useMemo } from "react";

import { LineChart } from "@/charts/LineChart";
import { Scatter } from "@/charts/Scatter";
import { ChartCard, Legend, TooltipRow } from "@/charts/core";
import { Loading, PageHead, Segmented, Stat, StepSlider } from "@/components/Controls";
import { useJson } from "@/lib/data";
import { dec1, dec2, pct, signed, signedPct, signedPts } from "@/lib/format";
import { POLICIES, POLICY_ORDER } from "@/lib/meta";
import type { Policy, Tradeoff, TradeoffRow, UserIndexEntry } from "@/lib/types";
import { asNumber, useUrlState } from "@/lib/url";

interface Agg {
  coverage: number;
  switches: number;
  planned: number;
  realized: number;
}

/** Mean over users of the per-user metrics (as in the report's table). */
function aggregate(rows: TradeoffRow[], days: Map<number, number>): Agg {
  const perDay = (r: TradeoffRow, v: number) => v / Math.max(1, days.get(r.user_id) ?? 1);
  return {
    coverage: d3.mean(rows, (r) => r.coverage) ?? 0,
    switches: d3.mean(rows, (r) => r.switches_per_day) ?? 0,
    planned: d3.mean(rows, (r) => perDay(r, r.planning_utility)) ?? 0,
    realized: d3.mean(rows, (r) => perDay(r, r.realized_utility)) ?? 0,
  };
}

export default function Tradeoffs() {
  const trade = useJson<Tradeoff>("tradeoff.json");
  const index = useJson<UserIndexEntry[]>("users/index.json");
  const [k, setK] = useUrlState<number>("k", 2, asNumber);
  const [lam, setLam] = useUrlState<number>("lam", 1, asNumber);

  const model = useMemo(() => {
    if (!trade.data || !index.data) return undefined;
    const days = new Map(index.data.map((u) => [u.user_id, u.test_days]));
    const rows = trade.data.rows.filter((r) => r.k === k);
    const byKey = d3.group(rows, (r) => r.policy, (r) => r.lam);
    const agg = (p: Policy, l: number) => aggregate(byKey.get(p)?.get(l) ?? [], days);
    const curves = Object.fromEntries(
      POLICY_ORDER.map((p) => [p, trade.data!.lams.map((l) => ({ lam: l, ...agg(p, l) }))]),
    ) as Record<Policy, (Agg & { lam: number })[]>;

    const users = index.data.map((u) => {
      const get = (p: Policy) => rows.find((r) => r.user_id === u.user_id && r.lam === lam && r.policy === p);
      const g = get("greedy");
      const h = get("h6");
      return g && h
        ? {
            user: u,
            dSwitch: g.switches_per_day > 0 ? (h.switches_per_day - g.switches_per_day) / g.switches_per_day : 0,
            dCov: h.coverage - g.coverage,
            g,
            h,
          }
        : undefined;
    }).filter((x): x is NonNullable<typeof x> => !!x);
    return { curves, users, agg };
  }, [trade.data, index.data, k, lam]);

  if (trade.error || index.error) return <Loading error={trade.error ?? index.error} />;
  if (!trade.data || !model) return <Loading />;

  const { curves, users, agg } = model;
  const g = agg("greedy", lam);
  const h = agg("h6", lam);
  const betterBoth = users.filter((u) => u.dSwitch <= 0 && u.dCov >= 0).length;
  const lamIdx = trade.data.lams.indexOf(lam);
  const at = (p: Policy) => curves[p][lamIdx];

  const paretoPoints = POLICY_ORDER.flatMap((p) =>
    curves[p].map((c) => ({
      id: `${p}-${c.lam}`,
      x: c.switches,
      y: c.coverage,
      color: POLICIES[p].color,
      shape: POLICIES[p].marker,
      highlight: c.lam === lam,
      label: c.lam === lam && p !== "h3" ? `${POLICIES[p].short}, λ = ${lam}` : undefined,
      tooltip: (
        <>
          <div className="tooltip-title">
            {POLICIES[p].label} · λ = {c.lam}
          </div>
          <TooltipRow label="coverage" value={pct(c.coverage)} />
          <TooltipRow label="replacements / day" value={dec2(c.switches)} />
          <TooltipRow label="realised utility / day" value={dec1(c.realized)} />
        </>
      ),
    })),
  );

  const userPoints = users.map((u) => ({
    id: String(u.user.user_id),
    x: 100 * u.dSwitch,
    y: 100 * u.dCov,
    color: "var(--c-h6)",
    r: 3 + 4 * Math.sqrt(u.h.launches / d3.max(users, (v) => v.h.launches)!),
    tooltip: (
      <>
        <div className="tooltip-title">User {u.user.user_id}</div>
        <TooltipRow label="replacements / day" value={`${dec1(u.g.switches_per_day)} → ${dec1(u.h.switches_per_day)}`} />
        <TooltipRow label="coverage" value={`${pct(u.g.coverage)} → ${pct(u.h.coverage)}`} />
        <TooltipRow label="test launches" value={u.h.launches} />
        <TooltipRow label="routine strength" value={pct(u.user.routine, 0)} />
      </>
    ),
  }));

  const lams = trade.data.lams;
  // λ includes 0, so the x axis uses equally spaced grid steps labelled with λ.
  const lamAxis = {
    xTicks: lams.map((_, i) => i).filter((i) => [0, 0.1, 0.5, 1, 2, 5].includes(lams[i])),
    xFormat: (i: number) => String(lams[i] ?? ""),
    tooltipTitle: (i: number) => `λ = ${lams[i]}`,
  };
  const lamSeries = (metric: keyof Agg) =>
    POLICY_ORDER.map((p) => ({
      id: p,
      label: POLICIES[p].short,
      color: POLICIES[p].color,
      shape: POLICIES[p].marker,
      points: curves[p].map((c, i) => ({ x: i, y: c[metric] })),
    }));

  const advantage = [
    {
      id: "planned",
      label: "As planned",
      color: "var(--ink-3)",
      shape: "circle" as const,
      points: lams.map((_, i) => ({ x: i, y: curves.h6[i].planned - curves.greedy[i].planned })),
    },
    {
      id: "realized",
      label: "As realised",
      color: "var(--c-h6)",
      shape: "square" as const,
      points: lams.map((_, i) => ({ x: i, y: curves.h6[i].realized - curves.greedy[i].realized })),
    },
  ];

  const table = (
    <table className="data">
      <thead>
        <tr>
          <th>λ</th>
          <th>Policy</th>
          <th className="r">Coverage</th>
          <th className="r">Replacements / day</th>
          <th className="r">Planned utility / day</th>
          <th className="r">Realised utility / day</th>
        </tr>
      </thead>
      <tbody>
        {lams.flatMap((l, i) =>
          POLICY_ORDER.map((p) => (
            <tr key={`${l}-${p}`} style={l === lam ? { fontWeight: 600 } : undefined}>
              <td>{l}</td>
              <td>{POLICIES[p].label}</td>
              <td className="r">{pct(curves[p][i].coverage, 2)}</td>
              <td className="r">{dec2(curves[p][i].switches)}</td>
              <td className="r">{dec2(curves[p][i].planned)}</td>
              <td className="r">{dec2(curves[p][i].realized)}</td>
            </tr>
          )),
        )}
      </tbody>
    </table>
  );

  const legend = (
    <Legend
      items={POLICY_ORDER.map((p) => ({ id: p, label: POLICIES[p].label, color: POLICIES[p].color, shape: POLICIES[p].marker }))}
    />
  );

  return (
    <div className="page">
      <PageHead
        eyebrow="Stability trade-off"
        title="How much churn does one unit of λ buy?"
        sub="The switching penalty λ prices every replaced shortcut. Turn the dial and watch each policy move along its coverage-versus-stability frontier. Every point is the mean over 30 LSApp users replayed on held-out days."
      />
      <div className="toolbar">
        <Segmented label="Slots k" options={[2, 3, 4] as const} value={k as 2 | 3 | 4} onChange={setK} />
        <StepSlider label="Penalty λ" values={lams} value={lam} onChange={setLam} width={220} />
        <span className="muted" style={{ fontSize: 12 }}>
          k = 2 reproduces the report's Experiment 1 exactly.
        </span>
      </div>

      <div className="grid grid-4">
        <Stat
          label="Replacements per day, H = 6"
          accent="var(--c-h6)"
          value={dec2(h.switches)}
          delta={<>{signedPct((h.switches - g.switches) / (g.switches || 1))} vs Greedy ({dec2(g.switches)})</>}
        />
        <Stat
          label="Coverage of launches, H = 6"
          accent="var(--c-h6)"
          value={pct(h.coverage)}
          delta={<>{signedPts(h.coverage - g.coverage)} vs Greedy ({pct(g.coverage)})</>}
        />
        <Stat
          label="Realised utility per day"
          value={signed(h.realized - g.realized)}
          delta="H = 6 minus Greedy, normalised units"
        />
        <Stat
          label="Users better or equal on both"
          value={`${betterBoth} of ${users.length}`}
          delta="fewer or equal replacements and equal or higher coverage"
        />
      </div>

      <div className="grid grid-2">
        <ChartCard
          title="Coverage versus stability frontier"
          subtitle="Each line traces one policy as λ grows from 0 (right, high churn) to 5 (left, calm). Up and to the left is better. The ringed points are the current λ."
          legend={legend}
          table={table}
        >
          <Scatter
            points={paretoPoints}
            paths={POLICY_ORDER.map((p) => ({
              id: p,
              color: POLICIES[p].color,
              points: curves[p].map((c) => ({ x: c.switches, y: c.coverage })),
            }))}
            xTitle="Shortcut replacements per day"
            yTitle="Coverage of actual launches"
            yFormat={(v) => pct(v, 0)}
            xDomain={[0, Math.ceil((d3.max(paretoPoints, (pt) => pt.x) ?? 1) + 1)]}
            height={360}
          />
        </ChartCard>
        <ChartCard
          title="Every user, at this λ"
          subtitle="Change from Greedy to H = 6 for each user. Left of zero means fewer replacements; above zero means more launches caught. Dot size is test-launch volume."
          footer={`${betterBoth} of ${users.length} users sit in the top-left quadrant or on its edges.`}
        >
          <Scatter
            points={userPoints}
            xTitle="Change in replacements per day (%)"
            yTitle="Change in coverage (pts)"
            xFormat={(v) => `${v > 0 ? "+" : ""}${v}%`}
            yFormat={(v) => `${v > 0 ? "+" : ""}${v}`}
            zeroLines
            quadrants={{ tl: "Calmer and more accurate", br: "Busier and less accurate" }}
            height={360}
          />
        </ChartCard>
      </div>

      <div className="grid grid-3">
        <ChartCard title="Replacements per day" subtitle="Mean over users, by λ" legend={legend}>
          <LineChart
            series={lamSeries("switches")}
            {...lamAxis}
            valueFormat={dec2}
            yFormat={(v) => String(v)}
            xTitle="λ (grid steps)"
            directLabels={false}
            height={250}
          />
        </ChartCard>
        <ChartCard title="Coverage" subtitle="Mean over users, by λ" legend={legend}>
          <LineChart
            series={lamSeries("coverage")}
            {...lamAxis}
            valueFormat={(v) => pct(v)}
            yFormat={(v) => pct(v, 1)}
            yDomain={[
              (d3.min(POLICY_ORDER.flatMap((p) => curves[p].map((c) => c.coverage))) ?? 0) - 0.005,
              (d3.max(POLICY_ORDER.flatMap((p) => curves[p].map((c) => c.coverage))) ?? 1) + 0.005,
            ]}
            xTitle="λ (grid steps)"
            directLabels={false}
            height={250}
          />
        </ChartCard>
        <ChartCard
          title="Planned versus realised advantage"
          subtitle="Advantage of H = 6 over Greedy per test day: what the planner expected versus what the real launches paid out."
          legend={
            <Legend
              items={advantage.map((s) => ({ id: s.id, label: s.label, color: s.color, shape: s.shape }))}
            />
          }
        >
          <LineChart
            series={advantage}
            {...lamAxis}
            valueFormat={(v) => signed(v)}
            yFormat={(v) => d3.format("~g")(v)}
            refLines={[{ y: 0, label: "" }]}
            xTitle="λ (grid steps)"
            directLabels={false}
            height={250}
          />
        </ChartCard>
      </div>

      <div className="callout">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 7.5v.5" />
        </svg>
        <span>
          At λ = {lam} with k = {k}, look-ahead changes replacements from{" "}
          {dec2(at("greedy").switches)} to {dec2(at("h6").switches)} per day and coverage from{" "}
          {pct(at("greedy").coverage)} to {pct(at("h6").coverage)}. The planner expected to gain{" "}
          {signed(at("h6").planned - at("greedy").planned)} utility per test day over Greedy and
          actually gained {signed(at("h6").realized - at("greedy").realized)}, because real launches
          differ from the frequency predictions it plans on.
          {at("greedy").coverage < at("h6").coverage - 0.03 &&
            " At this penalty Greedy rarely dares to change its bar, so its coverage collapses while look-ahead still plans the changes that pay off later."}
        </span>
      </div>
    </div>
  );
}
