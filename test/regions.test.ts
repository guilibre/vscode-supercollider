import test from "node:test";
import assert from "node:assert";
import { findRegion, findRegions } from "../src/regions";

// "|" marks the cursor; returns the region text or null.
function regionAt(src: string): string | null {
  const offset = src.indexOf("|");
  const text = src.slice(0, offset) + src.slice(offset + 1);
  const r = findRegion(text, offset);
  return r && text.slice(r.start, r.end);
}

test("cursor inside a region", () => {
  assert.strictEqual(regionAt("a;\n(\nx = 1;|\ny = 2;\n)\nb;"), "(\nx = 1;\ny = 2;\n)");
});

test("cursor on the parens themselves", () => {
  assert.strictEqual(regionAt("|(\nx\n)"), "(\nx\n)");
  assert.strictEqual(regionAt("(\nx\n)|"), "(\nx\n)");
});

test("nested brackets and parens in strings and comments", () => {
  const src = '(\nf = { |a| (a + 1) };\n"(" ++ \')\';// )\nf.(1)|;\n)';
  assert.strictEqual(regionAt(src), src.replace("|", ""));
});

test("outside any region", () => {
  assert.strictEqual(regionAt("(\nx\n)\ny|;"), null);
  assert.strictEqual(regionAt("x|;\n(\ny\n)"), null);
});

test("paren not at line start is not a region", () => {
  assert.strictEqual(regionAt("x = (\n1|\n);"), null);
});

test("picks the right region among several", () => {
  assert.strictEqual(regionAt("(\na\n)\n(\nb|\n)\n(\nc\n)"), "(\nb\n)");
});

test("findRegions lists every region in order", () => {
  const src = "a;\n(\nx\n)\nb = (\n1\n);\n(\ny\n).play;\n// (\n";
  assert.deepStrictEqual(
    findRegions(src).map((r) => src.slice(r.start, r.end)),
    ["(\nx\n)", "(\ny\n)"],
  );
});

test("findRegions ignores an unclosed region", () => {
  assert.deepStrictEqual(findRegions("(\nx\n"), []);
});
