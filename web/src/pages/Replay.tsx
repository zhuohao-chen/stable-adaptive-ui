import { useCallback, useEffect, useMemo, useState } from "react";

import { DayRibbon, ExpectationMap } from "@/charts/DayRibbon";
import { ChartCard, Legend } from "@/charts/core";
import { Loading, PageHead, Segmented, Select, StepSlider } from "@/components/Controls";
import { IconNext, IconPause, IconPlay, IconPrev, IconRestart } from "@/components/Icons";
import { Phone } from "@/components/Phone";
import { useJson } from "@/lib/data";
import { featuredDay, featuredUser } from "@/lib/featured";
import { dateLabel, hour as fmtHour, pct } from "@/lib/format";
import { maskApps, slotSequence, switchCost } from "@/lib/layout";
import { POLICIES, POLICY_ORDER, shortName } from "@/lib/meta";
import type { Policy, Tradeoff, UserData, UserIndexEntry } from "@/lib/types";
import { asNumber, useUrlState } from "@/lib/url";

const SPEEDS = [0.5, 1, 2, 4] as const;
const BASE_MS = 900;

interface DayStats {
  hits: number;
  launches: number;
  switches: number;
}

export default function Replay() {
  const index = useJson<UserIndexEntry[]>("users/index.json");
  const trade = useJson<Tradeoff>("tradeoff.json");
  const featured = useMemo(
    () => featuredUser(trade.data, index.data ?? []),
    [trade.data, index.data],
  );

  const [userParam, setUser] = useUrlState<number | null>("user", null, asNumber);
  const userId = userParam ?? featured ?? null;
  const [k, setK] = useUrlState<number>("k", 3, asNumber);
  const [lam, setLam] = useUrlState<number>("lam", 1, asNumber);
  const [dayParam, setDay] = useUrlState<number | null>("day", null, asNumber);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [hour, setHour] = useState(7);
  const [playing, setPlaying] = useState(false);

  const user = useJson<UserData>(userId === null ? null : `users/${userId}.json`);
  const data = user.data && user.data.user_id === userId ? user.data : undefined;
  const lams = trade.data?.lams ?? [0, 0.1, 0.25, 0.5, 1, 2];

  // Per policy: masks over the whole test period and their slot assignment.
  const runs = useMemo(() => {
    if (!data) return undefined;
    const out = {} as Record<Policy, { masks: number[]; slots: number[][] }>;
    for (const p of POLICY_ORDER) {
      const masks = data.runs[`${k}|${lam}|${p}`] ?? [];
      out[p] = { masks, slots: slotSequence(masks, k) };
    }
    return out;
  }, [data, k, lam]);

  // Default day: the one where look-ahead saves the most replacements.
  const bestDay = useMemo(() => {
    if (!data || !runs) return 0;
    return featuredDay(data, {
      greedy: runs.greedy.masks,
      h3: runs.h3.masks,
      h6: runs.h6.masks,
    });
  }, [data, runs]);

  const nDays = data?.test_dates.length ?? 1;
  const day = dayParam === null || dayParam < 0 ? bestDay : Math.min(dayParam, nDays - 1);

  // Playback loop.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setHour((h) => {
        if (h >= 23) {
          setPlaying(false);
          return 23;
        }
        return h + 1;
      });
    }, BASE_MS / speed);
    return () => clearInterval(id);
  }, [playing, speed]);

  const togglePlay = useCallback(() => {
    setPlaying((p) => {
      if (!p && hour >= 23) setHour(0);
      return !p;
    });
  }, [hour]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight") setHour((h) => Math.min(23, h + 1));
      else if (e.key === "ArrowLeft") setHour((h) => Math.max(0, h - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay]);

  const stats = useMemo(() => {
    if (!data || !runs) return undefined;
    const out = {} as Record<Policy, { sofar: DayStats; day: DayStats }>;
    for (const p of POLICY_ORDER) {
      const sofar = { hits: 0, launches: 0, switches: 0 };
      const whole = { hits: 0, launches: 0, switches: 0 };
      for (let h = 0; h < 24; h++) {
        const i = day * 24 + h;
        const mask = runs[p].masks[i];
        const counts = data.test_counts[day][h];
        const hits = maskApps(mask).reduce((s, a) => s + counts[a], 0);
        const launches = counts.reduce((a, b) => a + b, 0) + data.test_other[day][h];
        const sw = switchCost(i === 0 ? null : runs[p].masks[i - 1], mask);
        for (const acc of h <= hour ? [sofar, whole] : [whole]) {
          acc.hits += hits;
          acc.launches += launches;
          acc.switches += sw;
        }
      }
      out[p] = { sofar, day: whole };
    }
    return out;
  }, [data, runs, day, hour]);

  // Hours where the policies disagree, with a one-line explanation each.
  const moments = useMemo(() => {
    if (!data || !runs) return [];
    const out: { h: number; text: string; score: number }[] = [];
    for (let h = 0; h < 24; h++) {
      const i = day * 24 + h;
      const g = runs.greedy.masks[i];
      const l = runs.h6.masks[i];
      const gPrev = i === 0 ? null : runs.greedy.masks[i - 1];
      const lPrev = i === 0 ? null : runs.h6.masks[i - 1];
      const gSw = switchCost(gPrev, g);
      const lSw = switchCost(lPrev, l);
      const counts = data.test_counts[day][h];
      const hits = (m: number) => maskApps(m).reduce((s, a) => s + counts[a], 0);
      const dh = hits(l) - hits(g);
      if (gSw === lSw && dh === 0) continue;
      const name = (a: number) => shortName(data.apps[a], 14);
      const added = (prev: number | null, cur: number) =>
        maskApps(cur & ~(prev ?? 0)).map(name);
      const removed = (prev: number | null, cur: number) =>
        prev === null ? [] : maskApps(prev & ~cur).map(name);
      let text: string;
      if (gSw > lSw) {
        const swaps = `${removed(gPrev, g).join(", ")} → ${added(gPrev, g).join(", ")}`;
        text =
          lSw === 0
            ? `Greedy swapped ${swaps}; H = 6 kept its bar.`
            : `Greedy made ${gSw} replacements (${swaps}); H = 6 made ${lSw}.`;
      } else if (lSw > gSw) {
        text = `H = 6 brought in ${added(lPrev, l).join(", ")} ahead of demand; Greedy waited.`;
      } else {
        text = `Both changed the bar but kept different apps.`;
      }
      if (dh !== 0) text += ` ${Math.abs(dh)} launch${Math.abs(dh) > 1 ? "es" : ""} ${dh > 0 ? "more" : "fewer"} caught by H = 6.`;
      out.push({ h, text, score: Math.abs(gSw - lSw) + Math.abs(dh) * 1.5 });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 6).sort((a, b) => a.h - b.h);
  }, [data, runs, day]);

  if (index.error) return <Loading error={index.error} />;
  if (!index.data) return <Loading />;

  const period = day * 24 + hour;
  const dateText = data ? dateLabel(data.test_dates[day]) : "";
  const userOptions = index.data.map((u) => ({
    value: u.user_id,
    label: `User ${u.user_id} · ${u.test_days} test days · routine ${pct(u.routine, 0)}`,
  }));
  const entry = index.data.find((u) => u.user_id === userId);

  return (
    <div className="page">
      <PageHead
        eyebrow="Live replay"
        title="Watch the shortcut bar live a real day"
        sub={
          <>
            Each phone replays the same held-out day from LSApp. Every hour the policy picks{" "}
            {k} shortcuts. Green badges are launches caught by a shortcut; grey badges had to be
            opened from the library. Press <span className="kbd">Space</span> to play,{" "}
            <span className="kbd">←</span> <span className="kbd">→</span> to step.
          </>
        }
      />

      <div className="toolbar">
        <Select label="User" options={userOptions} value={userId ?? 0} onChange={(u) => {
            setUser(u);
            setDay(-1);
          }} />
        <Segmented label="Slots k" options={[2, 3, 4] as const} value={k as 2 | 3 | 4} onChange={setK} />
        <StepSlider label="Penalty λ" values={lams} value={lam} onChange={setLam} width={130} />
        <Segmented
          label="Speed"
          options={SPEEDS}
          value={speed}
          onChange={setSpeed}
          format={(s) => `${s}×`}
        />
      </div>

      {!data || !runs || !stats ? (
        <div className="card">
          <Loading error={user.error} />
        </div>
      ) : (
        <div className={`stack fade-refetch${user.loading ? " loading" : ""}`} style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="row-wrap" style={{ gap: 14 }}>
              <div className="row">
                <button className="btn btn-icon" aria-label="Previous day" disabled={day === 0} onClick={() => setDay(day - 1)}>
                  <IconPrev />
                </button>
                <div style={{ minWidth: 150, textAlign: "center" }}>
                  <div style={{ fontWeight: 600 }}>{dateText}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Test day {day + 1} of {nDays}
                  </div>
                </div>
                <button className="btn btn-icon" aria-label="Next day" disabled={day >= nDays - 1} onClick={() => setDay(day + 1)}>
                  <IconNext />
                </button>
              </div>
              <button className="btn btn-primary" onClick={togglePlay} style={{ minWidth: 92 }}>
                {playing ? <IconPause /> : <IconPlay />}
                {playing ? "Pause" : "Play day"}
              </button>
              <button className="btn btn-icon" aria-label="Restart day" onClick={() => { setHour(0); setPlaying(false); }}>
                <IconRestart />
              </button>
              <div className="scrubber">
                <span className="clock-chip">{fmtHour(hour)}</span>
                <input
                  type="range"
                  min={0}
                  max={23}
                  value={hour}
                  aria-label="Hour of day"
                  onChange={(e) => {
                    setPlaying(false);
                    setHour(Number(e.target.value));
                  }}
                />
              </div>
            </div>
          </div>

          <div className="phones">
            {POLICY_ORDER.map((p) => {
              const slots = runs[p].slots[period] ?? [];
              const prevSlots = period > 0 ? runs[p].slots[period - 1] : undefined;
              const s = stats[p];
              return (
                <section key={p} className="card phone-card">
                  <div className="phone-card-head">
                    <div className="phone-card-title">
                      <span className="policy-key" style={{ background: POLICIES[p].color }} />
                      {POLICIES[p].label}
                    </div>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {POLICIES[p].description}
                    </span>
                  </div>
                  <Phone
                    apps={data.apps}
                    slots={slots}
                    changed={slots.map((a, i) => prevSlots !== undefined && prevSlots[i] !== a)}
                    launches={data.test_counts[day][hour]}
                    other={data.test_other[day][hour]}
                    time={fmtHour(hour)}
                    date={dateText}
                    stepKey={`${period}`}
                  />
                  <div className="phone-metrics">
                    <div>
                      <div className="phone-metric-value">{s.sofar.hits}</div>
                      <div className="phone-metric-label">hits so far</div>
                    </div>
                    <div>
                      <div className="phone-metric-value">{s.sofar.switches}</div>
                      <div className="phone-metric-label">replacements</div>
                    </div>
                    <div>
                      <div className="phone-metric-value">
                        {s.sofar.launches ? pct(s.sofar.hits / s.sofar.launches, 0) : "–"}
                      </div>
                      <div className="phone-metric-label">coverage</div>
                    </div>
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Whole day: {s.day.hits} of {s.day.launches} launches caught, {s.day.switches}{" "}
                    replacements
                  </div>
                </section>
              );
            })}
          </div>

          <ChartCard
            title="The day at a glance"
            subtitle="Filled cells are apps on the bar. White dots are launches caught by a shortcut; hollow rings were missed. Ticks above a column count replaced shortcuts. Click any hour to jump there."
            legend={
              <Legend
                items={POLICY_ORDER.map((p) => ({ id: p, label: POLICIES[p].label, color: POLICIES[p].color, kind: "rect" as const }))}
              />
            }
          >
            <DayRibbon
              apps={data.apps}
              counts={data.test_counts[day]}
              current={hour}
              onSeek={(h) => {
                setPlaying(false);
                setHour(h);
              }}
              policies={POLICY_ORDER.map((p) => ({
                id: p,
                label: `${POLICIES[p].label} · ${stats[p].day.switches} replacements, ${stats[p].day.hits} hits`,
                color: POLICIES[p].color,
                masks: runs[p].masks.slice(day * 24, day * 24 + 24),
                prev: day === 0 ? null : runs[p].masks[day * 24 - 1],
              }))}
            />
          </ChartCard>

          <div className="grid grid-2">
            <ChartCard
              title="What the predictor expected"
              subtitle={`Frequency model V[hour, app] used on this day (darker = higher), learned from ${data.train_days} training days and refreshed after each test day. Rings are what actually happened.`}
            >
              <ExpectationMap
                row={30}
                apps={data.apps}
                predictions={data.predictions[day]}
                counts={data.test_counts[day]}
                current={hour}
                onSeek={(h) => {
                  setPlaying(false);
                  setHour(h);
                }}
              />
            </ChartCard>
            <ChartCard
              title="Where the policies disagree"
              subtitle="Hours of this day where look-ahead (H = 6) and Greedy made different decisions. Click to jump."
            >
              {moments.length === 0 ? (
                <div className="empty">Both policies made identical decisions on this day.</div>
              ) : (
                <div className="stack">
                  {moments.map((mo) => (
                    <button
                      key={mo.h}
                      className={`moment${mo.h === hour ? " active" : ""}`}
                      onClick={() => {
                        setPlaying(false);
                        setHour(mo.h);
                      }}
                    >
                      <span className="moment-time">{fmtHour(mo.h)}</span>
                      <span className="moment-text">{mo.text}</span>
                    </button>
                  ))}
                </div>
              )}
              {entry && (
                <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
                  User {entry.user_id}: {entry.train_days} training days, {entry.test_days} test
                  days, {entry.test_launches} test launches. Routine strength{" "}
                  {pct(entry.routine, 0)} (share of launches that match each hour's most frequent
                  app in training).
                </p>
              )}
            </ChartCard>
          </div>
        </div>
      )}
    </div>
  );
}
