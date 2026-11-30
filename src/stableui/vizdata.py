"""Build the JSON payloads consumed by the StableUI Studio web app.

Everything the front end shows is computed here, by the same solvers and
simulation code used in the experiments, so the visualisation cannot drift
from the results in the report. ``scripts/export_viz.py`` writes these payloads
to ``web/public/data``; ``stableui.api`` serves :func:`lab_payload` live.

Layouts are sent as bitmasks (bit ``a`` set = app ``a`` shown), which keeps a
whole replay to one integer per period.
"""

from __future__ import annotations

import math
import platform
import subprocess
import time
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from stableui.data.lsapp import UserData, build_user_data
from stableui.problem import Instance, Layout, count_switches, enumerate_layouts
from stableui.simulation import simulate
from stableui.solvers import solve_branch_bound, solve_cpsat, solve_dp, solve_greedy
from stableui.tracing import BnBTrace, ConvergenceTrace, DPTrace

#: Largest instance the interactive lab accepts (keeps traces and latency small).
LAB_MAX_LAYOUTS = 126
LAB_MAX_HORIZON = 8


def to_mask(layout: Layout) -> int:
    """Encode a layout as a bitmask."""
    return sum(1 << a for a in layout)


def _round(values, digits: int = 4):
    """Round a nested array to plain Python floats for compact JSON."""
    return np.round(np.asarray(values, dtype=float), digits).tolist()


def _finite(x: float) -> float | None:
    """Map NaN/inf to ``None`` so the payload is valid JSON."""
    return None if x is None or not math.isfinite(x) else float(x)


# --------------------------------------------------------------------------- lab


def lab_payload(inst: Instance, cpsat_time_limit: float = 10.0) -> dict:
    """Solve ``inst`` with every solver and return plans, timings and traces.

    Raises:
        ValueError: If the instance is too large to trace interactively.
    """
    if inst.n_layouts > LAB_MAX_LAYOUTS or inst.horizon > LAB_MAX_HORIZON:
        raise ValueError(
            f"lab instances are limited to C(n,k) <= {LAB_MAX_LAYOUTS} and "
            f"T <= {LAB_MAX_HORIZON} (got L={inst.n_layouts}, T={inst.horizon})"
        )
    layouts = enumerate_layouts(inst.n_apps, inst.k)
    index = {layout: i for i, layout in enumerate(layouts)}

    def summary(sol, seconds: float) -> dict:
        return {
            "plan": [index[tuple(layout)] for layout in sol.plan],
            "utility": sol.utility,
            "switches": count_switches(sol.plan, inst.initial),
            "value": float(sum(inst.values[t, list(s)].sum() for t, s in enumerate(sol.plan))),
            "ms": 1000 * seconds,
            "optimal": bool(sol.stats.get("optimal", False)),
        }

    out: dict = {
        "instance": {
            "values": _round(inst.values),
            "k": inst.k,
            "lam": inst.lam,
            "initial": None if inst.initial is None else index[inst.initial],
            "n_layouts": inst.n_layouts,
            "search_space": float(inst.n_layouts) ** inst.horizon,
        },
        "layouts": [list(layout) for layout in layouts],
    }

    start = time.perf_counter()
    out["greedy"] = summary(solve_greedy(inst), time.perf_counter() - start)

    dp_trace = DPTrace()
    start = time.perf_counter()
    dp = solve_dp(inst, trace=dp_trace)
    out["dp"] = summary(dp, time.perf_counter() - start)
    out["dp"]["trace"] = {
        "f": _round(dp_trace.f),
        "back": dp_trace.back,
        "layout_values": _round(dp_trace.layout_values),
    }

    bnb_trace = BnBTrace(max_nodes=3000)
    start = time.perf_counter()
    bnb = solve_branch_bound(inst, trace=bnb_trace)
    out["bnb"] = summary(bnb, time.perf_counter() - start)
    tree = bnb_trace.to_dict()
    tree["nodes"] = [[i, p, d, j, round(a, 4), round(u, 4)] for i, p, d, j, a, u in tree["nodes"]]
    tree["prunes"] = [[p, d, c, round(u, 4)] for p, d, c, u in tree["prunes"]]
    out["bnb"]["trace"] = tree
    out["bnb"]["nodes_expanded"] = bnb.stats["nodes_expanded"]
    out["bnb"]["nodes_pruned"] = bnb.stats["nodes_pruned"]

    cp_trace = ConvergenceTrace()
    start = time.perf_counter()
    cp = solve_cpsat(inst, time_limit=cpsat_time_limit, trace=cp_trace)
    out["cpsat"] = summary(cp, time.perf_counter() - start)
    out["cpsat"]["trace"] = cp_trace.to_dict()
    out["cpsat"]["trace"]["final_bound"] = _finite(cp_trace.final_bound)
    out["cpsat"]["branches"] = cp.stats.get("branches")
    out["cpsat"]["conflicts"] = cp.stats.get("conflicts")
    return out


# ------------------------------------------------------------------------- race


