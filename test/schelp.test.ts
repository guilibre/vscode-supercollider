import test from "node:test";
import assert from "node:assert";
import * as path from "path";
import { helpFileFor, parseSchelp } from "../src/schelp";

const SAMPLE = `class:: SinOsc
summary:: Interpolating sine wavetable oscillator.
categories:: UGens>Generators>Deterministic

description::

Generates a sine wave. See link::Classes/Osc:: for the general case.

strong::This paragraph:: is not part of the summary.

classmethods::

method::ar, kr

argument::freq
Frequency in code::Hertz::.

argument::phase
Phase in radians.
note::Keep within +-8pi.::

method::new
copymethod:: Object *new
`;

test("parseSchelp reads the summary and only the description's first paragraph", () => {
  const doc = parseSchelp(SAMPLE);
  assert.strictEqual(doc.summary, "Interpolating sine wavetable oscillator.");
  assert.strictEqual(
    doc.description,
    "Generates a sine wave. See Osc for the general case.",
  );
});

test("parseSchelp indexes every alias of a method:: line", () => {
  const doc = parseSchelp(SAMPLE);
  const ar = doc.methods.get("ar");
  const kr = doc.methods.get("kr");
  assert.ok(ar);
  assert.strictEqual(ar, kr); // same doc object for both aliases
  assert.strictEqual(ar!.args.get("freq"), "Frequency in `Hertz`.");
  assert.strictEqual(ar!.args.get("phase"), "Phase in radians.");
});

test("parseSchelp does not crash on copymethod:: and invents no content for it", () => {
  const doc = parseSchelp(SAMPLE);
  const newDoc = doc.methods.get("new");
  assert.strictEqual(newDoc?.discussion, "");
  assert.strictEqual(newDoc?.args.size, 0);
});

test("helpFileFor finds HelpSource/Classes as a sibling of SCClassLibrary", () => {
  const file = path.join(
    "opt",
    "SuperCollider",
    "SCClassLibrary",
    "Common",
    "Audio",
    "UGen.sc",
  );
  const result = helpFileFor(file, "SinOsc");
  assert.strictEqual(
    result,
    path.join("opt", "SuperCollider", "HelpSource", "Classes", "SinOsc.schelp"),
  );
});

test("helpFileFor returns null when SCClassLibrary is not an ancestor", () => {
  const file = path.join("opt", "SuperCollider", "Other", "UGen.sc");
  assert.strictEqual(helpFileFor(file, "SinOsc"), null);
});
