import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * A piece of state stored in the URL query string, so every view of the app
 * can be shared as a link. Values are parsed with `parse` and fall back to
 * `fallback` when missing or invalid.
 */
export function useUrlState<T>(
  key: string,
  fallback: T,
  parse: (raw: string) => T | undefined,
): [T, (v: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(key);
  const parsed = raw === null ? undefined : parse(raw);
  const value = parsed === undefined ? fallback : parsed;
  const set = useCallback(
    (v: T) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set(key, String(v));
          return next;
        },
        { replace: true },
      );
    },
    [key, setParams],
  );
  return [value, set];
}

export const asNumber = (raw: string) => {
  const v = Number(raw);
  return Number.isFinite(v) ? v : undefined;
};

export const oneOf =
  <T extends string>(options: readonly T[]) =>
  (raw: string) =>
    (options as readonly string[]).includes(raw) ? (raw as T) : undefined;