def race_payload(inst: Instance, budget: float = 10.0, label: str = "") -> dict:
    """Anytime profiles of B&B and CP-SAT on one instance, with the DP optimum.

    B&B records only incumbents (no per-node logging) so its timing is close to
    the untraced solver.
    """
    start = time.perf_counter()
    dp = solve_dp(inst)
    dp_ms = 1000 * (time.perf_counter() - start)
    greedy = solve_greedy(inst)

    bnb_trace = BnBTrace(record_nodes=False)
    start = time.perf_counter()
    bnb = solve_branch_bound(inst, time_limit=budget, trace=bnb_trace)
    bnb_seconds = time.perf_counter() - start

    cp_trace = ConvergenceTrace()
    start = time.perf_counter()
    cp = solve_cpsat(inst, time_limit=budget, trace=cp_trace)
    cp_seconds = time.perf_counter() - start

    return {
        "label": label,
        "n": inst.n_apps,
        "k": inst.k,
        "T": inst.horizon,
        "lam": inst.lam,
        "L": inst.n_layouts,
        "budget": budget,
        "optimum": dp.utility,
        "dp_ms": dp_ms,
        "greedy": greedy.utility,
        "root_bound": bnb_trace.root_bound,
        "bnb": {
            "incumbents": bnb_trace.to_dict()["incumbents"],
            "seconds": bnb_seconds,
            "optimal": bool(bnb.stats["optimal"]),
            "nodes": bnb.stats["nodes_expanded"],
        },
        "cpsat": {
            "points": cp_trace.to_dict()["points"],
            "final_bound": _finite(cp_trace.final_bound),
            "seconds": cp_seconds,
            "optimal": bool(cp.stats["optimal"]),
            "utility": cp.utility,
        },
    }


# ------------------------------------------------------------------------ users


def user_days(launches: pd.DataFrame, user_id: int, train_frac: float = 0.7) -> tuple:
    """Calendar days of a user and the index of the first test day.

    Mirrors the split in :func:`stableui.data.lsapp.build_user_data`.
    """
    user = launches.loc[launches["user_id"] == user_id]
    first, last = user["timestamp"].min().normalize(), user["timestamp"].max().normalize()
    days = pd.date_range(first, last, freq="D")
    n_train = min(max(1, int(round(train_frac * len(days)))), len(days) - 1)
    return days, n_train


def _daily_predictions(data: UserData, scale: float) -> np.ndarray:
    """Normalised predictions used on each test day (online update), ``(D, P, n)``."""
    counts_sum = data.train_counts.sum(axis=0)
    n_days = data.train_counts.shape[0]
    out = []
    for day in range(data.test_counts.shape[0]):
        out.append(scale * counts_sum / n_days)
        counts_sum = counts_sum + data.test_counts[day]
        n_days += 1
    return np.array(out)


def routine_strength(data: UserData) -> float:
    """How predictable a user's day is: test-launch share of the train top-1 app per hour.

    For each hour the app with the highest training frequency is "the habit";
    the score is the fraction of candidate test launches that match it.
    """
    habit = data.values.argmax(axis=1)  # (P,)
    hits = sum(data.test_counts[:, p, habit[p]].sum() for p in range(data.periods_per_day))
    total = data.test_counts.sum()
    return float(hits / total) if total else 0.0


def user_payload(
    launches: pd.DataFrame,
    user_id: int,
    lams: list[float],
    ks: list[int],
    horizons: list[int],
    n_candidates: int = 8,
) -> tuple[dict, list[dict]]:
    """Replay data for one user plus one metrics row per (k, lam, policy).

    Policies are ``"greedy"`` and ``"h{H}"`` (DP with look-ahead ``H``). DP,
    B&B and CP-SAT execute identical decisions in the simulation (see the
    tests), so DP stands in for all exact solvers.
    """
    data = build_user_data(launches, user_id, n_candidates=n_candidates)
    days, n_train = user_days(launches, user_id)
    mean_value = float(data.values.mean())
    scale = 1.0 / mean_value if mean_value > 0 else 1.0

    policies = {"greedy": (solve_greedy, 1)}
    policies.update({f"h{h}": (solve_dp, h) for h in horizons})
    runs: dict[str, list[int]] = {}
    rows: list[dict] = []
    for k in ks:
        for lam in lams:
            for name, (solver, horizon) in policies.items():
                res = simulate(data, solver, k=k, lam=lam, horizon=horizon)
                runs[f"{k}|{lam:g}|{name}"] = [to_mask(layout) for layout in res.layouts]
                rows.append(
                    {
                        "user_id": int(user_id),
                        "k": k,
                        "lam": lam,
                        "policy": name,
                        "coverage": res.coverage,
                        "switches_per_day": res.switches / max(res.test_days, 1),
                        "planning_utility": res.planning_utility,
                        "realized_utility": res.realized_utility,
                        "hits": res.hits,
                        "launches": res.launches,
                        "solve_ms": 1000 * res.solve_seconds / max(res.n_decisions, 1),
                    }
                )

    payload = {
        "user_id": int(user_id),
        "apps": data.apps,
        "scale": scale,
        "train_days": int(data.train_counts.shape[0]),
        "test_dates": [d.strftime("%Y-%m-%d") for d in days[n_train:]],
        "train_values": _round(scale * data.values, 3),
        "predictions": _round(_daily_predictions(data, scale), 3),
        "test_counts": data.test_counts.astype(int).tolist(),
        "test_other": (data.test_totals - data.test_counts.sum(axis=2)).astype(int).tolist(),
        "runs": runs,
        "routine": routine_strength(data),
    }
    return payload, rows


