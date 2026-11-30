/** Number formatting used across the app (one style per quantity). */

const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const compactFmt = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export const int = (v: number) => nf0.format(v);
export const dec1 = (v: number) => nf1.format(v);
export const dec2 = (v: number) => nf2.format(v);
export const compact = (v: number) => (Math.abs(v) < 10_000 ? nf0.format(v) : compactFmt.format(v));

export const pct = (v: number, digits = 1) => `${(100 * v).toFixed(digits)}%`;

export const signedPct = (v: number, digits = 1) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(100 * v).toFixed(digits)}%`;

export const signed = (v: number, digits = 2) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}`;

/** Points of percentage (for differences of two percentages). */
export const signedPts = (v: number, digits = 1) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(100 * v).toFixed(digits)} pts`;

/** Durations: picks µs / ms / s. Input in seconds. */
export function duration(seconds: number): string {
  if (!Number.isFinite(seconds)) return "–";
  if (seconds < 1e-3) return `${(seconds * 1e6).toFixed(0)} µs`;
  if (seconds < 1) return `${(seconds * 1e3).toFixed(seconds < 0.01 ? 2 : 1)} ms`;
  return `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;
}

export const ms = (milliseconds: number) => duration(milliseconds / 1000);

export const hour = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

/** Scientific-ish formatting for huge counts such as L^T. */
export function big(v: number): string {
  if (!Number.isFinite(v)) return "∞";
  if (v < 1e6) return int(v);
  const exp = Math.floor(Math.log10(v));
  const mant = v / 10 ** exp;
  return `${mant.toFixed(1)} × 10${superscript(exp)}`;
}

const SUP: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻",
};

export const superscript = (n: number) =>
  String(n)
    .split("")
    .map((c) => SUP[c] ?? c)
    .join("");

export const lamLabel = (lam: number) => `λ = ${lam}`;

export function dateLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}
