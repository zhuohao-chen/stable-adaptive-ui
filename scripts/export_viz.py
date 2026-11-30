"""Export every dataset the StableUI Studio web app needs to ``web/public/data``.

The export re-runs the receding-horizon simulation for every eligible user
(for several ``k`` and a fine ``lambda`` grid), traces the solvers on a set of
lab presets, races B&B against CP-SAT, and converts the experiment CSVs.
For ``k = 2`` it cross-checks its own simulation against ``results/real.csv``
and records the largest discrepancy in the manifest, so the web app and the
report provably show the same numbers.

Example:
    python scripts/export_viz.py --users 30
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from stableui.data import dataset_summary, eligible_users, load_launches, synthetic_instance
from stableui.problem import Instance
from stableui.vizdata import (
    dataset_overview,
    lab_payload,
    manifest,
    race_payload,
    scalability_payload,
    user_payload,
)

LAMS = [0.0, 0.05, 0.1, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 5.0]
KS = [2, 3, 4]
HORIZONS = [3, 6]


def parse_args() -> argparse.Namespace:
    """Parse command-line arguments."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", default="data/lsapp.tsv")
    parser.add_argument("--results", default="results")
    parser.add_argument("--out", default="web/public/data")
    parser.add_argument("--users", type=int, default=30)
    parser.add_argument("--race-budget", type=float, default=10.0)
    parser.add_argument("--skip-users", action="store_true", help="reuse existing user files")
    return parser.parse_args()


