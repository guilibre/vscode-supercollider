import test from "node:test";
import assert from "node:assert";
import { ReadyDetector, findSclang, resolveSclangCmd } from "../src/sclang";

test("ready banner in one chunk", () => {
  const r = new ReadyDetector();
  assert.strictEqual(r.push("compiling...\n"), false);
  assert.strictEqual(r.push("*** Welcome to SuperCollider 3.14.1. ***\n"), true);
});

test("ready banner split across chunks", () => {
  const r = new ReadyDetector();
  assert.strictEqual(r.push("*** Welcome to Super"), false);
  assert.strictEqual(r.push("Collider 3.14.1. ***\n"), true);
});

test("ready detector forgets the banner after reporting it and on reset", () => {
  const r = new ReadyDetector();
  assert.strictEqual(r.push("Welcome to SuperCollider"), true);
  assert.strictEqual(r.push("more output"), false);
  r.push("Welcome to Super");
  r.reset();
  assert.strictEqual(r.push("Collider"), false);
});

test("resolveSclangCmd falls back to the default location", () => {
  assert.strictEqual(resolveSclangCmd(null), findSclang());
  assert.strictEqual(resolveSclangCmd(undefined), findSclang());
  assert.strictEqual(resolveSclangCmd("   "), findSclang());
});

test("resolveSclangCmd accepts plain and terminal-style values", () => {
  assert.strictEqual(resolveSclangCmd(" /usr/bin/sclang "), "/usr/bin/sclang");
  assert.strictEqual(
    resolveSclangCmd('& "C:\\Program Files\\SuperCollider\\sclang.exe"'),
    "C:\\Program Files\\SuperCollider\\sclang.exe",
  );
});
