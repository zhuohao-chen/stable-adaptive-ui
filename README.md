# Benchmarking Optimization Algorithms for Stable Adaptive Mobile UIs

COSC 520 (UBC Okanagan) course project — Cisco Chen, Iverson Yuan.

An adaptive home screen shows `k` shortcut slots chosen from `n` candidate apps.
Each period it should show the apps the user is likely to open, but replacing
shortcuts too often makes the interface unpredictable. We plan layouts over `T`
periods to maximise

```
sum_t U_t,   U_t = V_t - λ·C_t
```

where `V_t` is the predicted usage value of the displayed apps and
`C_t = k − |S_t ∩ S_{t−1}|` is the number of replaced shortcuts. We compare four algorithms:

| Solver | Module | Optimal? | Time | Space |
|---|---|---|---|---|
| Greedy (myopic) | `solvers/greedy.py` | per period only | `O(T·n log n)` | `O(n + T·k)` |
| Dynamic programming | `solvers/dp.py` | yes | `O(T·L²)` | `O(L² + T·L)` |
| Branch & bound | `solvers/branch_bound.py` | yes | `O(L^T)` worst case | `O(T·L)` |
| CP-SAT integer program (SOTA) | `solvers/cpsat.py` | yes (proved by solver) | NP-hard in general | `O(T·n)` model |

with `L = C(n, k)` feasible layouts. A brute-force oracle (`solvers/brute_force.py`)
is used only in tests.

## Installation

Requires Python ≥ 3.10.

```bash
git clone <this repo> && cd stable-adaptive-ui
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
```

### Dataset

