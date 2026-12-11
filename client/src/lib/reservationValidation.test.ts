import { describe, expect, it } from "vitest";
import {
  getAvailableHarvestQuantity,
  isValidFutureHarvestDate,
} from "./reservationValidation";

describe("reservation validation helpers", () => {
  it("accepts real harvest dates that are today or later", () => {
    expect(
      isValidFutureHarvestDate("2026-12-11", new Date("2026-12-11T08:00:00Z"))
    ).toBe(true);
    expect(
      isValidFutureHarvestDate("2026-12-12", new Date("2026-12-11T08:00:00Z"))
    ).toBe(true);
  });

  it("rejects invalid and past harvest dates", () => {
    expect(
      isValidFutureHarvestDate("2026-02-30", new Date("2026-12-11T08:00:00Z"))
    ).toBe(false);
    expect(
      isValidFutureHarvestDate("2026-12-10", new Date("2026-12-11T08:00:00Z"))
    ).toBe(false);
  });

  it("calculates remaining harvest quantity without negative stock", () => {
    expect(getAvailableHarvestQuantity(10, 3)).toBe(7);
    expect(getAvailableHarvestQuantity(2, 5)).toBe(0);
    expect(getAvailableHarvestQuantity(-1, 0)).toBe(0);
  });
});
