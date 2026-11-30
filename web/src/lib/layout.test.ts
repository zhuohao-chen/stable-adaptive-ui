import { describe, expect, it } from "vitest";

import { hasApp, maskApps, popcount, slotSequence, switchCost } from "./layout";

describe("layout bitmasks", () => {
  it("decodes masks", () => {
    expect(maskApps(0b100101)).toEqual([0, 2, 5]);
    expect(popcount(0b1011)).toBe(3);
    expect(hasApp(0b100, 2)).toBe(true);
    expect(hasApp(0b100, 1)).toBe(false);
  });

  it("counts replaced shortcuts", () => {
    expect(switchCost(null, 0b11)).toBe(0);
    expect(switchCost(0b011, 0b110)).toBe(1);
    expect(switchCost(0b0011, 0b1100)).toBe(2);
  });
});

describe("slotSequence", () => {
  it("keeps retained apps in their slot", () => {
    const seq = slotSequence([0b0111, 0b1101, 0b1101, 0b1011], 3);
    expect(seq[0]).toEqual([0, 1, 2]);
    // app 1 leaves, app 3 takes its slot; 0 and 2 stay put
    expect(seq[1]).toEqual([0, 3, 2]);
    expect(seq[2]).toEqual([0, 3, 2]);
    // app 2 leaves, app 1 returns into slot 2
    expect(seq[3]).toEqual([0, 3, 1]);
  });

  it("changes exactly as many slots as shortcuts replaced", () => {
    const masks = [0b00111, 0b01110, 0b11100, 0b10101, 0b00111];
    const seq = slotSequence(masks, 3);
    for (let i = 1; i < masks.length; i++) {
      const changed = seq[i].filter((a, s) => a !== seq[i - 1][s]).length;
      expect(changed).toBe(switchCost(masks[i - 1], masks[i]));
    }
  });
});
