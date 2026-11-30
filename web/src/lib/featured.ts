import { switchCost } from "./layout";
import type { Policy, Tradeoff, UserData, UserIndexEntry } from "./types";

/** The user whose bar gets calmest with look-ahead without losing coverage. */
export function featuredUser(trade: Tradeoff | undefined, index: UserIndexEntry[]): number | undefined {
  if (!trade || !index.length) return index[0]?.user_id;
  const at = (u: number, p: Policy) =>
    trade.rows.find((r) => r.user_id === u && r.k === 3 && r.lam === 1 && r.policy === p);
  let best: { u: number; score: number } | undefined;
  for (const { user_id: u, test_days } of index) {
    const g = at(u, "greedy");
    const h = at(u, "h6");
    if (!g || !h || test_days < 4 || h.coverage < g.coverage) continue;
    const score = (g.switches_per_day - h.switches_per_day) / Math.max(g.switches_per_day, 1);
    if (!best || score > best.score) best = { u, score };
  }
  return best?.u ?? index[0].user_id;
}

/** The test day on which look-ahead saves the most replacements. */
export function featuredDay(data: UserData, masks: Record<Policy, number[]>): number {
  let best = 0;
  let bestScore = -Infinity;
  for (let d = 0; d < data.test_dates.length; d++) {
    const sw = (p: Policy) => {
      let s = 0;
      for (let h = 0; h < 24; h++) {
        const i = d * 24 + h;
        s += switchCost(i === 0 ? null : masks[p][i - 1], masks[p][i]);
      }
      return s;
    };
    const launches = data.test_counts[d].flat().reduce((a, b) => a + b, 0);
    const score = sw("greedy") - sw("h6") + launches / 1000;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}
