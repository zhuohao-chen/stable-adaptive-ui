import { describe, expect, it } from "vitest";

import { big, duration, signedPct, signedPts } from "./format";

describe("format", () => {
  it("picks a duration unit", () => {
    expect(duration(0.0000425)).toBe("43 µs");
    expect(duration(0.0123)).toBe("12.3 ms");
    expect(duration(2.5)).toBe("2.50 s");
  });

  it("signs percentages with a true minus", () => {
    expect(signedPct(-0.173)).toBe("−17.3%");
    expect(signedPts(0.012)).toBe("+1.2 pts");
  });

  it("formats huge counts in scientific notation", () => {
    expect(big(1234)).toBe("1,234");
    expect(big(7.9e49)).toBe("7.9 × 10⁴⁹");
  });
});
