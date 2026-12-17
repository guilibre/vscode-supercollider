import test from "node:test";
import assert from "node:assert";
import { getSymbols, type ScSymbol } from "../src/symbols";

type View = string | [string, View[]];

// Compact view: "kind name detail" with children nested.
const view = (syms: ScSymbol[]): View[] =>
  syms.map((s): View => {
    const label = [s.kind, s.name, s.detail].filter(Boolean).join(" ");
    return s.children.length ? [label, view(s.children)] : label;
  });

test("class file", () => {
  const src = `
MyClass : Object {
    classvar <>default, count = 0;
    var <name, <>freq;
    const max = 10;

    *new { |name, freq = 440|
        ^super.new.init(name, freq);
    }

    init { arg aName, aFreq;
        var tmp = { |x| x };
        name = aName;
    }

    + { |that| ^this.freq + that.freq }

    play { ^nil }
}

+ String {
    shout { |...args| ^this.toUpper }
}
`;
  assert.deepStrictEqual(view(getSymbols(src)), [
    [
      "class MyClass : Object",
      [
        "field default classvar",
        "field count classvar",
        "field name var",
        "field freq var",
        "constant max const",
        "classMethod *new (name, freq)",
        "method init (aName, aFreq)",
        "method + (that)",
        "method play",
      ],
    ],
    ["extension + String", ["method shout (...args)"]],
  ]);
});

test("script", () => {
  const src = `
(
SynthDef(\\pad, { |out = 0|
    var sig = Saw.ar;
    Out.ar(out, sig);
}).add;
~bus = Bus.audio(s, 2);
~fx = { |x| ~inner = 1; x };
)
Pdef('melody', Pbind()).play;
Ndef(\\drone).fadeTime = 2;
`;
  assert.deepStrictEqual(view(getSymbols(src)), [
    "definition pad SynthDef",
    "variable ~bus",
    "variable ~fx",
    "definition melody Pdef",
    "definition drone Ndef",
  ]);
});

test("ranges point at the source", () => {
  const src = "~a = 1;\nFoo {\n    bar { }\n}\n";
  const [a, foo] = getSymbols(src);
  assert.strictEqual(src.slice(a.start, a.end), "~a = 1;");
  assert.strictEqual(src.slice(foo.start, foo.end), "Foo {\n    bar { }\n}");
  const bar = foo.children[0];
  assert.strictEqual(src.slice(bar.selStart, bar.selEnd), "bar");
});
