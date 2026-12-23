import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { EventEmitter } from "events";
import * as fs from "fs";
import * as path from "path";

// sclang reads commands from stdin when started with `-i <name>`. Each chunk of code
// is terminated by a control character that says what to do with it
// (see SC_TerminalClient.cpp in the SuperCollider sources).
const INTERPRET_PRINT = "\x0c"; // interpret and post the result ("-> result")
const INTERPRET_SILENT = "\x1b"; // interpret without posting the result
const RECOMPILE = "\x18";

const READY_RE = /Welcome to SuperCollider/;

/**
 * Lines starting with this marker are messages for the extension (e.g. server
 * status), not output for the post window.
 */
export const MARKER = "@@vscode ";

/**
 * Splits sclang output into post-window text and extension messages.
 * Keeps a trailing partial line in `pending` only while it could still become a
 * marker line, so normal output is never delayed.
 */
export type OutputSegment =
  | { type: "output"; text: string }
  | { type: "message"; text: string };

export class OutputFilter {
  private pending = "";

  /** Splits a chunk into output text and messages, in order. */
  push(chunk: string): OutputSegment[] {
    const text = this.pending + chunk;
    this.pending = "";
    const segments: OutputSegment[] = [];
    let output = "";
    const flush = (): void => {
      if (output) segments.push({ type: "output", text: output });
      output = "";
    };
    const lines = text.split("\n");
    const last = lines.pop() ?? ""; // partial line (or "" after a trailing newline)
    for (const line of lines) {
      const clean = line.replace(/\r$/, "");
      if (clean.startsWith(MARKER)) {
        flush();
        segments.push({ type: "message", text: clean.slice(MARKER.length) });
      } else {
        output += line + "\n";
      }
    }
    if (MARKER.startsWith(last) || last.startsWith(MARKER)) {
      if (last !== "") this.pending = last;
    } else {
      output += last;
    }
    flush();
    return segments;
  }
}

/**
 * Watches sclang's startup output for the ready banner, which may arrive split
 * across several chunks.
 */
export class ReadyDetector {
  private tail = "";

  /** Returns true once the banner has been seen. */
  push(chunk: string): boolean {
    this.tail = (this.tail + chunk).slice(-200);
    if (!READY_RE.test(this.tail)) return false;
    this.tail = "";
    return true;
  }

  reset(): void {
    this.tail = "";
  }
}

/**
 * The sclang executable to run: the configured value, or the default install
 * location when it is empty. Accepts the terminal-style values older docs
 * suggested, like `& "C:\...\sclang.exe"`.
 */
export function resolveSclangCmd(configured: unknown): string {
  if (typeof configured !== "string" || configured.trim() === "") {
    return findSclang();
  }
  return configured
    .trim()
    .replace(/^&\s*/, "")
    .replace(/^"(.*)"$/, "$1");
}

/** Guesses where sclang is installed when the user did not configure it. */
export function findSclang(): string {
  if (process.platform === "darwin") {
    const mac = "/Applications/SuperCollider.app/Contents/MacOS/sclang";
    if (fs.existsSync(mac)) return mac;
  } else if (process.platform === "win32") {
    for (const base of [
      process.env["ProgramFiles"],
      process.env["ProgramFiles(x86)"],
    ]) {
      if (!base || !fs.existsSync(base)) continue;
      const dirs = fs
        .readdirSync(base)
        .filter((d) => /^SuperCollider/i.test(d))
        .sort()
        .reverse(); // newest version first
      for (const d of dirs) {
        const exe = path.join(base, d, "sclang.exe");
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  return "sclang"; // hope it is on PATH
}

export type SclangState = "stopped" | "starting" | "ready";

interface SclangEvents {
  /** Text for the post window. */
  output: [text: string];
  /** Text after an @@vscode marker line. */
  message: [text: string];
  state: [state: SclangState];
  /** Output posted between "capture-begin <tag>" and "capture-end <tag>" messages. */
  capture: [tag: string, text: string];
  error: [error: NodeJS.ErrnoException];
}

/** A long-running sclang process. */
export class Sclang extends EventEmitter<SclangEvents> {
  proc: ChildProcessWithoutNullStreams | null = null;
  state: SclangState = "stopped";
  /** Code sent before sclang finished booting. */
  private queue: string[] = [];
  /** Output being captured instead of posted, with its tag. */
  private capturing: { tag: string; text: string } | null = null;
  private ready = new ReadyDetector();

  private setState(state: SclangState): void {
    this.state = state;
    this.emit("state", state);
  }

  start(exe: string): void {
    if (this.proc) return;
    const cwd = path.isAbsolute(exe) ? path.dirname(exe) : undefined;
    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn(exe, ["-i", "vscode"], { cwd, windowsHide: true });
    } catch (err) {
      this.emit("error", err as NodeJS.ErrnoException);
      return;
    }
    this.proc = proc;
    this.setState("starting");

    this.ready.reset();
    // Decode as streams, so a multi-byte character split across chunks stays whole.
    proc.stdout.setEncoding("utf8");
    proc.stderr.setEncoding("utf8");
    const filter = new OutputFilter();
    const onData = (text: string): void => {
      for (const seg of filter.push(text)) {
        if (seg.type === "message") this.handleMessage(seg.text);
        else if (this.capturing) this.capturing.text += seg.text;
        else this.emit("output", seg.text);
      }
      // Printed after boot and after every library recompile.
      if (this.state === "starting" && this.ready.push(text)) {
        this.setState("ready");
        for (const chunk of this.queue) proc.stdin.write(chunk);
        this.queue = [];
      }
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.stdin.on("error", () => {}); // EPIPE when the process dies mid-write
    proc.on("error", (err) => {
      this.emit("error", err);
    });
    proc.on("exit", (code, signal) => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.queue = [];
      this.capturing = null;
      this.emit("output", `\nsclang exited (${signal ?? `code ${code}`})\n`);
      this.setState("stopped");
    });
  }

  private handleMessage(msg: string): void {
    const begin = /^capture-begin (\S+)$/.exec(msg);
    if (begin) {
      this.capturing = { tag: begin[1]!, text: "" };
      return;
    }
    const end = /^capture-end (\S+)$/.exec(msg);
    if (end && this.capturing?.tag === end[1]) {
      const { tag, text } = this.capturing;
      this.capturing = null;
      this.emit("capture", tag, text);
      return;
    }
    this.emit("message", msg);
  }

  private write(chunk: string): boolean {
    if (!this.proc) return false;
    if (this.state === "ready") this.proc.stdin.write(chunk);
    else this.queue.push(chunk);
    return true;
  }

  /** Evaluates code; posts the result unless `silent`. */
  evaluate(code: string, silent = false): boolean {
    // The terminator must not appear inside the code itself.
    const clean = code.replace(/[\x0c\x1b\x18]/g, "");
    return this.write(clean + (silent ? INTERPRET_SILENT : INTERPRET_PRINT));
  }

  recompile(): boolean {
    if (!this.proc) return false;
    this.ready.reset();
    this.setState("starting");
    this.proc.stdin.write(RECOMPILE);
    return true;
  }

  stop(): Promise<void> {
    const proc = this.proc;
    if (!proc) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => proc.kill(), 3000);
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      // Let sclang quit cleanly (this also quits servers it booted).
      proc.stdin.write(`0.exit${INTERPRET_SILENT}`);
    });
  }
}
