import * as vscode from "vscode";
import {
  ENV_VAR_RE,
  findEnvVar,
  normalizeEnvVarName,
  offsetsToPositions,
} from "./envVars";

const FILES_GLOB = "**/*.{scd,sc}";
const EXCLUDE_GLOB = "**/node_modules/**";
const MAX_FILES = 2000;

interface Source {
  uri: vscode.Uri;
  text: string;
}

/**
 * Find references (Shift+F12), rename (F2) and highlighting for ~environment
 * variables, across open SuperCollider documents and the workspace's .scd/.sc
 * files.
 */
export function activateEnvVars(context: vscode.ExtensionContext): void {
  /** The ~variable token at a position (not inside a string or comment). */
  const envVarAt = (
    document: vscode.TextDocument,
    position: vscode.Position,
  ): { name: string; range: vscode.Range } | null => {
    const range = document.getWordRangeAtPosition(position, ENV_VAR_RE);
    if (!range) return null;
    const name = document.getText(range);
    const offset = document.offsetAt(range.start);
    const isToken = findEnvVar(document.getText(), name).some(
      (o) => o.start === offset,
    );
    return isToken ? { name, range } : null;
  };

  /** Open SuperCollider documents first (unsaved edits win), then files on disk. */
  const sources = async (token: vscode.CancellationToken): Promise<Source[]> => {
    const open = vscode.workspace.textDocuments.filter(
      (d) => d.languageId === "supercollider",
    );
    const result: Source[] = open.map((d) => ({ uri: d.uri, text: d.getText() }));
    const seen = new Set(open.map((d) => d.uri.toString()));
    const files = await vscode.workspace.findFiles(
      FILES_GLOB,
      EXCLUDE_GLOB,
      MAX_FILES,
      token,
    );
    const decoder = new TextDecoder("utf-8");
    for (const uri of files) {
      if (token.isCancellationRequested) break;
      if (seen.has(uri.toString())) continue;
      try {
        result.push({ uri, text: decoder.decode(await vscode.workspace.fs.readFile(uri)) });
      } catch {
        // unreadable file: skip
      }
    }
    return result;
  };

  /** Every occurrence of `name`, as ranges per document. */
  const occurrences = async (
    name: string,
    token: vscode.CancellationToken,
  ): Promise<{ uri: vscode.Uri; range: vscode.Range }[]> => {
    const out: { uri: vscode.Uri; range: vscode.Range }[] = [];
    for (const src of await sources(token)) {
      const found = findEnvVar(src.text, name);
      if (found.length === 0) continue;
      const pos = offsetsToPositions(
        src.text,
        found.flatMap((o) => [o.start, o.end]),
      );
      for (let i = 0; i < found.length; i++) {
        const a = pos[2 * i]!;
        const b = pos[2 * i + 1]!;
        out.push({
          uri: src.uri,
          range: new vscode.Range(a.line, a.character, b.line, b.character),
        });
      }
    }
    return out;
  };

  const references: vscode.ReferenceProvider = {
    async provideReferences(document, position, _ctx, token) {
      const v = envVarAt(document, position);
      if (!v) return undefined;
      const found = await occurrences(v.name, token);
      return found.map((o) => new vscode.Location(o.uri, o.range));
    },
  };

  const rename: vscode.RenameProvider = {
    prepareRename(document, position) {
      const v = envVarAt(document, position);
      if (!v) throw new Error("Only ~environment variables can be renamed.");
      return { range: v.range, placeholder: v.name };
    },
    async provideRenameEdits(document, position, newName, token) {
      const v = envVarAt(document, position);
      if (!v) return undefined;
      const name = normalizeEnvVarName(newName);
      if (!name) {
        throw new Error(
          `"${newName}" is not a valid environment variable name (~ followed by a lowercase letter).`,
        );
      }
      const edit = new vscode.WorkspaceEdit();
      for (const o of await occurrences(v.name, token)) {
        edit.replace(o.uri, o.range, name);
      }
      return edit;
    },
  };

  const highlights: vscode.DocumentHighlightProvider = {
    provideDocumentHighlights(document, position) {
      const v = envVarAt(document, position);
      if (!v) return undefined;
      const text = document.getText();
      return findEnvVar(text, v.name).map((o) => {
        // `~x = ...` (but not `~x == ...`) is a write.
        const after = text.slice(o.end).match(/^\s*(=+)/);
        const kind =
          after && after[1] === "="
            ? vscode.DocumentHighlightKind.Write
            : vscode.DocumentHighlightKind.Read;
        return new vscode.DocumentHighlight(
          new vscode.Range(document.positionAt(o.start), document.positionAt(o.end)),
          kind,
        );
      });
    },
  };

  const selector = "supercollider";
  context.subscriptions.push(
    vscode.languages.registerReferenceProvider(selector, references),
    vscode.languages.registerRenameProvider(selector, rename),
    vscode.languages.registerDocumentHighlightProvider(selector, highlights),
  );
}
