import { useEffect, useState } from "react";

import type { LabResult } from "./types";

/**
 * Client for the optional FastAPI service (src/stableui/api.py). In
 * development Vite proxies /api to it; a static deployment has no API and
 * the lab falls back to precomputed presets.
 */
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "";

export type ApiStatus = "checking" | "live" | "offline";

export function useApiStatus(): ApiStatus {
  const [status, setStatus] = useState<ApiStatus>("checking");
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    fetch(`${API_BASE}/api/health`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => setStatus(j?.status === "ok" ? "live" : "offline"))
      .catch(() => setStatus("offline"))
      .finally(() => clearTimeout(timer));
    return () => ctrl.abort();
  }, []);
  return status;
}

export async function solveLab(
  values: number[][],
  k: number,
  lam: number,
  signal?: AbortSignal,
): Promise<LabResult> {
  const res = await fetch(`${API_BASE}/api/lab/solve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values, k, lam }),
    signal,
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail?.detail ?? `HTTP ${res.status}`);
  }
  return res.json();
}
