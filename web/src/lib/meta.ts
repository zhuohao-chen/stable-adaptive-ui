import type { Policy, SolverId } from "./types";

export type MarkerShape = "circle" | "square" | "triangle" | "diamond";

export interface SeriesMeta {
  label: string;
  short: string;
  color: string;
  marker: MarkerShape;
  description: string;
}

/** Solver identity: colour follows the solver everywhere, never its rank. */
export const SOLVERS: Record<SolverId, SeriesMeta> = {
  dp: {
    label: "Dynamic programming",
    short: "DP",
    color: "var(--c-dp)",
    marker: "square",
    description: "Bellman recursion over all C(n,k) layouts. Exact, O(T·L²).",
  },
  greedy: {
    label: "Greedy (myopic)",
    short: "Greedy",
    color: "var(--c-greedy)",
    marker: "circle",
    description: "Best layout for the current hour only. O(T·n log n), not optimal.",
  },
  bnb: {
    label: "Branch & bound",
    short: "B&B",
    color: "var(--c-bnb)",
    marker: "triangle",
    description: "Depth-first search with an admissible bound. Exact, O(L^T) worst case.",
  },
  cpsat: {
    label: "CP-SAT (OR-Tools)",
    short: "CP-SAT",
    color: "var(--c-cpsat)",
    marker: "diamond",
    description: "0/1 integer program solved by a lazy-clause-generation SAT solver.",
  },
};

/** Solver order matches the validated categorical slot order (adjacent pairs). */
export const SOLVER_ORDER: SolverId[] = ["dp", "greedy", "bnb", "cpsat"];

export const POLICIES: Record<Policy, SeriesMeta> = {
  greedy: {
    label: "Greedy (myopic)",
    short: "Greedy",
    color: "var(--c-greedy)",
    marker: "circle",
    description: "Optimises only the current hour.",
  },
  h3: {
    label: "Lookahead H = 3",
    short: "H = 3",
    color: "var(--c-h3)",
    marker: "triangle",
    description: "Exact plan over the next 3 hours; executes the first.",
  },
  h6: {
    label: "Lookahead H = 6",
    short: "H = 6",
    color: "var(--c-h6)",
    marker: "square",
    description: "Exact plan over the next 6 hours; executes the first.",
  },
};

export const POLICY_ORDER: Policy[] = ["greedy", "h3", "h6"];

/** Hand-picked icon gradients for the phone illustration (not data colours). */
const ICON_GRADIENTS: [string, string][] = [
  ["#5b8def", "#3a5bd9"],
  ["#f2994a", "#e5603b"],
  ["#34c38f", "#139a6b"],
  ["#a77bf3", "#6d4bd8"],
  ["#f2c94c", "#e2a500"],
  ["#eb5757", "#c53030"],
  ["#56ccf2", "#2d9cdb"],
  ["#f78fb3", "#d6517d"],
  ["#6fcf97", "#27ae60"],
  ["#9aa5b1", "#5f6b7a"],
];

export function iconGradient(name: string): [string, string] {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return ICON_GRADIENTS[h % ICON_GRADIENTS.length];
}

export function monogram(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2);
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function shortName(name: string, max = 12): string {
  const trimmed = name.replace(/^Google /, "").replace(/ \(.*\)$/, "");
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}
