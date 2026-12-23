import assert from "node:assert";
import test from "node:test";
import {
  analyzeVariables,
  renameProblem,
  variableAt,
  type Variable,
} from "../src/variables";

/**
 * The variable at the first "§" marker (removed from the source), with its
 * occurrences as [text, write] and the cleaned source.
 */
function at(marked: string, classFile = false) {
  const offset = marked.indexOf("§");
  const src = marked.slice(0, offset) + marked.slice(offset + 1);
  const analysis = analyzeVariables(src, classFile);
  const v = variableAt(analysis, offset);
  return { src, analysis, v };
}

/** Line:column of each occurrence, to check which uses were found. */
function where(src: string, v: Variable | null): string[] {
  if (!v) return [];
  return v.occurrences.map((o) => {
    const before = src.slice(0, o.start);
    const line = before.split("\n").length - 1;
    const col = o.start - (before.lastIndexOf("\n") + 1);
    return `${line}:${col}${o.write ? "w" : ""}`;
  });
}

test("local var in a region: declaration, writes and reads", () => {
  const { src, v } = at("(\nvar §sig = 1;\nsig = sig * 2;\nsig.postln;\n)");
  assert.strictEqual(v?.kind, "local");
  assert.deepStrictEqual(where(src, v), ["1:4w", "2:0w", "2:6", "3:0"]);
});

test("function arguments with pipes and with arg", () => {
  const pipes = at("f = { |fr§eq = 440, amp| SinOsc.ar(freq) * amp };");
  assert.strictEqual(pipes.v?.kind, "argument");
  assert.deepStrictEqual(where(pipes.src, pipes.v), ["0:7w", "0:34"]);

  const arg = at("f = { arg a§mp = 0.1, ...rest; amp * rest.size };");
  assert.deepStrictEqual(where(arg.src, arg.v), ["0:10w", "0:30"]);
  const rest = at("f = { arg amp = 0.1, ...rest; amp * re§st.size };");
  assert.deepStrictEqual(where(rest.src, rest.v), ["0:24w", "0:36"]);
});

test("references in default values and nested functions", () => {
  const { src, v } = at("(\nvar §n = 3, m = n + 1;\nn.do { |i| (i + n).postln };\n)");
  assert.deepStrictEqual(where(src, v), ["1:4w", "1:15", "2:0", "2:16"]);
});

test("shadowing: an inner declaration is a different variable", () => {
  const src = "(\nvar x = 1;\nf = { |x| x + 1 };\nx.postln;\n)";
  const outer = at(src.replace("x.postln", "§x.postln"));
  assert.deepStrictEqual(where(outer.src, outer.v), ["1:4w", "3:0"]);
  const inner = at(src.replace("x + 1", "§x + 1"));
  assert.deepStrictEqual(where(inner.src, inner.v), ["2:7w", "2:10"]);
});

test("method names, keyword arguments, symbols and strings are not uses", () => {
  const { src, v } = at(
    '(\nvar §freq = 1;\nx.freq; freq(1); Synth(\\a, [freq: freq, \\freq, 1]); "freq";\n)',
  );
  assert.deepStrictEqual(where(src, v), ["1:4w", "2:34"]);
});

test("each region and loose statement is its own scope", () => {
  const src = "(\nvar a = 1;\na;\n)\n(\nvar a = 2;\na;\n)\nvar a = 3; a;";
  const first = at(src.replace("a;\n)\n(", "§a;\n)\n("));
  assert.deepStrictEqual(where(first.src, first.v), ["1:4w", "2:0"]);
  const last = at(src.replace("3; a;", "3; §a;"));
  assert.deepStrictEqual(where(last.src, last.v), ["8:4w", "8:11"]);
});

test("interpreter variables are shared by the whole script", () => {
  const { src, v } = at("§x = 1;\n(\nx.postln;\n)\nf = { x };");
  assert.strictEqual(v?.kind, "interpreter");
  assert.deepStrictEqual(where(src, v), ["0:0w", "2:0", "4:6"]);
  // A local declaration hides it.
  const local = at("x = 1;\n(\nvar x; §x;\n)");
  assert.strictEqual(local.v?.kind, "local");
});

