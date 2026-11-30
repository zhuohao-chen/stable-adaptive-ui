import * as d3 from "d3";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { Columns, HBars } from "@/charts/Bars";
import { ChartCard } from "@/charts/core";
import { Loading, Stat } from "@/components/Controls";
import { IconArrowRight } from "@/components/Icons";
import { TeX } from "@/components/Math";
import { Phone } from "@/components/Phone";
import { useJson } from "@/lib/data";
import { featuredDay, featuredUser } from "@/lib/featured";
import { compact, dateLabel, dec1, duration, hour as fmtHour, int, pct, signedPct, signedPts } from "@/lib/format";
import { slotSequence } from "@/lib/layout";
import { POLICIES, SOLVERS } from "@/lib/meta";
import type { Manifest, Overview as OverviewData, Race, Scalability, Tradeoff, UserData, UserIndexEntry } from "@/lib/types";

const HERO_K = 3;
const HERO_LAM = 1;

/** Two small phones replaying the featured day on a loop (Greedy vs H = 6). */
function HeroReplay({ data }: { data: UserData }) {
  const masks = useMemo(
    () => ({
      greedy: data.runs[`${HERO_K}|${HERO_LAM}|greedy`],
      h3: data.runs[`${HERO_K}|${HERO_LAM}|h3`],
      h6: data.runs[`${HERO_K}|${HERO_LAM}|h6`],
    }),
    [data],
  );
  const day = useMemo(() => featuredDay(data, masks), [data, masks]);
  const slots = useMemo(
    () => ({ greedy: slotSequence(masks.greedy, HERO_K), h6: slotSequence(masks.h6, HERO_K) }),
    [masks],
  );
  const [hour, setHour] = useState(8);
  useEffect(() => {
    const id = setInterval(() => setHour((h) => (h >= 22 ? 8 : h + 1)), 1300);
    return () => clearInterval(id);
  }, []);
  const p = day * 24 + hour;
  return (
    <div className="hero-side">
      {(["greedy", "h6"] as const).map((pol) => (
        <div key={pol} className="stack" style={{ alignItems: "center", gap: 10 }}>
          <Phone
            compact
            apps={data.apps}
            slots={slots[pol][p]}
            changed={slots[pol][p].map((a, i) => p > 0 && slots[pol][p - 1][i] !== a)}
            launches={data.test_counts[day][hour]}
            other={data.test_other[day][hour]}
            time={fmtHour(hour)}
            date={dateLabel(data.test_dates[day])}
            stepKey={String(p)}
          />
          <div className="row" style={{ fontSize: 12.5, fontWeight: 600 }}>
            <span className="policy-key" style={{ background: POLICIES[pol].color, width: 10, height: 10 }} />
            {POLICIES[pol].label}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Overview() {
  const overview = useJson<OverviewData>("overview.json");
  const trade = useJson<Tradeoff>("tradeoff.json");
  const index = useJson<UserIndexEntry[]>("users/index.json");
  const race = useJson<Race[]>("race.json");
  const scal = useJson<Scalability>("scalability.json");
  const manifest = useJson<Manifest>("manifest.json");
  const featured = useMemo(() => featuredUser(trade.data, index.data ?? []), [trade.data, index.data]);
  const user = useJson<UserData>(featured === undefined ? null : `users/${featured}.json`);

  const headline = useMemo(() => {
    if (!trade.data) return undefined;
    const rows = trade.data.rows.filter((r) => r.k === 2 && r.lam === 1);
    const mean = (p: string, f: (r: (typeof rows)[number]) => number) =>
      d3.mean(rows.filter((r) => r.policy === p), f) ?? 0;
    const gs = mean("greedy", (r) => r.switches_per_day);
    const hs = mean("h6", (r) => r.switches_per_day);
    return {
      dSwitch: (hs - gs) / gs,
      dCov: mean("h6", (r) => r.coverage) - mean("greedy", (r) => r.coverage),
    };
  }, [trade.data]);

  const regimeWins = useMemo(() => {
    const regime = scal.data?.regime;
    if (!regime) return undefined;
    const cells = d3.group(regime, (r) => `${r.n_apps}|${r.horizon}|${r.seed}`);
    const wins: Record<string, number> = { dp: 0, bnb: 0, cpsat: 0, none: 0 };
    for (const rows of cells.values()) {
      const ok = rows.filter((r) => r.optimal && r.time_median_s !== null);
      const best = d3.least(ok, (r) => r.time_median_s as number);
      wins[best ? best.solver : "none"]++;
    }
    return { wins, total: cells.size };
  }, [scal.data]);

  if (overview.error) return <Loading error={overview.error} />;
  if (!overview.data) return <Loading />;
  const o = overview.data;

  const decisions =
    index.data && manifest.data
      ? d3.sum(index.data, (u) => u.test_days * 24) *
        manifest.data.params.ks.length *
        manifest.data.params.lams.length *
        (manifest.data.params.horizons.length + 1)
      : undefined;
  const dayAhead = race.data?.find((r) => r.T === 24);
  const consistent = manifest.data?.consistency_with_report;
  const maxDiff = consistent?.max_abs_diff ? Math.max(...Object.values(consistent.max_abs_diff)) : undefined;

  return (
    <div className="page">
      <section className="card hero">
        <div>
          <div className="eyebrow">COSC 520 · Algorithm benchmarking</div>
          <h1 className="hero-title">Adaptive interfaces that predict well and still stay put.</h1>
          <p className="hero-lede">
            A phone shows k shortcut slots. Each hour it should surface the apps you are about to
            open, but every replaced shortcut breaks muscle memory. We plan the whole sequence of
            layouts and compare four algorithms on 30 real users from LSApp.
          </p>
          <div className="hero-formula">
            <TeX block>{String.raw`\max_{S_1,\dots,S_T}\ \sum_{t=1}^{T}\Big(\underbrace{\textstyle\sum_{a\in S_t} V_t(a)}_{\text{predicted use}} \;-\; \lambda\,\underbrace{\big(k-|S_t\cap S_{t-1}|\big)}_{\text{replaced shortcuts}}\Big)`}</TeX>
          </div>
          <div className="row-wrap" style={{ marginTop: 22, gap: 10 }}>
            <Link className="btn btn-primary" to="/replay">
              Watch a real day <IconArrowRight />
            </Link>
            <Link className="btn" to="/lab">
              Step through the algorithms
            </Link>
          </div>
        </div>
        {user.data ? <HeroReplay data={user.data} /> : <div />}
      </section>

      <div className="grid grid-4">
        <Stat
          label="Shortcut replacements with look-ahead"
          value={headline ? signedPct(headline.dSwitch) : "–"}
          delta={headline ? <>coverage {signedPts(headline.dCov)}, mean of 30 users at k = 2, λ = 1</> : undefined}
          accent="var(--c-h6)"
        />
        <Stat
          label="App launches analysed"
          value={compact(o.launches)}
          delta={`${o.users} users, ${o.apps} apps, ${o.first.slice(0, 7)} to ${o.last.slice(0, 7)}`}
        />
        <Stat
          label="Planning decisions simulated"
          value={decisions ? compact(decisions) : "–"}
          delta="hourly decisions across users, k, λ and policies"
        />
        <Stat
          label="Agreement with the report"
          value={maxDiff === 0 ? "Exact" : maxDiff !== undefined ? `±${maxDiff.toExponential(1)}` : "–"}
          delta={
            consistent?.checked
              ? `${consistent.rows_compared} result rows re-derived; largest difference ${maxDiff}`
              : "consistency check not run"
          }
        />
      </div>

      <div className="grid grid-3">
        <Link to="/tradeoffs" className="card finding">
          <span className="finding-num">FINDING 1</span>
          <span className="finding-title">Looking ahead calms the bar without losing hits.</span>
          <span className="secondary">
            Planning six hours ahead replaces{" "}
            {headline ? pct(Math.abs(headline.dSwitch), 0) : "–"} fewer shortcuts per day than the
            myopic policy, and catches slightly more launches. The gain grows with λ until Greedy
            freezes its bar entirely.
          </span>
          <span className="finding-link">
            Explore the trade-off <IconArrowRight />
          </span>
        </Link>
        <Link to="/complexity" className="card finding">
          <span className="finding-num">FINDING 2</span>
          <span className="finding-title">Exactness is cheap until the horizon gets long.</span>
          <span className="secondary">
            {dayAhead ? (
              <>
                On a 24-hour plan with {dayAhead.L} layouts, DP is optimal in{" "}
                {duration(dayAhead.dp_ms / 1000)}. Branch & bound and CP-SAT both run out their{" "}
                {dayAhead.budget}-second budget without proving optimality.
              </>
            ) : (
              "DP stays polynomial in T; branch & bound is exponential in T."
            )}
          </span>
          <span className="finding-link">
            See the scaling <IconArrowRight />
          </span>
        </Link>
        <Link to="/complexity" className="card finding">
          <span className="finding-num">FINDING 3</span>
          <span className="finding-title">No single exact solver wins everywhere.</span>
          <span className="secondary">
            {regimeWins ? (
              <>
                Across {regimeWins.total} benchmark instances, {SOLVERS.dp.short} was fastest in{" "}
                {regimeWins.wins.dp}, {SOLVERS.bnb.short} in {regimeWins.wins.bnb} and{" "}
                {SOLVERS.cpsat.short} in {regimeWins.wins.cpsat}. B&B wins short horizons; DP wins
                long ones until C(n, k)² memory bites.
              </>
            ) : (
              "Which solver is fastest depends on n and T."
            )}
          </span>
          <span className="finding-link">
            Open the regime map <IconArrowRight />
          </span>
        </Link>
      </div>

      <div className="grid grid-3">
        <ChartCard
          title="When people open apps"
          subtitle="All LSApp launches by hour of day (after merging re-opens within 60 s)"
        >
          <Columns
            values={o.launches_by_hour}
            labels={(i) => fmtHour(i)}
            every={3}
            valueLabel="launches"
            height={210}
          />
        </ChartCard>
        <ChartCard
          title="How much each user logs"
          subtitle={`Launches per user. ${o.eligible_users} users with 14+ days and 8+ apps are simulated.`}
        >
          <Columns
            values={o.launches_per_user_hist.counts}
            labels={(i) => {
              const e = o.launches_per_user_hist.edges;
              return d3.format("~s")(e[i]);
            }}
            valueLabel="users"
            yFormat={(v) => int(v)}
            height={210}
            xTitle="launches per user (bin lower edge)"
          />
        </ChartCard>
        <ChartCard title="Most launched apps" subtitle="Top 8 apps across all users">
          <HBars
            items={Object.entries(o.top_apps)
              .slice(0, 8)
              .map(([label, value]) => ({ label, value }))}
            format={(v) => compact(v)}
          />
        </ChartCard>
      </div>
      <p className="muted" style={{ fontSize: 12 }}>
        Dataset: LSApp, Aliannejadi et al., ACM TOIS 2021. Median user spans{" "}
        {dec1(o.per_user.span_days["50%"])} days and {int(o.per_user.apps["50%"])} distinct apps.
      </p>
    </div>
  );
}
