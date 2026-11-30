/** Form controls styled to match the chart chrome. */
import type { ReactNode } from "react";

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  format = (v) => String(v),
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  format?: (v: T) => ReactNode;
}) {
  return (
    <div className="control">
      <span className="control-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={String(o)} aria-pressed={o === value} onClick={() => onChange(o)}>
            {format(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Slider over a discrete list of values (e.g. the exported λ grid). */
export function StepSlider({
  values,
  value,
  onChange,
  label,
  format = (v) => String(v),
  width = 160,
}: {
  values: readonly number[];
  value: number;
  onChange: (v: number) => void;
  label: ReactNode;
  format?: (v: number) => string;
  width?: number;
}) {
  const idx = Math.max(0, values.indexOf(value));
  return (
    <div className="control slider">
      <span className="control-label">{label}</span>
      <input
        type="range"
        min={0}
        max={values.length - 1}
        step={1}
        value={idx}
        style={{ width }}
        onChange={(e) => onChange(values[Number(e.target.value)])}
        aria-valuetext={format(value)}
      />
      <span className="slider-value">{format(value)}</span>
    </div>
  );
}

export function RangeSlider({
  min,
  max,
  step,
  value,
  onChange,
  label,
  format = (v) => String(v),
  width = 160,
}: {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  label: ReactNode;
  format?: (v: number) => string;
  width?: number;
}) {
  return (
    <div className="control slider">
      <span className="control-label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ width }}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={format(value)}
      />
      <span className="slider-value">{format(value)}</span>
    </div>
  );
}

export function Select<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <label className="control">
      <span className="control-label">{label}</span>
      <select
        className="select"
        value={String(value)}
        onChange={(e) => {
          const hit = options.find((o) => String(o.value) === e.target.value);
          if (hit) onChange(hit.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Stat({
  label,
  value,
  delta,
  accent,
}: {
  label: ReactNode;
  value: ReactNode;
  delta?: ReactNode;
  accent?: string;
}) {
  return (
    <div className="card stat">
      <div className="stat-label row">
        {accent && <span className="dot" style={{ background: accent }} />}
        {label}
      </div>
      <div className="stat-value">{value}</div>
      {delta && <div className="stat-delta">{delta}</div>}
    </div>
  );
}

export function PageHead({
  eyebrow,
  title,
  sub,
  right,
}: {
  eyebrow: string;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {right}
    </header>
  );
}

export function Loading({ error }: { error?: Error }) {
  return (
    <div className="empty">
      {error ? (
        <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
          <strong>Data not found</strong>
          <span>
            {error.message}. Run <span className="mono">python scripts/export_viz.py</span> first.
          </span>
        </div>
      ) : (
        "Loading…"
      )}
    </div>
  );
}