test("undeclared longer names are not variables", () => {
  assert.strictEqual(at("§foo = 1;").v, null);
});

test("class files: instance vars, classvars, consts and method args", () => {
  const cls = [
    "Foo : Object {",
    "  var <>freq, <amp;",
    "  classvar count = 0;",
    "  *new { |freq| ^super.new.init(freq) }",
    "  init { |f| freq = f; count = count + 1 }",
    "  freq2 { ^freq * 2 }",
    "}",
  ].join("\n");
  const inst = at(cls.replace("^freq * 2", "^§freq * 2"), true);
  assert.strictEqual(inst.v?.kind, "instance");
  assert.deepStrictEqual(where(inst.src, inst.v), ["1:8w", "4:13w", "5:11"]);
  const arg = at(cls.replace("init(freq)", "init(§freq)"), true);
  assert.strictEqual(arg.v?.kind, "argument");
  assert.deepStrictEqual(where(arg.src, arg.v), ["3:10w", "3:32"]);
  const cv = at(cls.replace("classvar count", "classvar §count"), true);
  assert.strictEqual(cv.v?.kind, "classvar");
  assert.strictEqual(cv.v?.occurrences.length, 3);
  // No interpreter variables in class files.
  assert.strictEqual(at("Foo { bar { ^x } }".replace("^x", "^§x"), true).v, null);
});

test("rename conflicts", () => {
  const src = "(\nvar a = 1, b = 2;\nf = { |c| a + c };\ng = { |d| var e; a };\n)";
  const problem = (marker: string, name: string): string | null => {
    const { analysis, v } = at(src.replace(marker, "§" + marker.slice(0)));
    assert.ok(v, `no variable at ${marker}`);
    return renameProblem(analysis, v, name);
  };
  assert.strictEqual(problem("a = 1", "freq"), null);
  assert.match(problem("a = 1", "b") ?? "", /same scope/);
  // An inner `c` would hide the renamed `a` inside f.
  assert.match(problem("a = 1", "c") ?? "", /inner scope/);
  // Renaming c to a would make f's use of the outer a refer to c.
  assert.match(problem("c| a", "a") ?? "", /would refer to it/);
  assert.match(problem("a = 1", "Foo") ?? "", /not a valid/);
  assert.match(problem("a = 1", "this") ?? "", /not a valid/);
});

test("renaming interpreter variables", () => {
  const { analysis, v } = at("§x = 1; y = 2;\n(\nvar z; x + z;\n)");
  assert.ok(v);
  assert.match(renameProblem(analysis, v, "foo") ?? "", /single letter/);
  assert.match(renameProblem(analysis, v, "y") ?? "", /same scope/);
  assert.match(renameProblem(analysis, v, "z") ?? "", /inner scope/);
  assert.strictEqual(renameProblem(analysis, v, "w"), null);
});

test("a function in a default value does not end the declaration", () => {
  const { src, v } = at("(\nvar a = ({ |i| i } ! 2), §b = [];\nb.postln;\n)");
  assert.strictEqual(v?.kind, "local");
  assert.deepStrictEqual(where(src, v), ["1:25w", "2:0"]);
});

test("a call whose { is on the next line is not a variable", () => {
  const { analysis } = at("(\nvar i = 0;\nwhile\n{ i < 3 } { §i = i + 1 };\n)");
  assert.ok(!analysis.references.some((r) => r.name === "while"));
  // A bare variable before a region is still a variable.
  assert.strictEqual(at("§x\n(\n1\n)").v?.kind, "interpreter");
});

test("...rest without a comma before it", () => {
  const { src, v } = at("f = { |id ...ar§gs| args.size };");
  assert.strictEqual(v?.kind, "argument");
  assert.deepStrictEqual(where(src, v), ["0:13w", "0:19"]);
});
