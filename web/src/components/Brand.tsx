/** Logo: a 2×2 shortcut grid where two tiles stay and two change. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" style={{ fill: "var(--accent)" }} />
      <rect x="7" y="7" width="8" height="8" rx="2.5" fill="#fff" />
      <rect x="17" y="7" width="8" height="8" rx="2.5" fill="#fff" opacity=".55" />
      <rect x="7" y="17" width="8" height="8" rx="2.5" fill="#fff" opacity=".55" />
      <rect x="17" y="17" width="8" height="8" rx="2.5" fill="#fff" />
    </svg>
  );
}
