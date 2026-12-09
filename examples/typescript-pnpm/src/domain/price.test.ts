import { describe, expect, it } from "vitest";
import { priceInCredits } from "./price.js";

describe("priceInCredits", () => {
  it("rounds up so the margin is never below target", () => {
    expect(priceInCredits(10, 1, 0.5)).toBe(20);
    expect(priceInCredits(11, 1, 0.5)).toBe(22);
  });
});
