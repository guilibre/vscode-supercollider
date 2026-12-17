import test from "node:test";
import assert from "node:assert";
import { OutputFilter } from "../src/sclang";
import { parseStatus } from "../src/serverStatus";

// Collapses segments into { output, messages } for compact assertions.
function run(f: OutputFilter, chunk: string) {
  const segs = f.push(chunk);
  return {
    output: segs.filter((s) => s.type === "output").map((s) => s.text).join(""),
    messages: segs.filter((s) => s.type === "message").map((s) => s.text),
  };
}

test("filter separates marker lines from output", () => {
  const f = new OutputFilter();
  assert.deepStrictEqual(run(f, "hello\n@@vscode status 1\r\nworld\n"), {
    output: "hello\nworld\n",
    messages: ["status 1"],
  });
});

test("filter keeps the order of output and messages", () => {
  const f = new OutputFilter();
  assert.deepStrictEqual(f.push("a\n@@vscode m\nb\n"), [
    { type: "output", text: "a\n" },
    { type: "message", text: "m" },
    { type: "output", text: "b\n" },
  ]);
});

test("filter handles marker lines split across chunks", () => {
  const f = new OutputFilter();
  assert.deepStrictEqual(run(f, "a\n@@vs"), { output: "a\n", messages: [] });
  assert.deepStrictEqual(run(f, "code status"), { output: "", messages: [] });
  assert.deepStrictEqual(run(f, " 0\nb"), { output: "b", messages: ["status 0"] });
});

test("filter does not delay normal partial lines", () => {
  const f = new OutputFilter();
  assert.deepStrictEqual(run(f, "-> 4"), { output: "-> 4", messages: [] });
  assert.deepStrictEqual(run(f, "2\n"), { output: "2\n", messages: [] });
});

test("parseStatus", () => {
  assert.deepStrictEqual(parseStatus("status 1 3.2 7.5 12 2 3 40"), {
    running: true,
    avgCPU: 3.2,
    peakCPU: 7.5,
    ugens: 12,
    synths: 2,
    groups: 3,
    synthDefs: 40,
  });
  assert.strictEqual(parseStatus("status 0 0 0 0 0 0 0")!.running, false);
  assert.strictEqual(parseStatus("other 1 2"), null);
  assert.strictEqual(parseStatus("status 1 x 0 0 0 0 0"), null);
});
