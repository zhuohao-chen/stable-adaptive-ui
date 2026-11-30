"""Experiment 3: solver regime map over a grid of (n, T).

For each cell every exact solver runs with a time budget; the cell records each
solver's median time and whether it proved optimality. The web app colours a
cell by the fastest solver that proved optimality, which answers "which
algorithm should I use at this problem size?".

Once a solver misses the budget at some horizon for a given ``n``, it is
skipped for larger horizons at that ``n`` (its time only grows with ``T``).

Example:
    python scripts/run_regime.py --budget 5 --seeds 2
"""

from __future__ import annotations

import argparse
from functools import partial
from pathlib import Path

import pandas as pd

from stableui.benchmark import measure
from stableui.data import synthetic_instance
from stableui.solvers import solve_branch_bound, solve_cpsat, solve_dp

N_GRID = (5, 6, 8, 10, 12, 15, 20, 25, 30, 40)
T_GRID = (2, 3, 4, 6, 8, 12, 16, 24)


def parse_args() -> argparse.Namespace:
    """Parse command-line arguments."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="results/regime.csv")
    parser.add_argument("--seeds", type=int, default=2)
    parser.add_argument("--budget", type=float, default=5.0, help="seconds per solve")
    parser.add_argument("--k", type=int, default=3)
    parser.add_argument("--lam", type=float, default=0.2)
    parser.add_argument("--n", type=int, nargs="+", default=list(N_GRID), help="values of n")
    parser.add_argument("--append", action="store_true", help="add rows to an existing CSV")
    return parser.parse_args()


def main() -> None:
    """Run the grid and write one CSV row per (n, T, seed, solver)."""
    args = parse_args()
    solvers = {
        "dp": solve_dp,
        "bnb": partial(solve_branch_bound, time_limit=args.budget),
        "cpsat": partial(solve_cpsat, time_limit=args.budget),
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    rows = pd.read_csv(out).to_dict("records") if args.append and out.exists() else []
    for n in args.n:
        over_budget: set[str] = set()
        for horizon in T_GRID:
            for seed in range(args.seeds):
                inst = synthetic_instance(
                    horizon=horizon, n_apps=n, k=args.k, lam=args.lam, seed=seed
                )
                for name, solver in solvers.items():
                    base = {"n_apps": n, "horizon": horizon, "seed": seed, "solver": name}
                    base.update(k=args.k, lam=args.lam, L=inst.n_layouts)
                    if name in over_budget:
                        rows.append({**base, "time_median_s": None, "optimal": False,
                                     "skipped": True})  # fmt: skip
                        continue
                    row = measure(solver, inst, repeats=1, track_memory=False, budget=args.budget)
                    rows.append({**base, **row, "skipped": False})
                    print(
                        f"n={n:>2} T={horizon:>2} seed={seed} {name:>5}: "
                        f"{row['time_median_s']:.4f}s optimal={row['optimal']}"
                    )
                    if row["time_median_s"] >= args.budget or not row["optimal"]:
                        over_budget.add(name)
            pd.DataFrame(rows).to_csv(out, index=False)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
