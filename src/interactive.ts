import * as vscode from "vscode";
import { findRegion } from "./regions";
import { MARKER, Sclang, findSclang, type SclangState } from "./sclang";
import {
  parseStatus,
  statusReporterCode,
  STOP_REPORTER_CODE,
  type ServerStatus,
} from "./serverStatus";

const HELP_URL = "https://docs.supercollider.online";

/** Tag prefix identifying "replace the active editor's text" captures. */
const SET_DOCUMENT_TAG_PREFIX = "setdoc";

/**
 * Installs `~vscodeSetDocument`, a global function user scripts (e.g. a
 * startup.scd written for the real SuperCollider IDE's `Document` class) can
 * call to replace the active editor's text, since `Document` has no VS Code
 * equivalent. Sends the replacement text back wrapped in capture markers.
 */
function setDocumentBridgeCode(): string {
  const m = JSON.stringify(MARKER);
  return `~vscodeSetDocument = { |str|
  var tag = "${SET_DOCUMENT_TAG_PREFIX}" ++ UniqueID.next;
  (${m} ++ "capture-begin " ++ tag).postln;
  str.postln;
  (${m} ++ "capture-end " ++ tag).postln;
};`;
}

/**
 * Interactive evaluation: a long-running sclang process, a post window
 * (output channel), evaluation commands and a status bar item.
 */
