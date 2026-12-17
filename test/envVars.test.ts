import assert from "node:assert";
import test from "node:test";
import { findEnvVar, normalizeEnvVarName, offsetsToPositions } from "../src/envVars";

test("finds uses, not text in strings, symbols or comments, nor longer names", () => {
  const src = '~buf = 1; ~buf.postln; "~buf"; \'~buf\'; // ~buf\n~buffer = ~buf + 1;';
  assert.deepStrictEqual(findEnvVar(src, "~buf"), [
    { start: 0, end: 4 },
    { start: 10, end: 14 },
    { start: 57, end: 61 },
  ]);
});

test("normalizes new names", () => {
  assert.strictEqual(normalizeEnvVarName("foo"), "~foo");
  assert.strictEqual(normalizeEnvVarName(" ~fooBar2 "), "~fooBar2");
  assert.strictEqual(normalizeEnvVarName("Foo"), null);
  assert.strictEqual(normalizeEnvVarName("~1x"), null);
  assert.strictEqual(normalizeEnvVarName("a b"), null);
});

test("offsets to positions", () => {
  assert.deepStrictEqual(offsetsToPositions("ab\ncd\r\nef", [8, 0, 4]), [
    { line: 2, character: 1 },
    { line: 0, character: 0 },
    { line: 1, character: 1 },
  ]);
});
