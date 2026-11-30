"""Tests for solver tracing, the visualisation payloads and the HTTP API."""

import json

import numpy as np
import pandas as pd
import pytest

from stableui.data import synthetic_instance
from stableui.problem import Instance, enumerate_layouts
from stableui.solvers import solve_branch_bound, solve_cpsat, solve_dp
from stableui.tracing import BnBTrace, ConvergenceTrace, DPTrace
from stableui.vizdata import lab_payload, loglog_fit, race_payload, to_mask


def small_instance(seed=0, lam=0.4):
    return synthetic_instance(horizon=4, n_apps=5, k=2, lam=lam, seed=seed)


@pytest.mark.parametrize("seed", range(5))
def test_tracing_does_not_change_solutions(seed):
    inst = small_instance(seed)
    assert solve_dp(inst, trace=DPTrace()).utility == pytest.approx(solve_dp(inst).utility)
    assert solve_branch_bound(inst, trace=BnBTrace()).utility == pytest.approx(
        solve_branch_bound(inst).utility
    )
    assert solve_cpsat(inst, trace=ConvergenceTrace()).utility == pytest.approx(
        solve_cpsat(inst).utility
    )


def test_dp_trace_reconstructs_the_optimal_plan():
    inst = small_instance(1)
    trace = DPTrace()
    sol = solve_dp(inst, trace=trace)
    layouts = enumerate_layouts(inst.n_apps, inst.k)
    f = np.array(trace.f)
    assert f.shape == (inst.horizon, len(layouts))
    j = int(f[-1].argmax())
    assert f[-1, j] == pytest.approx(sol.utility)
    path = [j]
    for t in range(inst.horizon - 1, 0, -1):
        path.insert(0, trace.back[t][path[0]])
    assert [layouts[i] for i in path] == sol.plan


def test_bnb_trace_is_consistent():
    inst = small_instance(2)
    trace = BnBTrace()
    sol = solve_branch_bound(inst, trace=trace)
    ids = [n[0] for n in trace.nodes]
    assert ids == list(range(1, sol.stats["nodes_expanded"] + 1))  # DFS order, no gaps
    known = {0, *ids}
    assert all(parent in known for _, parent, *_ in trace.nodes)
    assert sum(p[2] for p in trace.prunes) == sol.stats["nodes_pruned"]
    utilities = [inc[2] for inc in trace.incumbents]
    assert utilities == sorted(utilities)  # incumbents only improve
    assert utilities[-1] == pytest.approx(sol.utility)
    # Every expanded node's bound is admissible: at least the optimum on its path.
    assert all(ub >= acc - 1e-9 for *_, acc, ub in trace.nodes)
    assert trace.root_bound >= sol.utility - 1e-9


def test_bnb_trace_node_cap():
    inst = synthetic_instance(horizon=6, n_apps=6, k=2, lam=0.0, seed=0)
    trace = BnBTrace(max_nodes=5)
    solve_branch_bound(inst, trace=trace)
    assert len(trace.nodes) <= 5


def test_cpsat_trace_bounds_the_objective():
    inst = small_instance(3)
    trace = ConvergenceTrace()
    sol = solve_cpsat(inst, trace=trace)
    assert trace.n_variables > 0 and trace.n_constraints > 0
    for _, objective, bound in trace.points:
        assert bound >= objective - 1e-6
    assert trace.final_bound == pytest.approx(sol.utility, abs=1e-4)


def test_lab_payload_is_json_and_consistent():
    payload = lab_payload(small_instance(4))
    json.dumps(payload, allow_nan=False)
    optimum = payload["dp"]["utility"]
    for name in ("bnb", "cpsat"):
        assert payload[name]["utility"] == pytest.approx(optimum, abs=1e-4)
    assert payload["greedy"]["utility"] <= optimum + 1e-9
    assert len(payload["layouts"]) == payload["instance"]["n_layouts"]


def test_lab_payload_rejects_large_instances():
    with pytest.raises(ValueError):
        lab_payload(Instance(values=np.ones((3, 12)), k=5, lam=0.1))


def test_race_payload_reports_optimum():
    race = race_payload(small_instance(5), budget=5.0, label="t")
    assert race["bnb"]["optimal"]
    assert race["bnb"]["incumbents"][-1]["utility"] == pytest.approx(race["optimum"])
    json.dumps(race, allow_nan=False)


def test_to_mask():
    assert to_mask((0, 2, 5)) == 0b100101


def test_loglog_fit_recovers_exponent():
    x = np.array([1, 2, 4, 8, 16], dtype=float)
    fit = loglog_fit(x, 3 * x**2)
    assert fit["slope"] == pytest.approx(2.0)
    assert fit["r2"] == pytest.approx(1.0)


def test_user_payload_matches_simulation():
    from stableui.vizdata import user_payload

    rng = np.random.default_rng(0)
    apps = [f"app{i}" for i in range(9)]
    start = pd.Timestamp("2018-01-01")
    times = start + pd.to_timedelta(rng.uniform(0, 20 * 24 * 3600, 3000), unit="s")
    launches = pd.DataFrame(
        {
            "user_id": 7,
            "timestamp": times,
            "app": rng.choice(apps, 3000, p=np.r_[[0.3], [0.7 / 8] * 8]),
        }
    ).sort_values("timestamp")
    payload, rows = user_payload(launches, 7, lams=[0.0, 1.0], ks=[2], horizons=[3])
    assert set(payload["runs"]) == {"2|0|greedy", "2|0|h3", "2|1|greedy", "2|1|h3"}
    n_periods = 24 * len(payload["test_dates"])
    assert all(len(v) == n_periods for v in payload["runs"].values())
    assert all(bin(m).count("1") == 2 for v in payload["runs"].values() for m in v)
    assert {r["policy"] for r in rows} == {"greedy", "h3"}
    json.dumps(payload, allow_nan=False)


def test_api_solve_and_validation():
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from stableui.api import app

    client = TestClient(app)
    assert client.get("/api/health").json()["status"] == "ok"
    ok = client.post("/api/lab/solve", json={"values": [[1, 2, 3], [3, 2, 1]], "k": 1, "lam": 0.5})
    assert ok.status_code == 200
    assert ok.json()["dp"]["utility"] == pytest.approx(5.5)
    bad = client.post("/api/lab/solve", json={"values": [[1, 2]], "k": 5, "lam": 0.5})
    assert bad.status_code == 422
    ragged = client.post("/api/lab/solve", json={"values": [[1, 2], [1]], "k": 1, "lam": 0})
    assert ragged.status_code == 422
