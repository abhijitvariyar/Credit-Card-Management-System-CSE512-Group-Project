// Unit tests for the pure parts of the server: npm test (no database needed).
import assert from "node:assert/strict";
import { test } from "node:test";
import { isCardNumber, luhnDigit } from "../src/cards.ts";
import { serialize } from "../src/db.ts";
import { regionForState } from "../src/regions.ts";
import { checkFields, checkMoney, HttpError } from "../src/validate.ts";

test("states map to US Census regions", () => {
  assert.equal(regionForState("AZ"), "west");
  assert.equal(regionForState("ny"), "northeast");
  assert.equal(regionForState("IL"), "midwest");
  assert.equal(regionForState("TX"), "south");
  assert.equal(regionForState("XX"), undefined);
});

test("serialize runs work for the same key one at a time, in order", async () => {
  const log: string[] = [];
  const step = (name: string, ms: number) => () =>
    new Promise<void>((resolve) => {
      log.push(`${name} start`);
      setTimeout(() => (log.push(`${name} end`), resolve()), ms);
    });
  await Promise.all([serialize("c1", step("a", 20)), serialize("c1", step("b", 1))]);
  assert.deepEqual(log, ["a start", "a end", "b start", "b end"]);
});

test("serialize keeps going after a failed job", async () => {
  const failed = serialize("c2", async () => {
    throw new Error("boom");
  });
  await assert.rejects(failed);
  assert.equal(await serialize("c2", async () => "next"), "next");
});

test("serialize runs different keys in parallel", async () => {
  const log: string[] = [];
  const slow = serialize("x", () => new Promise((r) => setTimeout(() => r(log.push("x")), 20)));
  const fast = serialize("y", async () => log.push("y"));
  await Promise.all([slow, fast]);
  assert.deepEqual(log, ["y", "x"]);
});

test("checkMoney normalizes amounts and rejects bad ones", () => {
  assert.equal(checkMoney(1500, "limit"), "1500.00");
  assert.equal(checkMoney("12.5", "limit"), "12.50");
  for (const bad of ["0", "-5", "abc", "1.234", "2000000"]) assert.throws(() => checkMoney(bad, "limit"), HttpError);
});

test("checkFields trims, nulls blank optional fields and reports every bad field", () => {
  const rules = { name: { required: true, max: 5 }, note: { max: 10 } };
  assert.deepEqual(checkFields({ name: " Ada ", note: "" }, rules), { name: "Ada", note: null });
  assert.deepEqual(checkFields({ note: "x" }, rules, true), { note: "x" }); // PATCH skips missing fields
  try {
    checkFields({ name: "", note: "far too long text" }, rules);
    assert.fail("expected a 400");
  } catch (err) {
    assert.ok(err instanceof HttpError && err.status === 400);
    assert.deepEqual(err.details?.map((d) => d.path), ["name", "note"]);
  }
});

test("card numbers carry a Luhn check digit", () => {
  assert.equal(luhnDigit("411111111111111"), "1"); // the well-known test card 4111 1111 1111 1111
  assert.ok(isCardNumber("4000000000001000"));
  assert.ok(!isCardNumber("4000000000001001")); // one digit off
  assert.ok(!isCardNumber("40000000000010")); // too short
});