# ---------------------------------------------------------------------- dataset


def dataset_overview(launches: pd.DataFrame, users: list[int], summary: dict) -> dict:
    """Dataset statistics and distributions for the overview page."""
    hour = launches["timestamp"].dt.hour
    by_hour = np.bincount(hour, minlength=24)
    weekday = np.bincount(launches["timestamp"].dt.dayofweek, minlength=7)
    per_user = launches.groupby("user_id").size()
    bins = [0, 100, 250, 500, 1000, 2500, 5000, 10000, 20000]
    hist, _ = np.histogram(per_user.to_numpy(), bins=bins)
    eligible = launches.loc[launches["user_id"].isin(users)]
    return {
        "users": summary["users"],
        "apps": summary["apps"],
        "launches": summary["launches"],
        "first": summary["first"],
        "last": summary["last"],
        "eligible_users": len(users),
        "eligible_launches": int(len(eligible)),
        "launches_by_hour": by_hour.astype(int).tolist(),
        "launches_by_weekday": weekday.astype(int).tolist(),
        "launches_per_user_hist": {"edges": bins, "counts": hist.astype(int).tolist()},
        "top_apps": summary["top_apps"],
        "per_user": summary["per_user"],
    }


# ---------------------------------------------------------------- scalability


def loglog_fit(x: np.ndarray, y: np.ndarray) -> dict | None:
    """Least-squares slope of ``log y`` on ``log x`` (empirical growth exponent)."""
    mask = (x > 0) & (y > 0) & np.isfinite(x) & np.isfinite(y)
    if mask.sum() < 3:
        return None
    lx, ly = np.log10(x[mask]), np.log10(y[mask])
    slope, intercept = np.polyfit(lx, ly, 1)
    pred = slope * lx + intercept
    ss_res = float(((ly - pred) ** 2).sum())
    ss_tot = float(((ly - ly.mean()) ** 2).sum())
    return {
        "slope": float(slope),
        "intercept": float(intercept),
        "r2": 1 - ss_res / ss_tot if ss_tot else 1.0,
    }


def scalability_payload(df: pd.DataFrame, regime: pd.DataFrame | None) -> dict:
    """Timing/memory rows, growth-rate fits and the solver regime map."""
    cols = [
        "sweep", "solver", "seed", "n_apps", "horizon", "k", "lam", "L",
        "time_median_s", "peak_python_mb", "utility", "optimal", "gap_to_dp",
        "nodes_expanded", "nodes_pruned",
    ]  # fmt: skip
    rows = df[[c for c in cols if c in df.columns]].replace({np.nan: None}).to_dict("records")

    fits = []
    solved = df["optimal"].astype(bool) | (df["solver"] == "greedy")
    n_sweep = df[(df["sweep"] == "n") & solved]
    for solver, group in n_sweep.groupby("solver"):
        agg = group.groupby("L")["time_median_s"].median()
        fit = loglog_fit(agg.index.to_numpy(float), agg.to_numpy(float))
        if fit:
            fits.append({"solver": solver, "x": "L", "sweep": "n", **fit})
    t_sweep = df[(df["sweep"] == "T") & solved]
    for solver, group in t_sweep.groupby("solver"):
        agg = group.groupby("horizon")["time_median_s"].median()
        fit = loglog_fit(agg.index.to_numpy(float), agg.to_numpy(float))
        if fit:
            fits.append({"solver": solver, "x": "T", "sweep": "T", **fit})

    out = {"rows": rows, "fits": fits, "regime": None}
    if regime is not None:
        out["regime"] = regime.replace({np.nan: None}).to_dict("records")
    return out


# ---------------------------------------------------------------- reproducibility


def manifest(params: dict) -> dict:
    """Provenance of an export: code version, machine and parameters."""
    try:
        sha = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip()
        dirty = bool(
            subprocess.run(
                ["git", "status", "--porcelain", "--untracked-files=no"],
                capture_output=True,
                text=True,
                check=True,
            ).stdout.strip()
        )
    except (OSError, subprocess.CalledProcessError):
        sha, dirty = "unknown", False
    import ortools

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "git_sha": sha,
        "git_dirty": dirty,
        "python": platform.python_version(),
        "numpy": np.__version__,
        "pandas": pd.__version__,
        "ortools": ortools.__version__,
        "platform": platform.platform(terse=True),
        "machine": platform.machine(),
        "processor": platform.processor() or platform.machine(),
        "params": params,
    }


__all__ = [
    "LAB_MAX_HORIZON",
    "LAB_MAX_LAYOUTS",
    "dataset_overview",
    "lab_payload",
    "loglog_fit",
    "manifest",
    "race_payload",
    "routine_strength",
    "scalability_payload",
    "to_mask",
    "user_payload",
]
