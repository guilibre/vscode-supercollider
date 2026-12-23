import * as vscode from "vscode";
import {
  ENV_VAR_RE,
  findEnvVar,
  normalizeEnvVarName,
  offsetsToPositions,
} from "./envVars";
import {
  analyzeVariables,
  renameProblem,
  unresolvedAt,
  variableAt,
  type Analysis,
  type Variable,
} from "./variables";

const FILES_GLOB = "**/*.{scd,sc}";
const EXCLUDE_GLOB = "**/node_modules/**";
const MAX_FILES = 2000;

interface Source {
  uri: vscode.Uri;
  text: string;
}

/**
 * Find references (Shift+F12), rename (F2) and highlighting for variables:
 * ~environment variables across open SuperCollider documents and the
 * workspace's .scd/.sc files, and other variables (locals, arguments, class
 * variables, interpreter variables) within their document, by scope.
 */
export function activateVariables(context: vscode.ExtensionContext): void {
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

  // --- other variables, analyzed per document version ---------------------
  let cached: { uri: string; version: number; analysis: Analysis } | null =
    null;
  const analysisOf = (document: vscode.TextDocument): Analysis => {
    const uri = document.uri.toString();
    if (cached?.uri !== uri || cached.version !== document.version) {
      const classFile = document.fileName.toLowerCase().endsWith(".sc");
      cached = {
        uri,
        version: document.version,
        analysis: analyzeVariables(document.getText(), classFile),
      };
    }
    return cached.analysis;
  };

  const variableAtPos = (
    document: vscode.TextDocument,
    position: vscode.Position,
  ): { analysis: Analysis; variable: Variable } | null => {
    const analysis = analysisOf(document);
    const variable = variableAt(analysis, document.offsetAt(position));
    return variable ? { analysis, variable } : null;
  };

  const rangeOf = (
    document: vscode.TextDocument,
    o: { start: number; end: number },
  ): vscode.Range =>
    new vscode.Range(document.positionAt(o.start), document.positionAt(o.end));

  // --- ~environment variables, across files -------------------------------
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
    async provideReferences(document, position, ctx, token) {
      const env = envVarAt(document, position);
      if (env) {
        const found = await occurrences(env.name, token);
        return found.map((o) => new vscode.Location(o.uri, o.range));
      }
      const v = variableAtPos(document, position)?.variable;
      if (!v) return undefined;
      return v.occurrences
        .filter((o) => ctx.includeDeclaration || o !== v.declaration)
        .map((o) => new vscode.Location(document.uri, rangeOf(document, o)));
    },
  };

  const rename: vscode.RenameProvider = {
    prepareRename(document, position) {
      const env = envVarAt(document, position);
      if (env) return { range: env.range, placeholder: env.name };
      const offset = document.offsetAt(position);
      const analysis = analysisOf(document);
      const v = variableAt(analysis, offset);
      if (v) {
        const o = v.occurrences.find((x) => offset >= x.start && offset <= x.end)!;
        return { range: rangeOf(document, o), placeholder: v.name };
      }
      const name = unresolvedAt(analysis, offset);
      if (name) {
        throw new Error(
          `Cannot rename "${name}": its declaration was not found in this file.`,
        );
      }
      throw new Error("Put the cursor on a variable to rename it.");
    },
    async provideRenameEdits(document, position, newName, token) {
      const env = envVarAt(document, position);
      if (env) {
        const name = normalizeEnvVarName(newName);
        if (!name) {
          throw new Error(
            `"${newName}" is not a valid environment variable name (~ followed by a lowercase letter).`,
          );
        }
        const edit = new vscode.WorkspaceEdit();
        for (const o of await occurrences(env.name, token)) {
          edit.replace(o.uri, o.range, name);
        }
        return edit;
      }
      const found = variableAtPos(document, position);
      if (!found) return undefined;
      const name = newName.trim();
      const problem = renameProblem(found.analysis, found.variable, name);
      if (problem) throw new Error(problem);
      const edit = new vscode.WorkspaceEdit();
      for (const o of found.variable.occurrences) {
        edit.replace(document.uri, rangeOf(document, o), name);
      }
      return edit;
    },
  };

  const highlights: vscode.DocumentHighlightProvider = {
    provideDocumentHighlights(document, position) {
      const { Read, Write } = vscode.DocumentHighlightKind;
      const env = envVarAt(document, position);
      if (env) {
        const text = document.getText();
        return findEnvVar(text, env.name).map((o) => {
          // `~x = ...` (but not `~x == ...`) is a write.
          const after = text.slice(o.end).match(/^\s*(=+)/);
          const kind = after && after[1] === "=" ? Write : Read;
          return new vscode.DocumentHighlight(rangeOf(document, o), kind);
        });
      }
      const v = variableAtPos(document, position)?.variable;
      if (!v) return undefined;
      return v.occurrences.map(
        (o) => new vscode.DocumentHighlight(rangeOf(document, o), o.write ? Write : Read),
      );
    },
  };

  const selector = "supercollider";
  context.subscriptions.push(
    vscode.languages.registerReferenceProvider(selector, references),
    vscode.languages.registerRenameProvider(selector, rename),
    vscode.languages.registerDocumentHighlightProvider(selector, highlights),
  );
}