export function activateInteractive(context: vscode.ExtensionContext): Sclang {
  const sclang = new Sclang();
  const post = vscode.window.createOutputChannel("SuperCollider Post");
  const status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    10,
  );
  const flash = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor(
      "editor.findMatchHighlightBackground",
    ),
    isWholeLine: false,
  });

  const updateStatus = (state: SclangState): void => {
    const icons: Record<SclangState, string> = {
      stopped: "$(circle-slash)",
      starting: "$(sync~spin)",
      ready: "$(pass-filled)",
    };
    status.text = `${icons[state]} sclang`;
    status.tooltip =
      state === "stopped"
        ? "sclang is not running. Click to start."
        : `sclang is ${state}. Click to stop.`;
    status.command =
      state === "stopped"
        ? "supercollider.startSclang"
        : "supercollider.stopSclang";
    vscode.commands.executeCommand(
      "setContext",
      "supercollider.sclangRunning",
      state !== "stopped",
    );
  };
  updateStatus("stopped");
  status.show();

  // --- server status ---------------------------------------------------
  const serverStatus = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    9,
  );
  const showServerStatus = (): boolean =>
    vscode.workspace
      .getConfiguration("supercollider")
      .get<boolean>("serverStatus", true);
  let serverRunning = false;

  const renderServer = (st: ServerStatus | null): void => {
    serverRunning = !!st?.running;
    if (!st) {
      serverStatus.text = "$(server) …";
      serverStatus.tooltip = "Waiting for server status";
    } else if (!st.running) {
      serverStatus.text = "$(server) off";
      serverStatus.tooltip = "Server is not running. Click to boot.";
    } else {
      serverStatus.text = `$(server) ${st.avgCPU.toFixed(1)}% ${st.synths}s`;
      serverStatus.tooltip = new vscode.MarkdownString(
        [
          "**Server running** — click to quit",
          "",
          `| | |`,
          `|---|---|`,
          `| Avg CPU | ${st.avgCPU.toFixed(1)}% |`,
          `| Peak CPU | ${st.peakCPU.toFixed(1)}% |`,
          `| UGens | ${st.ugens} |`,
          `| Synths | ${st.synths} |`,
          `| Groups | ${st.groups} |`,
          `| SynthDefs | ${st.synthDefs} |`,
        ].join("\n"),
      );
    }
    serverStatus.command = "supercollider.toggleServer";
  };

  sclang.on("message", (msg) => {
    const st = parseStatus(msg);
    if (st && showServerStatus()) renderServer(st);
  });
  sclang.on("state", (state) => {
    if (state === "ready" && showServerStatus()) {
      sclang.evaluate(statusReporterCode(), true);
      renderServer(null);
      serverStatus.show();
    } else if (state === "stopped") {
      serverRunning = false;
      serverStatus.hide();
    }
  });
  context.subscriptions.push(
    serverStatus,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration("supercollider.serverStatus")) return;
      if (!showServerStatus()) {
        serverStatus.hide();
        if (sclang.state === "ready") sclang.evaluate(STOP_REPORTER_CODE, true);
      } else if (sclang.state === "ready") {
        sclang.evaluate(statusReporterCode(), true);
        renderServer(null);
        serverStatus.show();
      }
    }),
  );

  sclang.on("output", (text) => post.append(text.replace(/\r\n/g, "\n")));
  sclang.on("state", updateStatus);
  sclang.on("state", (state) => {
    if (state === "ready") sclang.evaluate(setDocumentBridgeCode(), true);
  });
  sclang.on("capture", (tag, text) => {
    if (!tag.startsWith(SET_DOCUMENT_TAG_PREFIX)) return;
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== "supercollider") return;
    const content = text.endsWith("\n") ? text.slice(0, -1) : text;
    const doc = editor.document;
    const range = new vscode.Range(0, 0, doc.lineCount, 0);
    void editor.edit((builder) => builder.replace(range, content));
  });
  sclang.on("error", (err) => {
    const msg =
      err.code === "ENOENT"
        ? `Could not find sclang ("${err.path}"). Set "supercollider.sclangCmd" to its full path.`
        : `sclang error: ${err.message}`;
    vscode.window
      .showErrorMessage(`SuperCollider: ${msg}`, "Open Settings")
      .then((choice) => {
        if (choice === "Open Settings") {
          vscode.commands.executeCommand(
            "workbench.action.openSettings",
            "supercollider.sclangCmd",
          );
        }
      });
  });

  const sclangPath = (): string => {
    const cmd = vscode.workspace
      .getConfiguration("supercollider")
      .get<string | null>("sclangCmd");
    return typeof cmd === "string" && cmd.trim() !== ""
      ? // Accept the terminal-style values older docs suggested: & "C:\...\sclang.exe"
        cmd
          .trim()
          .replace(/^&\s*/, "")
          .replace(/^"(.*)"$/, "$1")
      : findSclang();
  };

  const start = (): void => {
    if (sclang.proc) return;
    post.show(true);
    sclang.start(sclangPath());
  };

  const evaluate = (code: string, silent = false): void => {
    if (!sclang.proc) start();
    sclang.evaluate(code, silent);
  };

  const flashRange = (editor: vscode.TextEditor, range: vscode.Range): void => {
    editor.setDecorations(flash, [range]);
    setTimeout(() => editor.setDecorations(flash, []), 250);
  };

  /** Selection, else the ( ... ) region around the cursor, else the current line. */
  const rangeToEvaluate = (
    editor: vscode.TextEditor,
    lineOnly: boolean,
  ): vscode.Range => {
    const doc = editor.document;
    const sel = editor.selection;
    if (!sel.isEmpty) return new vscode.Range(sel.start, sel.end);
    if (!lineOnly) {
      const region = findRegion(doc.getText(), doc.offsetAt(sel.active));
      if (region) {
        return new vscode.Range(
          doc.positionAt(region.start),
          doc.positionAt(region.end),
        );
      }
    }
    return doc.lineAt(sel.active.line).range;
  };

  const evaluateInEditor = (lineOnly: boolean) => (): void => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const range = rangeToEvaluate(editor, lineOnly);
    const code = editor.document.getText(range);
    if (code.trim() === "") return;
    flashRange(editor, range);
    evaluate(code);
  };

  const cmd = (name: string, fn: () => unknown): void => {
    context.subscriptions.push(vscode.commands.registerCommand(name, fn));
  };

  cmd("supercollider.startSclang", start);
  cmd("supercollider.stopSclang", () => sclang.stop());
  cmd("supercollider.restartSclang", async () => {
    await sclang.stop();
    start();
  });
  cmd("supercollider.recompile", () => {
    if (!sclang.recompile()) start();
  });
  cmd("supercollider.evaluate", evaluateInEditor(false));
  cmd("supercollider.evaluateLine", evaluateInEditor(true));
  cmd("supercollider.hardStop", () => {
    if (sclang.proc) sclang.evaluate("CmdPeriod.run;", true);
  });
  cmd("supercollider.bootServer", () => evaluate("Server.default.boot;", true));
  cmd("supercollider.rebootServer", () =>
    evaluate("Server.default.reboot;", true),
  );
  cmd("supercollider.quitServer", () => {
    if (sclang.proc) sclang.evaluate("Server.default.quit;", true);
  });
  cmd("supercollider.toggleServer", () =>
    evaluate(
      serverRunning ? "Server.default.quit;" : "Server.default.boot;",
      true,
    ),
  );
  cmd("supercollider.openHelp", () => {
    const editor = vscode.window.activeTextEditor;
    let word = "";
    if (editor) {
      const sel = editor.selection;
      if (!sel.isEmpty) word = editor.document.getText(sel).trim();
      else {
        const range = editor.document.getWordRangeAtPosition(
          sel.active,
          /[A-Za-z_][A-Za-z0-9_]*/,
        );
        if (range) word = editor.document.getText(range);
      }
    }
    const source = vscode.workspace
      .getConfiguration("supercollider")
      .get<string>("help.source", "online");
    if (source === "helpBrowser") {
      evaluate(
        word
          ? `HelpBrowser.openHelpFor(${JSON.stringify(word)});`
          : "HelpBrowser.openBrowsePage;",
        true,
      );
      return;
    }
    let url = `${HELP_URL}/Help.html`;
    if (/^[A-Z][A-Za-z0-9_]*$/.test(word))
      url = `${HELP_URL}/Classes/${word}.html`;
    else if (word) url = `${HELP_URL}/Search.html#${encodeURIComponent(word)}`;
    vscode.env.openExternal(vscode.Uri.parse(url));
  });
  cmd("supercollider.showPostWindow", () => post.show(true));
  cmd("supercollider.clearPostWindow", () => post.clear());

  context.subscriptions.push(post, status, flash, {
    dispose: () => void sclang.stop(),
  });

  return sclang;
}
