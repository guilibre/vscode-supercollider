import * as vscode from "vscode";
import {
  compileCheckCode,
  parseCompileErrors,
  splitChunks,
  toDocumentError,
  type Chunk,
} from "./diagnostics";
import type { Sclang } from "./sclang";

const DELAY_MS = 600;

interface PendingCheck {
  uri: vscode.Uri;
  version: number;
  chunks: Chunk[];
  received: number;
  diagnostics: vscode.Diagnostic[];
}

/**
 * Underlines syntax errors, undefined classes and undefined variables in
 * scripts, using the running sclang to compile (not run) the code.
 * Class files (.sc) are skipped: sclang cannot compile class definitions as
 * interpreted text.
 */
export function activateDiagnostics(
  context: vscode.ExtensionContext,
  sclang: Sclang,
): void {
  const collection = vscode.languages.createDiagnosticCollection("supercollider");
  const timers = new Map<string, NodeJS.Timeout>();
  const pending = new Map<string, PendingCheck>(); // by tag
  let counter = 0;

  const enabled = (): boolean =>
    vscode.workspace.getConfiguration("supercollider").get<boolean>("diagnostics", true);

  const applies = (doc: vscode.TextDocument): boolean =>
    doc.languageId === "supercollider" && !doc.fileName.endsWith(".sc");

  const check = (doc: vscode.TextDocument): void => {
    if (!enabled() || !applies(doc) || sclang.state !== "ready") return;
    const chunks = splitChunks(doc.getText());
    if (chunks.length === 0) {
      collection.delete(doc.uri);
      return;
    }
    // Drop older checks of the same document.
    for (const [tag, p] of pending) {
      if (p.uri.toString() === doc.uri.toString()) pending.delete(tag);
    }
    const tag = `diag${++counter}`;
    pending.set(tag, { uri: doc.uri, version: doc.version, chunks, received: 0, diagnostics: [] });
    sclang.evaluate(compileCheckCode(chunks, tag), true);
  };

  const schedule = (doc: vscode.TextDocument): void => {
    if (!applies(doc)) return;
    const key = doc.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        check(doc);
      }, DELAY_MS),
    );
  };

  sclang.on("capture", (fullTag, text) => {
    const m = /^(diag\d+)-(\d+)$/.exec(fullTag);
    if (!m) return;
    const p = pending.get(m[1]!);
    const chunk = p?.chunks[Number(m[2])];
    if (!p || !chunk) return;
    for (const err of parseCompileErrors(text)) {
      const e = toDocumentError(chunk, err);
      const d = new vscode.Diagnostic(
        new vscode.Range(e.line, e.startCol, e.line, e.endCol),
        e.message,
        vscode.DiagnosticSeverity.Error,
      );
      d.source = "sclang";
      p.diagnostics.push(d);
    }
    if (++p.received < p.chunks.length) return;
    pending.delete(m[1]!);
    const doc = vscode.workspace.textDocuments.find(
      (d) => d.uri.toString() === p.uri.toString(),
    );
    // Results for an older version would point at the wrong places.
    if (doc && doc.version === p.version) collection.set(p.uri, p.diagnostics);
  });

  sclang.on("state", (state) => {
    if (state === "ready") vscode.workspace.textDocuments.forEach(schedule);
    else if (state === "stopped") {
      pending.clear();
      collection.clear();
    }
  });

  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument((e) => schedule(e.document)),
    vscode.workspace.onDidSaveTextDocument(schedule),
    vscode.workspace.onDidCloseTextDocument((doc) => collection.delete(doc.uri)),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration("supercollider.diagnostics")) return;
      if (enabled()) vscode.workspace.textDocuments.forEach(schedule);
      else collection.clear();
    }),
    { dispose: () => timers.forEach((t) => clearTimeout(t)) },
  );
}