def write(path: Path, payload) -> None:
    """Write compact JSON (no NaN, no whitespace)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))
    print(f"  {path} ({path.stat().st_size / 1024:.0f} KB)")


def lab_presets(launches: pd.DataFrame, user_id: int) -> list[dict]:
    """Small hand-picked instances that each tell one story in the lab."""
    commute = np.array(
        [  # Maps  Music  Messages  Mail  Camera  News   (07:00 .. 12:00)
            [2.6, 2.6, 0.3, 1.0, 0.1, 0.5],
            [1.4, 2.6, 1.7, 0.2, 0.2, 2.4],
            [0.3, 0.0, 1.6, 1.8, 0.0, 2.5],
            [0.2, 2.4, 2.2, 2.7, 0.0, 1.2],
            [0.4, 0.5, 1.5, 0.1, 0.0, 2.9],
            [0.8, 0.7, 3.0, 1.7, 2.8, 1.3],
        ]
    )
    flicker = np.array(
        [  # Chat is steady; Feed and Photos trade the lead every hour.
            [2.0, 2.3, 1.2, 0.4, 0.2],
            [2.0, 1.2, 2.3, 0.5, 0.2],
            [2.0, 2.3, 1.2, 0.4, 0.3],
            [2.0, 1.2, 2.3, 0.6, 0.2],
            [2.0, 2.3, 1.2, 0.5, 0.3],
            [2.0, 1.2, 2.3, 0.4, 0.2],
        ]
    )
    presets = [
        {
            "id": "commute",
            "title": "Morning commute",
            "story": "Greedy chases each hour's top apps and replaces twice as many "
            "shortcuts; DP sees the whole morning and holds a steadier bar.",
            "apps": ["Maps", "Music", "Messages", "Mail", "Camera", "News"],
            "hours": ["07", "08", "09", "10", "11", "12"],
            "inst": Instance(values=commute, k=2, lam=1.0),
        },
        {
            "id": "flicker",
            "title": "Flicker trap",
            "story": "Feed and Photos trade the lead every hour. Each swap looks "
            "worth it in isolation, so Greedy flickers; the optimum swaps once.",
            "apps": ["Chat", "Feed", "Photos", "Music", "Notes"],
            "hours": ["18", "19", "20", "21", "22", "23"],
            "inst": Instance(values=flicker, k=2, lam=0.8),
        },
        {
            "id": "synthetic",
            "title": "Synthetic, k = 3",
            "story": "A Zipf-popularity instance from the scalability benchmark, "
            "with 35 layouts per period and 1.8 billion possible plans.",
            "apps": [f"App {chr(65 + i)}" for i in range(7)],
            "hours": [f"{h:02d}" for h in range(8, 14)],
            "inst": synthetic_instance(horizon=6, n_apps=7, k=3, lam=0.3, seed=3),
        },
    ]
    from stableui.data import build_user_data

    data = build_user_data(launches, user_id, n_candidates=6)
    scale = 1.0 / float(data.values.mean())
    window = np.round(scale * data.values[17:23], 3)
    presets.append(
        {
            "id": "lsapp",
            "title": f"LSApp user {user_id}, evening",
            "story": "Real frequency predictions for one LSApp user from 17:00 to 22:00.",
            "apps": data.apps,
            "hours": [f"{h:02d}" for h in range(17, 23)],
            "inst": Instance(values=window, k=2, lam=1.0),
        }
    )
    out = []
    for preset in presets:
        inst = preset.pop("inst")
        out.append({**preset, **lab_payload(inst)})
    return out


def check_against_report(rows: pd.DataFrame, real_csv: Path) -> dict:
    """Largest difference between this export and ``results/real.csv`` (k = 2)."""
    if not real_csv.exists():
        return {"checked": False}
    real = pd.read_csv(real_csv)
    real = real[real["solver"].isin(["greedy", "dp"])].copy()
    real["policy"] = np.where(
        real["solver"] == "greedy", "greedy", "h" + real["horizon"].astype(str)
    )
    real = real[real["policy"].isin(["greedy", *[f"h{h}" for h in HORIZONS]])]
    merged = real.merge(
        rows[rows["k"] == 2], on=["user_id", "lam", "policy"], suffixes=("_report", "_export")
    )
    diffs = {
        m: float((merged[f"{m}_report"] - merged[f"{m}_export"]).abs().max())
        for m in ("coverage", "switches_per_day", "planning_utility", "realized_utility")
    }
    return {"checked": True, "rows_compared": int(len(merged)), "max_abs_diff": diffs}


def main() -> None:
    """Run the full export."""
    args = parse_args()
    out = Path(args.out)
    results = Path(args.results)
    t0 = time.perf_counter()

    print("loading LSApp ...")
    launches = load_launches(args.data)
    summary = dataset_summary(launches)
    users = eligible_users(launches, min_days=14, min_apps=8)[: args.users]
    write(out / "overview.json", dataset_overview(launches, users, summary))

    print(f"simulating {len(users)} users ...")
    rows: list[dict] = []
    index = []
    for i, user in enumerate(users, 1):
        start = time.perf_counter()
        payload, user_rows = user_payload(launches, user, LAMS, KS, HORIZONS)
        rows.extend(user_rows)
        if not args.skip_users:
            write(out / "users" / f"{user}.json", payload)
        index.append(
            {
                "user_id": int(user),
                "apps": payload["apps"],
                "train_days": payload["train_days"],
                "test_days": len(payload["test_dates"]),
                "test_launches": int(
                    np.sum(payload["test_counts"]) + np.sum(payload["test_other"])
                ),
                "routine": payload["routine"],
            }
        )
        print(f"  [{i}/{len(users)}] user {user}: {time.perf_counter() - start:.1f}s")
    write(out / "users" / "index.json", index)

    metrics = pd.DataFrame(rows)
    real_csv = results / "real.csv"
    solver_ms = None
    if real_csv.exists():
        real = pd.read_csv(real_csv)
        solver_ms = (
            real.groupby(["solver", "horizon"])["solve_ms_per_decision"]
            .agg(["mean", "median"])
            .reset_index()
            .to_dict("records")
        )
    write(
        out / "tradeoff.json",
        {
            "lams": LAMS,
            "ks": KS,
            "horizons": HORIZONS,
            "rows": metrics.round(5).to_dict("records"),
            "solver_ms_real": solver_ms,
        },
    )
    consistency = check_against_report(metrics, real_csv)
    print(f"consistency with report: {consistency}")

    print("tracing lab presets ...")
    write(out / "lab-presets.json", lab_presets(launches, users[0]))

    print("racing B&B against CP-SAT ...")
    race_specs = [
        ("Long horizon", dict(horizon=12, n_apps=10, k=3, lam=0.2, seed=0)),
        ("Day ahead", dict(horizon=24, n_apps=10, k=3, lam=0.2, seed=1)),
        ("Many apps", dict(horizon=6, n_apps=20, k=3, lam=0.2, seed=0)),
        ("Wide and long", dict(horizon=16, n_apps=15, k=3, lam=0.2, seed=0)),
    ]
    races = []
    for label, spec in race_specs:
        races.append(
            race_payload(synthetic_instance(**spec), budget=args.race_budget, label=label)
        )
        print(f"  {label}: done")
    write(out / "race.json", races)

    scal = results / "scalability.csv"
    regime = results / "regime.csv"
    if scal.exists():
        write(
            out / "scalability.json",
            scalability_payload(
                pd.read_csv(scal), pd.read_csv(regime) if regime.exists() else None
            ),
        )

    params = {
        "users": len(users),
        "n_candidates": 8,
        "ks": KS,
        "lams": LAMS,
        "horizons": HORIZONS,
        "period_minutes": 60,
        "train_frac": 0.7,
        "race_budget_s": args.race_budget,
    }
    meta = manifest(params)
    meta["consistency_with_report"] = consistency
    meta["export_seconds"] = round(time.perf_counter() - t0, 1)
    write(out / "manifest.json", meta)
    print(f"done in {meta['export_seconds']}s")


if __name__ == "__main__":
    main()