We use [LSApp](https://github.com/aliannejadi/LSApp) (Aliannejadi et al., ACM TOIS 2021).
It is not redistributed here. Download and extract it with:

```bash
python -c "from stableui.data import download_lsapp; download_lsapp('data/lsapp.tsv')"
```

Note that `lsapp.tsv.gz` in the LSApp repository is a gzipped *tar* archive. The helper
handles this; if you download it manually, use `tar -xzf lsapp.tsv.gz -C data/`.

## Usage

```bash
pytest                                   # unit tests (exact solvers are checked against brute force)
python scripts/run_real.py --users 30    # Experiment 1: receding-horizon simulation on LSApp
python scripts/run_scalability.py        # Experiment 2: time/memory on synthetic instances
python scripts/run_regime.py             # Experiment 3: fastest exact solver over an (n, T) grid
python scripts/make_plots.py             # figures and tables -> figures/
```

`run_scalability.py --quick` runs a small grid in a few seconds. The full grid takes roughly
10–20 minutes; branch and bound and CP-SAT get a per-solve time limit (`--budget`).

Minimal API example:

```python
import numpy as np
from stableui import Instance
from stableui.solvers import SOLVERS

inst = Instance(values=np.random.rand(6, 10), k=3, lam=0.2)
for name, solve in SOLVERS.items():
    print(name, solve(inst).utility)
```

## StableUI Studio: interactive visualisation

![Overview](docs/screenshots/home-light.png)

StableUI Studio is a web app that turns the experiments into something you can watch and play with.
Every number it shows is produced by this package. Nothing is re-implemented in the browser.
For the report's k = 2 setting, the export re-derives 540 rows of `results/real.csv` and checks that they match exactly.

| View | What it shows |
|---|---|
| **Overview** | The problem, headline results, an auto-playing replay and LSApp dataset statistics. |
| **Live replay** | Three animated phones replay a real held-out day for Greedy, H = 3 and H = 6. Retained shortcuts stay in place, replaced ones flip, and launches pop up as hits or misses. Also includes a day ribbon, the predictor's heatmap and an auto-generated list of the hours where the policies disagree. |
| **Stability trade-off** | Drag λ and k to see the coverage-versus-replacements frontier, every user's change in a quadrant plot, and the planned versus realised advantage of look-ahead. |
| **Algorithm lab** | Edit an instance by dragging heatmap cells and all four solvers re-run live. Shows a DP trellis with step-by-step Bellman updates, the branch-and-bound search tree as an animated icicle with its incumbent curve, and the CP-SAT model with its convergence trace. |
| **Complexity** | Log-scale scaling sweeps with fitted growth exponents next to theory, B&B nodes against the full tree size, a solver regime map over (n, T), and an anytime race between B&B and CP-SAT. |
| **Methods & data** | The pipeline, complexity table, reproducibility manifest (git SHA, versions, machine), threats to validity and credits. |

<p>
<img src="docs/screenshots/replay-dark.png" width="49%" alt="Live replay">
<img src="docs/screenshots/lab-light.png" width="49%" alt="Algorithm lab">
</p>

### Run it

```bash
pip install -e ".[dev,api]"
python scripts/export_viz.py          # writes web/public/data (about 80 s; needs data/lsapp.tsv)
uvicorn stableui.api:app --port 8000  # optional: live solving in the Algorithm lab
cd web && npm install && npm run dev  # http://localhost:5173
```

Without the API the app runs in **snapshot mode**. All views work, and the lab shows precomputed scenarios but cannot be edited.
`npm run build` produces a static site in `web/dist` that works from any sub-path, for example GitHub Pages.
The workflow in `.github/workflows/pages.yml` downloads LSApp, runs the export, builds and deploys the site.
Enable it under Settings → Pages → Source: GitHub Actions.

### How it is built

```
src/stableui/tracing.py   opt-in solver traces: DP table + back-pointers, B&B tree + incumbents, CP-SAT bound/objective
src/stableui/vizdata.py   builds every JSON payload (replays as one bitmask per hour, traces, fits, manifest)
src/stableui/api.py       FastAPI: POST /api/lab/solve -> plans + traces for all four solvers
scripts/export_viz.py     runs the simulations and writes web/public/data/*.json
web/                      React + TypeScript + Vite; charts are hand-written SVG with d3 scales and layouts
```

- **Tracing is off by default.** Solvers only record anything when a trace object is passed, so the benchmark timings are unaffected. The tests check that a traced run returns the same solution as an untraced one.
- **One data contract.** The front end's types in `web/src/lib/types.ts` mirror the export.
- **Colour encodes identity.** The solver and policy palette is validated for colour-vision deficiency in light and dark themes. Marker shapes, direct labels and table views give a second channel, and the report figures use the same colours.
- **Shareable state.** Every control is stored in the URL, so a link reproduces the exact view.
- **Tests and screenshots.** `npm test` runs the front-end unit tests, and `npm run screenshots` regenerates `docs/screenshots` with Playwright using a local Chrome.

## Repository layout

```
src/stableui/
  problem.py          Instance, utility, switching cost, layout enumeration
  solvers/            greedy, dp, branch_bound, cpsat, brute_force
  data/lsapp.py       LSApp loading, launch de-duplication, train/test arrays
  data/synthetic.py   synthetic instances for scalability tests
  simulation.py       receding-horizon (MPC) simulation and metrics
  benchmark.py        timing (perf_counter) and memory (tracemalloc) helpers
  tracing.py          opt-in solver traces for the visualisation
  vizdata.py          JSON payloads for the web app
  api.py              FastAPI service for the Algorithm lab
scripts/              experiment and plotting entry points
  export_viz.py       JSON export for the web app
tests/                pytest suite
web/                  StableUI Studio (React + TypeScript + D3)
```

## Experimental protocol and design notes

- **Launches.** Only `Opened` events are used. Re-opens of the same app within 60 s
  are merged into one launch, because the raw log often records several open/close
  pairs within seconds.
- **Prediction.** `V[p, a]` = mean launches of app `a` in hour-of-day `p` per training
  day (first 70% of each user's days). Predictions are refreshed after each test day.
  Values are normalised per user (divided by their mean), so `λ` means the same thing
  for every user.
- **Receding horizon.** At each test hour the solver plans `H` hours ahead and only the
  first layout is executed. With `H = 1` all exact solvers coincide with Greedy.
- **Tie-breaking.** Frequency predictions have many exact ties (e.g. zero usage at night).
  To keep different optimal solvers from executing different but equally optimal layouts,
  predictions are rounded to `1e-3` and a tiny deterministic bias favours more frequent
  apps. With this, DP, B&B and CP-SAT execute identical decisions (verified in the tests).

## Known quirks / threats to validity

- `tracemalloc` measures only Python-heap allocations (including NumPy). CP-SAT allocates
  memory inside the OR-Tools C++ core, so its reported Python peak underestimates its real
  memory; `rss_growth_mb` gives a coarse process-level complement.
- CP-SAT runs single-threaded (`num_workers=1`) for a fair comparison with the Python
  solvers; with more workers it is faster. Its integer coefficients are scaled by 1e5 and
  rounded.
- DP and B&B are written in Python/NumPy while CP-SAT is compiled C++, so constant
  factors are not comparable; compare growth rates rather than absolute times.
- Timings depend on the machine; report the hardware used.
- `web/public/data` is derived from LSApp, with per-user hourly launch counts for the test days. It is not committed, in line with not redistributing the dataset, so regenerate it with `scripts/export_viz.py`.
- The web app's timings come from the machine that ran the export, which is recorded in `manifest.json` and shown on the Methods page.

## Third-party code and licences

- **OR-Tools** (Google, Apache License 2.0) is used as a library for the CP-SAT solver.
- **Web app libraries**: React, D3, Framer Motion, KaTeX, React Router (MIT), FastAPI (MIT), Inter and JetBrains Mono fonts (SIL OFL). They are used as dependencies and none of their code is modified.
  We do not modify or redistribute it; the integer programming model is our own.
- **LSApp** dataset © its authors; cite Aliannejadi et al. (2021) when using it.
- All other code in this repository was written by the authors.

## Licence

MIT — see [LICENSE](LICENSE).
