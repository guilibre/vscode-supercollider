import test from "node:test";
import assert from "node:assert";
import {
  completionContext,
  signatureContext,
} from "../src/completionContext";
import { ClassLibrary, formatArgs } from "../src/introspection";

test("completion: class methods after Class.", () => {
  assert.deepStrictEqual(completionContext("x = SinOsc."), {
    kind: "classMethod",
    className: "SinOsc",
    partial: "",
  });
  assert.deepStrictEqual(completionContext("SinOsc.a"), {
    kind: "classMethod",
    className: "SinOsc",
    partial: "a",
  });
});

test("completion: instance methods, with literal receivers", () => {
  assert.deepStrictEqual(completionContext("x.pl"), {
    kind: "instanceMethod",
    className: null,
    partial: "pl",
  });
  assert.deepStrictEqual(completionContext('"abc".'), {
    kind: "instanceMethod",
    className: "String",
    partial: "",
  });
  assert.deepStrictEqual(completionContext("3."), {
    kind: "instanceMethod",
    className: "Integer",
    partial: "",
  });
  assert.deepStrictEqual(completionContext("\\sym.as"), {
    kind: "instanceMethod",
    className: "Symbol",
    partial: "as",
  });
  assert.deepStrictEqual(completionContext("SinOsc.ar(440)."), {
    kind: "instanceMethod",
    className: "SinOsc",
    partial: "",
  });
});

test("completion: class names", () => {
  assert.deepStrictEqual(completionContext("x = Sin"), {
    kind: "class",
    partial: "Sin",
  });
  assert.strictEqual(completionContext("x = Sin "), null);
});

test("completion: nothing inside comments and strings", () => {
  assert.strictEqual(completionContext("// SinOsc."), null);
  assert.strictEqual(completionContext('"SinOsc.'), null);
  assert.strictEqual(completionContext("/* SinOsc."), null);
  assert.strictEqual(completionContext("'abc\\'"), null);
});

test("signature: class method call", () => {
  assert.deepStrictEqual(signatureContext("SinOsc.ar("), {
    kind: "classMethod",
    className: "SinOsc",
    methodName: "ar",
    argIndex: 0,
    keyword: null,
  });
  assert.deepStrictEqual(
    signatureContext("SinOsc.ar(440, [1, 2], Saw.ar(3), "),
    {
      kind: "classMethod",
      className: "SinOsc",
      methodName: "ar",
      argIndex: 3,
      keyword: null,
    },
  );
});

test("signature: keyword argument", () => {
  assert.deepStrictEqual(signatureContext("SinOsc.ar(440, mul: 0."), {
    kind: "classMethod",
    className: "SinOsc",
    methodName: "ar",
    argIndex: 1,
    keyword: "mul",
  });
});

test("signature: Class( means Class.new(", () => {
  assert.deepStrictEqual(signatureContext("Pbind(\\dur, "), {
    kind: "classMethod",
    className: "Pbind",
    methodName: "new",
    argIndex: 1,
    keyword: null,
  });
});

test("signature: instance and function-call syntax", () => {
  assert.deepStrictEqual(signatureContext("x.play("), {
    kind: "instanceMethod",
    className: null,
    methodName: "play",
    argIndex: 0,
    keyword: null,
  });
  assert.deepStrictEqual(signatureContext("max(a, "), {
    kind: "instanceMethod",
    className: null,
    methodName: "max",
    argIndex: 0,
    keyword: null,
  });
  assert.strictEqual(signatureContext("max(a"), null);
  assert.strictEqual(signatureContext("if (x, "), null);
});

test("signature: innermost call, not inside functions", () => {
  assert.strictEqual(
    signatureContext("SinOsc.ar(Saw.ar(1), ")!.methodName,
    "ar",
  );
  assert.strictEqual(signatureContext("SinOsc.ar(Saw.ar(")!.className, "Saw");
  assert.strictEqual(signatureContext("Routine({ x"), null);
  assert.strictEqual(signatureContext("SinOsc.ar(440)"), null);
});

