import * as vscode from "vscode";
import { format, type FormatOptions } from "./formatter";
import { activateDiagnostics } from "./diagnosticsProvider";
import { activateEnvVars } from "./envVarsProvider";
import { activateInteractive } from "./interactive";
import { activateLanguageFeatures } from "./languageFeatures";
import type { Sclang } from "./sclang";
import { getSymbols, type ScSymbol, type SymbolKind } from "./symbols";

const SYMBOL_KINDS: Record<SymbolKind, vscode.SymbolKind> = {
  class: vscode.SymbolKind.Class,
  extension: vscode.SymbolKind.Namespace,
  method: vscode.SymbolKind.Method,
  classMethod: vscode.SymbolKind.Method,
  field: vscode.SymbolKind.Field,
  constant: vscode.SymbolKind.Constant,
  definition: vscode.SymbolKind.Function,
  variable: vscode.SymbolKind.Variable,
};

function toDocumentSymbol(
  document: vscode.TextDocument,
  sym: ScSymbol,
): vscode.DocumentSymbol {
  const range = (a: number, b: number): vscode.Range =>
    new vscode.Range(document.positionAt(a), document.positionAt(b));
  const ds = new vscode.DocumentSymbol(
    sym.name,
    sym.detail,
    SYMBOL_KINDS[sym.kind],
    range(sym.start, sym.end),
    range(sym.selStart, sym.selEnd),
  );
  ds.children = sym.children.map((c) => toDocumentSymbol(document, c));
  return ds;
}

const TERMINAL_NAME = "SuperCollider";
let activeTerminal: vscode.Terminal | null = null;

function getTerminal(): vscode.Terminal {
  if (!activeTerminal) {
    activeTerminal = vscode.window.createTerminal(TERMINAL_NAME);
  }
  return activeTerminal;
}

function disposeTerminal(): void {
  if (activeTerminal) {
    const t = activeTerminal;
    activeTerminal = null;
    t.dispose();
  }
}

function quote(path: string): string {
  // Works for bash, zsh, cmd and PowerShell when the path has no double quotes.
  return `"${path.replace(/"/g, '\\"')}"`;
}

function getSclangCmd(): string | null {
  const cmd = vscode.workspace
    .getConfiguration("supercollider")
    .get<string | null>("sclangCmd");
  return typeof cmd === "string" && cmd.trim() !== "" ? cmd.trim() : null;
}

async function execInTerminal(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage("SuperCollider: no active editor.");
    return;
  }
  const sclang = getSclangCmd();
  if (!sclang) {
    const choice = await vscode.window.showErrorMessage(
      'SuperCollider: "supercollider.sclangCmd" is not set.',
      "Open Settings",
    );
    if (choice === "Open Settings") {
      vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "supercollider.sclangCmd",
      );
    }
    return;
  }
  await editor.document.save();

  const terminal = getTerminal();
  terminal.show(true);
  vscode.commands.executeCommand("workbench.action.terminal.scrollToBottom");
  // Quote the executable only if it looks like a bare path with spaces.
  const exe =
    /\s/.test(sclang) && !/["']/.test(sclang) ? quote(sclang) : sclang;
  const prefix =
    vscode.env.shell &&
    /powershell|pwsh/i.test(vscode.env.shell) &&
    exe.startsWith('"')
      ? "& "
      : "";
  terminal.sendText(`${prefix}${exe} ${quote(editor.document.fileName)}`, true);
}

function formattingOptions(options: vscode.FormattingOptions): FormatOptions {
  const cfg = vscode.workspace.getConfiguration("supercollider.format");
  return {
    indent: options.insertSpaces ? " ".repeat(options.tabSize) : "\t",
    spacing: cfg.get<boolean>("spacing", true),
  };
}

function fullRange(document: vscode.TextDocument): vscode.Range {
  return new vscode.Range(0, 0, document.lineCount, 0);
}

let sclang: Sclang | null = null;

export function activate(context: vscode.ExtensionContext): void {
  sclang = activateInteractive(context);
  activateLanguageFeatures(context, sclang);
  activateDiagnostics(context, sclang);
  activateEnvVars(context);
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "supercollider.execInTerminal",
      execInTerminal,
    ),
    vscode.commands.registerCommand(
      "supercollider.killTerminal",
      disposeTerminal,
    ),
    vscode.window.onDidCloseTerminal((terminal) => {
      if (terminal === activeTerminal) {
        activeTerminal = null;
      }
    }),
    vscode.languages.registerDocumentSymbolProvider("supercollider", {
      provideDocumentSymbols(document) {
        return getSymbols(document.getText()).map((s) =>
          toDocumentSymbol(document, s),
        );
      },
    }),
    vscode.languages.registerDocumentFormattingEditProvider("supercollider", {
      provideDocumentFormattingEdits(document, options) {
        const text = document.getText();
        const out = format(text, formattingOptions(options));
        return out === text
          ? []
          : [vscode.TextEdit.replace(fullRange(document), out)];
      },
    }),
    vscode.languages.registerDocumentRangeFormattingEditProvider(
      "supercollider",
      {
        provideDocumentRangeFormattingEdits(document, range, options) {
          // Format whole lines; indentation depends on the context before the range,
          // so format the whole document and only take the lines in the range.
          const start = range.start.line;
          const end =
            range.end.character === 0 && range.end.line > start
              ? range.end.line - 1
              : range.end.line;
          const formatted = format(
            document.getText(),
            formattingOptions(options),
          ).split(/\r?\n/);
          if (formatted.length !== document.lineCount) {
            return [];
          }
          const edits: vscode.TextEdit[] = [];
          for (let i = start; i <= end; i++) {
            const line = document.lineAt(i);
            const text = formatted[i] ?? line.text;
            if (line.text !== text) {
              edits.push(vscode.TextEdit.replace(line.range, text));
            }
          }
          return edits;
        },
      },
    ),
  );
}

export function deactivate(): Promise<void> | undefined {
  disposeTerminal();
  // Returning the promise lets VS Code wait for sclang to quit its servers.
  return sclang?.stop();
}
