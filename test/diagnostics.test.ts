import assert from "node:assert";
import test from "node:test";
import {
  parseCompileErrors,
  splitChunks,
  toDocumentError,
} from "../src/diagnostics";

test("chunks: regions, multi-line calls and loose lines", () => {
  const src = [
    "s.boot;", // 0
    "// comment", // 1
    "(", // 2
    "x = 1;", // 3
    ")", // 4
    "", // 5
    "SynthDef(\\a, {", // 6
    "  Out.ar(0, 0)", // 7
    "}).add;", // 8
    "x.play", // 9
  ].join("\n");
  assert.deepStrictEqual(
    splitChunks(src).map((c) => [c.startLine, c.code]),
    [
      [0, "s.boot;"],
      [2, "(\nx = 1;\n)"],
      [6, "SynthDef(\\a, {\n  Out.ar(0, 0)\n}).add;"],
      [9, "x.play"],
    ],
  );
});

test("chunks: multi-line strings and comments keep line numbers", () => {
  const src = 'a = "one\ntwo";\n/* x\ny */\nb = 2;';
  assert.deepStrictEqual(
    splitChunks(src).map((c) => c.startLine),
    [0, 4],
  );
});

test("chunks: unclosed bracket runs to the end", () => {
  assert.deepStrictEqual(
    splitChunks("f = {\n  1;\n\ng = 2;").map((c) => c.startLine),
    [0],
  );
});

const output = `ERROR: syntax error, unexpected INTEGER, expecting ')'
  in interpreted text
  line 3 char 7:

      1 2)
        ^
-----------------------------------
ERROR: Command line parse failed
ERROR: Variable 'undeclared' not defined.
  in interpreted text
  line 1 char 20:
`;

test("parse sclang errors", () => {
  assert.deepStrictEqual(parseCompileErrors(output), [
    { message: "syntax error, unexpected INTEGER, expecting ')'", line: 3, char: 7 },
    { message: "Variable 'undeclared' not defined.", line: 1, char: 20 },
  ]);
});

test("map errors to the offending token", () => {
  const chunk = { code: "Nope.new; undeclared + 1", startLine: 5 };
  assert.deepStrictEqual(
    toDocumentError(chunk, { message: "m", line: 1, char: 20 }),
    { message: "m", line: 5, startCol: 10, endCol: 20 },
  );
  assert.deepStrictEqual(
    toDocumentError(chunk, { message: "m", line: 1, char: 4 }),
    { message: "m", line: 5, startCol: 0, endCol: 4 },
  );
  // past the end of the line (unexpected end of file)
  assert.deepStrictEqual(
    toDocumentError({ code: 'x = "abc', startLine: 0 }, { message: "m", line: 1, char: 9 }),
    { message: "m", line: 0, startCol: 5, endCol: 8 },
  );
});

test("chunks: statements continued on the next line stay together", () => {
  const starts = (src: string) =>
    splitChunks(src).map((c) => [c.startLine, c.code.split("\n").length]);
  // trailing operator
  assert.deepStrictEqual(starts("x = 1 +\n  2;\ny = 3;"), [[0, 2], [2, 1]]);
  // trailing comma and dot
  assert.deepStrictEqual(starts("a = 1,\nb = 2;"), [[0, 2]]);
  assert.deepStrictEqual(starts("x.\n  play;"), [[0, 2]]);
  // next line starts with a method call, even after a comment
  assert.deepStrictEqual(starts("Pbind(\\dur, 1)\n// then\n  .play;\nz;"), [[0, 3], [3, 1]]);
  // unrelated lines stay apart
  assert.deepStrictEqual(starts("s.boot\nx.play"), [[0, 1], [1, 1]]);
});