const lib = new ClassLibrary({
  version: "test",
  classes: [
    {
      n: "Object",
      s: "",
      cm: [{ n: "new", p: 0, a: [] }],
      im: [
        { n: "play", p: 0, a: [] },
        { n: "postln", p: 0, a: [] },
      ],
    },
    {
      n: "UGen",
      s: "Object",
      cm: [],
      im: [
        {
          n: "range",
          p: 2,
          a: [
            ["lo", "0.0"],
            ["hi", "1.0"],
          ],
        },
      ],
    },
    {
      n: "SinOsc",
      s: "UGen",
      cm: [
        {
          n: "ar",
          p: 4,
          a: [
            ["freq", "440.0"],
            ["phase", "0.0"],
            ["mul", "1.0"],
            ["add", "0.0"],
          ],
        },
      ],
      im: [],
    },
    {
      n: "Pbind",
      s: "Object",
      cm: [
        {
          n: "new",
          p: 0,
          a: [
            ["pairs", "[]"],
            ["kwargs", "[]"],
          ],
          v: 1,
        },
      ],
      im: [{ n: "play", p: 1, a: [["clock", "nil"]] }],
    },
  ],
});

test("library: inheritance", () => {
  assert.deepStrictEqual(
    lib.ancestry("SinOsc").map((c) => c.name),
    ["SinOsc", "UGen", "Object"],
  );
  assert.strictEqual(lib.findClassMethod("SinOsc", "new")!.owner, "Object");
  assert.strictEqual(lib.findInstanceMethod("SinOsc", "range")!.owner, "UGen");
  assert.deepStrictEqual(
    lib.classMethods("SinOsc").map((m) => m.name),
    ["ar", "new"],
  );
  assert.strictEqual(lib.findInstanceMethod("Pbind", "play")!.owner, "Pbind");
  assert.deepStrictEqual(
    lib.instanceMethodsNamed("play").map((m) => m.owner),
    ["Object", "Pbind"],
  );
});

test("library: argument formatting", () => {
  assert.strictEqual(
    formatArgs(lib.findClassMethod("SinOsc", "ar")!),
    "freq: 440.0, phase: 0.0, mul: 1.0, add: 0.0",
  );
  assert.strictEqual(
    formatArgs(lib.findClassMethod("Pbind", "new")!),
    "...pairs, kwargs",
  );
  assert.strictEqual(
    formatArgs(lib.findInstanceMethod("Pbind", "play")!),
    "clock",
  );
});

test("types: variables assigned from constructors and literals", () => {
  const cls = (src: string) => {
    const c = completionContext(src);
    return c && c.kind === "instanceMethod" ? c.className : "n/a";
  };
  assert.strictEqual(cls("var sig = SinOsc.ar(440);\nsig."), "SinOsc");
  assert.strictEqual(cls("~p = Pbind(\\dur, 1);\n~p."), "Pbind");
  assert.strictEqual(cls("var a = 1, s = \"x\";\ns."), "String");
  assert.strictEqual(cls("x = [1, 2]; x."), "Array");
  assert.strictEqual(cls("f = { |a| a }; f."), "Function");
  assert.strictEqual(cls("b = Buffer.alloc(s, 1); b."), null); // alloc: not a known constructor
  assert.strictEqual(cls("e = Env.new.range; e."), null); // chained call: unknown
  assert.strictEqual(cls("x = SinOsc.ar; x = 3; x."), "Integer"); // last assignment wins
  assert.strictEqual(cls("a = SinOsc.ar; b = a; b."), "SinOsc"); // follows variables
  assert.strictEqual(cls("x[0]."), null);
  assert.strictEqual(cls("unknown."), null);
});

test("types: signature help uses inferred receivers", () => {
  const s = signatureContext("var sig = Saw.ar(1);\nsig.range(");
  assert.deepStrictEqual(s, {
    kind: "instanceMethod", className: "Saw", methodName: "range", argIndex: 0, keyword: null,
  });
});
