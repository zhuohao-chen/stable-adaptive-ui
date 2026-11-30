"""Opt-in execution traces of the exact solvers, used by the visualisation.

Each solver accepts an optional ``trace`` argument. When it is ``None`` (the
default, and always the case in the timing experiments) the solver does no
extra work, so tracing never distorts the benchmark. When a trace object is
passed, the solver records what it does:

* :class:`DPTrace` -- the Bellman table ``F_t(j)`` and back-pointers, enough to
  draw the trellis and replay the recursion column by column;
* :class:`BnBTrace` -- every expanded node with its accumulated utility and
  upper bound, every pruning event, and every incumbent improvement with a
  timestamp (the "anytime" profile);
* :class:`ConvergenceTrace` -- CP-SAT's incumbent objective and proven bound
  each time it finds an improving solution.

All traces serialise to plain JSON-compatible dicts via ``to_dict``.

The ``trace`` keyword is added by the :func:`accepts_trace` decorator, which
keeps the trace in a context variable for the duration of the call; inside the
solver, :func:`active_trace` reads it back. This keeps the solvers' original
signatures and code untouched: tracing only adds lines.
"""

from __future__ import annotations

import functools
import time
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any, TypeVar

import numpy as np


@dataclass
class DPTrace:
    """Bellman table of one dynamic-programming run.

    Attributes:
        f: ``f[t][j]`` = best utility of periods ``0..t`` ending in layout ``j``.
        back: ``back[t][j]`` = predecessor layout index (``back[0]`` unused).
        layout_values: ``layout_values[t][j]`` = summed value of layout ``j``.
    """

    f: list[list[float]] = field(default_factory=list)
    back: list[list[int]] = field(default_factory=list)
    layout_values: list[list[float]] = field(default_factory=list)

    def record(self, f_t: np.ndarray) -> None:
        """Append the column ``F_t`` after period ``t`` has been processed."""
        self.f.append([float(v) for v in f_t])

    def to_dict(self) -> dict:
        """JSON-compatible representation."""
        return {"f": self.f, "back": self.back, "layout_values": self.layout_values}


@dataclass
class BnBTrace:
    """Search-tree log of one branch-and-bound run.

    Attributes:
        max_nodes: Stop recording individual nodes after this many (counters
            and incumbents are still recorded), so huge searches stay small.
        record_nodes: Set ``False`` to log only incumbents (for timing plots).
        nodes: ``(id, parent, depth, layout, acc, ub)`` per expanded node; the
            root has id ``0`` and is not listed.
        prunes: ``(parent, depth, count, best_rejected_ub)`` per pruning
            event; ``count`` siblings were cut at once.
        incumbents: ``(nodes_so_far, seconds, utility, plan)`` per improvement;
            the first entry is the greedy warm start.
    """

    max_nodes: int = 4000
    record_nodes: bool = True
    nodes: list[tuple] = field(default_factory=list)
    prunes: list[tuple] = field(default_factory=list)
    incumbents: list[tuple] = field(default_factory=list)
    root_bound: float = float("nan")
    nodes_truncated: bool = False
    _start: float = field(default_factory=time.perf_counter)

    def elapsed(self) -> float:
        """Seconds since the trace was created."""
        return time.perf_counter() - self._start

    def node(self, node_id: int, parent: int, depth: int, layout: int, acc: float, ub: float):
        """Record an expanded node."""
        if not self.record_nodes:
            return
        if len(self.nodes) >= self.max_nodes:
            self.nodes_truncated = True
            return
        self.nodes.append((node_id, parent, depth, layout, float(acc), float(ub)))

    def prune(self, parent: int, depth: int, count: int, ub: float) -> None:
        """Record that ``count`` children of ``parent`` were cut."""
        if self.record_nodes and not self.nodes_truncated:
            self.prunes.append((parent, depth, int(count), float(ub)))

    def incumbent(self, nodes_so_far: int, utility: float, plan: list[int]) -> None:
        """Record an improved incumbent."""
        self.incumbents.append((int(nodes_so_far), self.elapsed(), float(utility), list(plan)))

    def to_dict(self) -> dict:
        """JSON-compatible representation."""
        return {
            "nodes": [list(n) for n in self.nodes],
            "prunes": [list(p) for p in self.prunes],
            "incumbents": [
                {"nodes": n, "seconds": s, "utility": u, "plan": p}
                for n, s, u, p in self.incumbents
            ],
            "root_bound": self.root_bound,
            "nodes_truncated": self.nodes_truncated,
        }


@dataclass
class ConvergenceTrace:
    """CP-SAT incumbent / bound history.

    Attributes:
        points: ``(seconds, objective, bound)`` each time CP-SAT reports an
            improving solution; values are in the original (unscaled) units.
    """

    points: list[tuple[float, float, float]] = field(default_factory=list)
    final_bound: float = float("nan")
    n_variables: int = 0
    n_constraints: int = 0

    def to_dict(self) -> dict:
        """JSON-compatible representation."""
        return {
            "points": [{"seconds": s, "objective": o, "bound": b} for s, o, b in self.points],
            "final_bound": self.final_bound,
            "n_variables": self.n_variables,
            "n_constraints": self.n_constraints,
        }


_T = TypeVar("_T")
_ACTIVE: ContextVar[Any] = ContextVar("stableui_active_trace", default=None)


def accepts_trace(func):
    """Give a solver an optional ``trace=`` keyword without changing its signature."""

    @functools.wraps(func)
    def wrapper(*args, trace=None, **kwargs):
        token = _ACTIVE.set(trace)
        try:
            return func(*args, **kwargs)
        finally:
            _ACTIVE.reset(token)

    return wrapper


def active_trace(kind: type[_T]) -> _T | None:
    """The trace passed to the enclosing solver call, if it is a ``kind``."""
    trace = _ACTIVE.get()
    return trace if isinstance(trace, kind) else None
