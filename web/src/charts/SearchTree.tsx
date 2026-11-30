import * as d3 from "d3";
import { useMemo, useState } from "react";

import type { BnBTraceData } from "@/lib/types";

import { Tooltip, TooltipRow, useWidth, type TooltipState } from "./core";

interface TreeDatum {
  id: string;
  kind: "root" | "node" | "prune";
  depth: number;
  layout?: number;
  acc?: number;
  ub?: number;
  count?: number;
  /** Search step after which this element exists. */
  reveal: number;
  children?: TreeDatum[];
}

interface Props {
  trace: BnBTraceData;
  layouts: number[][];
  apps: string[];
  hours: string[];
  horizon: number;
  /** Number of expanded nodes revealed so far. */
  step: number;
}

/** Build the explored tree, with one stub per pruning event. */
export function buildTree(trace: BnBTraceData): TreeDatum {
  const root: TreeDatum = { id: "0", kind: "root", depth: 0, reveal: 0, children: [] };
  const byId = new Map<number, TreeDatum>([[0, root]]);
  for (const [id, parent, depth, layout, acc, ub] of trace.nodes) {
    const node: TreeDatum = { id: String(id), kind: "node", depth, layout, acc, ub, reveal: id, children: [] };
    byId.set(id, node);
    byId.get(parent)?.children?.push(node);
  }
  // A prune happens when its parent's loop breaks, i.e. after every child
  // explored before it: reveal it at the largest id in the parent's subtree.
  const maxId = (n: TreeDatum): number =>
    Math.max(n.kind === "prune" ? 0 : Number(n.id), ...(n.children ?? []).map(maxId));
  trace.prunes.forEach(([parent, depth, count, ub], i) => {
    const p = byId.get(parent);
    if (!p) return;
    p.children?.push({ id: `p${i}`, kind: "prune", depth, count, ub, reveal: maxId(p) });
  });
  return root;
}

/**
 * Branch-and-bound search tree as an icicle: depth runs left to right (one
 * column per period), each explored node is a block whose height is the
 * number of leaves under it. Pale blocks marked ×N are pruned sibling sets, cut
 * because even a perfect future could not beat the incumbent. The bold path
 * is the optimal plan.
 */
export function SearchTree({ trace, layouts, apps, hours, horizon, step }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState | null>(null);
  const tree = useMemo(() => buildTree(trace), [trace]);
  const leaves = useMemo(() => d3.hierarchy(tree).leaves().length, [tree]);
  const height = Math.max(200, Math.min(520, leaves * 16 + 30));
  const labelH = 20;

  const layout = useMemo(() => {
    const h = d3
      .hierarchy(tree)
      .count()
      .sort(() => 0);
    return d3.partition<TreeDatum>().size([height - labelH, Math.max(1, width)])(h);
  }, [tree, width, height]);

  // Ids on the final incumbent's path.
  const best = trace.incumbents[trace.incumbents.length - 1]?.plan ?? [];
  const onBest = useMemo(() => {
    const ids = new Set<string>();
    let cur: d3.HierarchyRectangularNode<TreeDatum> | undefined = layout;
    for (const j of best) {
      cur = cur?.children?.find((c) => c.data.kind === "node" && c.data.layout === j);
      if (!cur) break;
      ids.add(cur.data.id);
    }
    return ids;
  }, [layout, best]);

  const colW = width / (horizon + 1);
  const names = (j?: number) => (j === undefined ? "" : layouts[j].map((a) => apps[a]).join(", "));
  const incumbentAt = (s: number) => {
    let u = trace.incumbents[0]?.utility ?? 0;
    for (const inc of trace.incumbents) if (inc.nodes <= s) u = inc.utility;
    return u;
  };

  return (
    <div ref={ref} className="chart-wrap" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Branch and bound search tree">
          {d3.range(horizon + 1).map((d) => (
            <text key={d} x={d * colW + colW / 2} y={13} textAnchor="middle" style={{ fill: "var(--ink-3)", fontSize: 11, fontWeight: 600 }}>
              {d === 0 ? "root" : `${hours[d - 1]}h`}
            </text>
          ))}
          <g transform={`translate(0,${labelH})`}>
            {layout.descendants().map((n) => {
              const d = n.data;
              const visible = d.reveal <= step;
              const hgt = Math.max(0.5, n.x1 - n.x0 - (n.x1 - n.x0 > 3 ? 1.5 : 0));
              const x0 = d.depth * colW + 1;
              const w = colW - 3;
              const isBest = onBest.has(d.id);
              const fill =
                d.kind === "prune"
                  ? "var(--prune-fill)"
                  : isBest && step >= (trace.incumbents[trace.incumbents.length - 1]?.nodes ?? 0)
                    ? "var(--c-bnb)"
                    : "var(--explored-fill)";
              return (
                <g key={d.id} style={{ opacity: visible ? 1 : 0.07, transition: "opacity 160ms" }}>
                  <rect
                    x={x0}
                    y={n.x0}
                    width={w}
                    height={hgt}
                    rx={Math.min(4, hgt / 2)}
                    style={{ fill }}
                    onPointerEnter={() => {
                      if (!visible) return;
                      setTip({
                        x: x0 + w / 2,
                        y: labelH + n.x0,
                        content:
                          d.kind === "prune" ? (
                            <>
                              <div className="tooltip-title">
                                {d.count} layout{d.count === 1 ? "" : "s"} pruned at {hours[d.depth - 1]}:00
                              </div>
                              <TooltipRow label="best bound among them" value={d.ub?.toFixed(2)} />
                              <TooltipRow label="incumbent at that moment" value={incumbentAt(d.reveal).toFixed(2)} />
                              <div className="muted" style={{ marginTop: 4 }}>
                                Bound ≤ incumbent, so no plan below can win.
                              </div>
                            </>
                          ) : d.kind === "root" ? (
                            <>
                              <div className="tooltip-title">Root</div>
                              <TooltipRow label="root bound (sum of best layouts)" value={trace.root_bound.toFixed(2)} />
                              <TooltipRow label="greedy warm start" value={trace.incumbents[0]?.utility.toFixed(2)} />
                            </>
                          ) : (
                            <>
                              <div className="tooltip-title">
                                Node {d.id} · {hours[d.depth - 1]}:00
                              </div>
                              <TooltipRow label={names(d.layout)} value="" />
                              <TooltipRow label="utility so far" value={d.acc?.toFixed(2)} />
                              <TooltipRow label="upper bound" value={d.ub?.toFixed(2)} />
                              {isBest && <TooltipRow color="var(--c-bnb)" label="on the optimal plan" value="✓" />}
                            </>
                          ),
                      });
                    }}
                    onPointerLeave={() => setTip(null)}
                  />
                  {d.kind === "prune" && hgt >= 13 && colW > 46 && (
                    <text x={x0 + 6} y={n.x0 + hgt / 2} dy="0.32em" style={{ fill: "var(--ink-2)", fontSize: 10.5, fontWeight: 600, pointerEvents: "none" }}>
                      ×{d.count}
                    </text>
                  )}
                  {d.kind === "node" && hgt >= 13 && colW > 70 && (
                    <text
                      x={x0 + 6}
                      y={n.x0 + hgt / 2}
                      dy="0.32em"
                      style={{
                        fill: isBest ? "#fff" : "var(--ink-2)",
                        fontSize: 10.5,
                        pointerEvents: "none",
                      }}
                    >
                      {layouts[d.layout as number].map((a) => apps[a].slice(0, 4)).join("+")}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      )}
      <Tooltip state={tip} width={width} />
    </div>
  );
}
