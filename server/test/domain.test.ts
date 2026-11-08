import { describe, expect, it } from "vitest";
import { fromCents, isZero, openToBuy, toCents } from "../src/domain/money.js";
import { REGIONS, US_STATE_CODES, isUsState, regionForState } from "../src/domain/regions.js";
import { buildSet } from "../src/db/sql.js";

describe("regions (fragmentation key)", () => {
  it("covers all 50 states plus DC, each in exactly one region", () => {
    expect(US_STATE_CODES).toHaveLength(51);
    expect(new Set(US_STATE_CODES).size).toBe(51);
  });

  it.each([
    ["AZ", "west"],
    ["ca", "west"],
    ["IL", "midwest"],
    ["TX", "south"],
    ["DC", "south"],
    ["NY", "northeast"],
  ])("%s -> %s", (state, region) => {
    expect(regionForState(state)).toBe(region);
  });

  it("every region has at least one state", () => {
    const used = new Set(US_STATE_CODES.map(regionForState));
    expect([...used].sort()).toEqual([...REGIONS].sort());
  });

  it("rejects unknown codes", () => {
    expect(isUsState("ZZ")).toBe(false);
    expect(() => regionForState("ZZ")).toThrow(/Unknown US state/);
  });
});

describe("money", () => {
  it.each([
    ["0", 0n],
    ["12", 1200n],
    ["12.5", 1250n],
    ["12.05", 1205n],
    ["-3.10", -310n],
  ])("toCents(%s)", (input, cents) => {
    expect(toCents(input)).toBe(cents);
  });

  it("accepts numbers", () => {
    expect(toCents(1500)).toBe(150000n);
    expect(toCents(0.1 + 0.2)).toBe(30n);
  });

  it("rejects malformed amounts and sub-cent precision", () => {
    for (const bad of ["", "abc", "1.234", "1e5", "1,000"]) expect(() => toCents(bad)).toThrow();
  });

  it("formats cents back to fixed 2 decimals", () => {
    expect(fromCents(150000n)).toBe("1500.00");
    expect(fromCents(5n)).toBe("0.05");
    expect(fromCents(-310n)).toBe("-3.10");
  });

  it("computes open-to-buy exactly (no float drift)", () => {
    expect(openToBuy("1000.00", "333.33")).toBe("666.67");
    expect(openToBuy("0.30", "0.10")).toBe("0.20");
  });

  it("isZero", () => {
    expect(isZero("0.00")).toBe(true);
    expect(isZero("0.01")).toBe(false);
  });
});

describe("buildSet", () => {
  const cols = { firstName: "first_name", city: "city" };

  it("builds numbered SET clauses and skips undefined", () => {
    expect(buildSet({ firstName: "A", city: undefined }, cols, 2)).toEqual({
      clause: "first_name = $2",
      values: ["A"],
    });
  });

  it("refuses keys that aren't whitelisted", () => {
    expect(() => buildSet({ "x; DROP TABLE": 1 }, cols)).toThrow(/Unknown column/);
  });
});
