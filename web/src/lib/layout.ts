/** Helpers for layouts encoded as bitmasks (bit a set = app a shown). */

export function popcount(mask: number): number {
  let m = mask;
  let c = 0;
  while (m) {
    m &= m - 1;
    c++;
  }
  return c;
}

export function maskApps(mask: number): number[] {
  const out: number[] = [];
  for (let a = 0; mask >> a; a++) if ((mask >> a) & 1) out.push(a);
  return out;
}

export const hasApp = (mask: number, app: number) => ((mask >> app) & 1) === 1;

/** Shortcuts replaced when moving from prev to cur (0 for the first layout). */
export function switchCost(prev: number | null, cur: number): number {
  if (prev === null) return 0;
  return popcount(cur) - popcount(prev & cur);
}

/**
 * Assign apps to on-screen slots so that apps that stay keep their slot and
 * only the replaced slots change. This is how a real launcher would animate
 * the bar, and it makes every switch visible as exactly one tile flipping.
 */
export function slotSequence(masks: number[], k: number): number[][] {
  const out: number[][] = [];
  let slots: number[] = [];
  for (const mask of masks) {
    const apps = maskApps(mask);
    if (slots.length !== k) {
      slots = apps.slice(0, k);
    } else {
      const keep = slots.map((a) => (apps.includes(a) ? a : -1));
      const incoming = apps.filter((a) => !keep.includes(a));
      slots = keep.map((a) => (a === -1 ? (incoming.shift() as number) : a));
    }
    out.push(slots);
  }
  return out;
}
