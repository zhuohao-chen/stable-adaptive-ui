/** Shapes of the JSON files written by scripts/export_viz.py. */

export type Policy = "greedy" | "h3" | "h6";
export type SolverId = "greedy" | "dp" | "bnb" | "cpsat";

export interface Manifest {
  generated_at: string;
  git_sha: string;
  git_dirty: boolean;
  python: string;
  numpy: string;
  pandas: string;
  ortools: string;
  platform: string;
  machine: string;
  processor: string;
  params: {
    users: number;
    n_candidates: number;
    ks: number[];
    lams: number[];
    horizons: number[];
    period_minutes: number;
    train_frac: number;
    race_budget_s: number;
  };
  consistency_with_report: {
    checked: boolean;
    rows_compared?: number;
    max_abs_diff?: Record<string, number>;
  };
  export_seconds: number;
}

export interface Overview {
  users: number;
  apps: number;
  launches: number;
  first: string;
  last: string;
  eligible_users: number;
  eligible_launches: number;
  launches_by_hour: number[];
  launches_by_weekday: number[];
  launches_per_user_hist: { edges: number[]; counts: number[] };
  top_apps: Record<string, number>;
  per_user: Record<string, Record<string, number>>;
}

export interface UserIndexEntry {
  user_id: number;
  apps: string[];
  train_days: number;
  test_days: number;
  test_launches: number;
  routine: number;
}

export interface UserData {
  user_id: number;
  apps: string[];
  scale: number;
  train_days: number;
  test_dates: string[];
  /** Normalised training predictions, [hour][app]. */
  train_values: number[][];
  /** Normalised predictions used on each test day, [day][hour][app]. */
  predictions: number[][][];
  /** Actual launches of candidate apps, [day][hour][app]. */
  test_counts: number[][][];
  /** Actual launches of non-candidate apps, [day][hour]. */
  test_other: number[][];
  /** Executed layouts as bitmasks, keyed "k|lam|policy", one per test hour. */
  runs: Record<string, number[]>;
  routine: number;
}

export interface TradeoffRow {
  user_id: number;
  k: number;
  lam: number;
  policy: Policy;
  coverage: number;
  switches_per_day: number;
  planning_utility: number;
  realized_utility: number;
  hits: number;
  launches: number;
  solve_ms: number;
}

export interface Tradeoff {
  lams: number[];
  ks: number[];
  horizons: number[];
  rows: TradeoffRow[];
  solver_ms_real: { solver: SolverId; horizon: number; mean: number; median: number }[] | null;
}

export interface SolverSummary {
  plan: number[];
  utility: number;
  switches: number;
  value: number;
  ms: number;
  optimal: boolean;
}

export interface DPTraceData {
  f: number[][];
  back: number[][];
  layout_values: number[][];
}

/** [id, parent, depth, layout, acc, ub] */
export type BnBNode = [number, number, number, number, number, number];
/** [parent, depth, count, best_rejected_ub] */
export type BnBPrune = [number, number, number, number];

export interface Incumbent {
  nodes: number;
  seconds: number;
  utility: number;
  plan: number[];
}

export interface BnBTraceData {
  nodes: BnBNode[];
  prunes: BnBPrune[];
  incumbents: Incumbent[];
  root_bound: number;
  nodes_truncated: boolean;
}

export interface CPPoint {
  seconds: number;
  objective: number;
  bound: number;
}

export interface CPTraceData {
  points: CPPoint[];
  final_bound: number | null;
  n_variables: number;
  n_constraints: number;
}

export interface LabResult {
  instance: {
    values: number[][];
    k: number;
    lam: number;
    initial: number | null;
    n_layouts: number;
    search_space: number;
  };
  layouts: number[][];
  greedy: SolverSummary;
  dp: SolverSummary & { trace: DPTraceData };
  bnb: SolverSummary & { trace: BnBTraceData; nodes_expanded: number; nodes_pruned: number };
  cpsat: SolverSummary & { trace: CPTraceData; branches: number; conflicts: number };
}

export interface LabPreset extends LabResult {
  id: string;
  title: string;
  story: string;
  apps: string[];
  hours: string[];
}

export interface Race {
  label: string;
  n: number;
  k: number;
  T: number;
  lam: number;
  L: number;
  budget: number;
  optimum: number;
  dp_ms: number;
  greedy: number;
  root_bound: number;
  bnb: { incumbents: Incumbent[]; seconds: number; optimal: boolean; nodes: number };
  cpsat: {
    points: CPPoint[];
    final_bound: number | null;
    seconds: number;
    optimal: boolean;
    utility: number;
  };
}

export interface ScalabilityRow {
  sweep: "n" | "T" | "lam";
  solver: SolverId;
  seed: number;
  n_apps: number;
  horizon: number;
  k: number;
  lam: number;
  L: number;
  time_median_s: number;
  peak_python_mb: number | null;
  utility: number;
  optimal: boolean;
  gap_to_dp: number | null;
  nodes_expanded: number | null;
  nodes_pruned: number | null;
}

export interface Fit {
  solver: SolverId;
  x: "L" | "T";
  sweep: "n" | "T";
  slope: number;
  intercept: number;
  r2: number;
}

export interface RegimeRow {
  n_apps: number;
  horizon: number;
  seed: number;
  solver: Exclude<SolverId, "greedy">;
  L: number;
  time_median_s: number | null;
  optimal: boolean;
  skipped: boolean;
}

export interface Scalability {
  rows: ScalabilityRow[];
  fits: Fit[];
  regime: RegimeRow[] | null;
}
