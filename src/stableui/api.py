"""HTTP API for the interactive Algorithm Lab of StableUI Studio.

Run with::

    uvicorn stableui.api:app --port 8000

The web app calls ``POST /api/lab/solve`` whenever the user edits the instance;
the response contains every solver's plan plus the DP table, the B&B search
tree and the CP-SAT convergence trace, produced by the same code as the
experiments (:func:`stableui.vizdata.lab_payload`). If the API is not
reachable the web app falls back to precomputed presets.
"""

from __future__ import annotations

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

from stableui import __version__
from stableui.problem import Instance
from stableui.vizdata import LAB_MAX_HORIZON, LAB_MAX_LAYOUTS, lab_payload

app = FastAPI(
    title="StableUI Studio API",
    version=__version__,
    description="Live solver traces for the stable adaptive shortcut-planning problem.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class LabRequest(BaseModel):
    """A small planning instance to solve and trace."""

    values: list[list[float]] = Field(..., description="Predicted values, shape (T, n).")
    k: int = Field(..., ge=1, description="Number of shortcut slots.")
    lam: float = Field(..., ge=0, description="Switching penalty lambda.")
    initial: list[int] | None = Field(None, description="Layout shown before period 0.")

    @field_validator("values")
    @classmethod
    def _rectangular(cls, values: list[list[float]]) -> list[list[float]]:
        if not values or not values[0]:
            raise ValueError("values must be a non-empty (T, n) matrix")
        if any(len(row) != len(values[0]) for row in values):
            raise ValueError("every row of values must have the same length")
        return values


@app.get("/api/health")
def health() -> dict:
    """Liveness probe; also advertises the lab's size limits."""
    return {
        "status": "ok",
        "version": __version__,
        "solvers": ["greedy", "dp", "bnb", "cpsat"],
        "limits": {"max_layouts": LAB_MAX_LAYOUTS, "max_horizon": LAB_MAX_HORIZON},
    }


@app.post("/api/lab/solve")
def solve(req: LabRequest) -> dict:
    """Solve the instance with all four solvers and return their traces."""
    try:
        inst = Instance(values=req.values, k=req.k, lam=req.lam, initial=req.initial)
        return lab_payload(inst, cpsat_time_limit=5.0)
    except ValueError as err:
        raise HTTPException(status_code=422, detail=str(err)) from err
