import { tokenize, type TokenType } from "./lexer";
import { MARKER } from "./sclang";

/**
 * Syntax checking with sclang: the document is split into chunks that can be
 * compiled on their own, sclang compiles each one (without running it), and the
 * errors it posts are mapped back to document positions.
 */

export interface Chunk {
  code: string;
  /** 0-based document line of the chunk's first line. */
  startLine: number;
}

export interface CompileError {
  message: string;
  /** 1-based line within the chunk, as sclang reports it. */
  line: number;
  /** sclang's "char": the 0-based column just after the offending token. */
  char: number;
}

export interface DocumentError {
  message: string;
  line: number;
  startCol: number;
  endCol: number;
}

/**
 * Splits a script into chunks the way people evaluate it: a chunk starts on a
 * line with code at bracket depth 0 and ends at the end of the first line where
 * the depth is back to 0. So a `( ... )` region or a multi-line `SynthDef(...)`
 * is one chunk, and loose lines are chunks of their own. Comment-only and blank
 * lines are skipped.
 *
 * A statement continued on the next line stays in one chunk: when a line ends
 * with an operator, a comma or a dot, or the next code line starts with a dot
 * (`x\n  .play`).
 */
export function splitChunks(src: string): Chunk[] {
  const lines = src.split(/\r?\n/);
  const chunks: Chunk[] = [];
  let depth = 0;
  let start = -1;
  let line = 0;
  let lineHasCode = false;
  let lastType: TokenType | null = null; // last code token on the current line
  let firstOnLine = true; // no code token yet on the current line
  let lastChunkEnd = -2; // last line of the most recent chunk

  const close = (endLine: number): void => {
    chunks.push({
      code: lines.slice(start, endLine + 1).join("\n"),
      startLine: start,
    });
    lastChunkEnd = endLine;
    start = -1;
    depth = 0;
  };

  const continues = (): boolean =>
    lastType === "op" || lastType === "comma" || lastType === "dot";

  const endLine = (): void => {
    if (start < 0 && lineHasCode) start = line;
    if (start >= 0 && depth <= 0 && !continues()) close(line);
    lineHasCode = false;
    lastType = null;
    firstOnLine = true;
  };

  const code = (type: TokenType): void => {
    // `.method` starting a line continues the previous chunk.
    if (firstOnLine && type === "dot" && start < 0 && lastChunkEnd >= 0) {
      const prev = chunks.pop()!;
      start = prev.startLine;
    }
    firstOnLine = false;
    lineHasCode = true;
    lastType = type;
    if (start < 0) start = line;
  };

  for (const t of tokenize(src)) {
    if (t.type === "newline") {
      endLine();
      line++;
      continue;
    }
    if (t.type === "ws" || t.type === "lineComment") continue;
    if (t.type === "blockComment" || t.type === "string") {
      if (t.type === "string") code("string");
      // Multi-line tokens: count their newlines so line numbers stay right.
      line += (t.text.match(/\n/g) ?? []).length;
      continue;
    }
    code(t.type);
    if (t.type === "open") depth++;
    else if (t.type === "close") depth--;
  }
  // Last line (no trailing newline), or an unclosed chunk running to the end.
  if (lineHasCode && start < 0) start = line;
  if (start >= 0) close(lines.length - 1);
  return chunks;
}

/** Characters sclang string literals cannot express; dropping them keeps columns for normal text. */
function scString(code: string): string {
  return JSON.stringify(code.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, " "));
}

/**
 * sclang code that compiles every chunk without running it. The output of
 * chunk i is wrapped in "capture-begin <tag>-i" / "capture-end <tag>-i" markers.
 */
export function compileCheckCode(chunks: Chunk[], tag: string): string {
  const list = chunks.map((c) => scString(c.code)).join(",\n");
  const m = JSON.stringify(MARKER);
  return `{
var interp = thisProcess.interpreter;
[${list}].do { |code, i|
  (${m} ++ "capture-begin ${tag}-" ++ i).postln;
  interp.compile(code);
  (${m} ++ "capture-end ${tag}-" ++ i).postln;
};
}.value;`;
}

/** Parses the errors sclang posts while compiling "interpreted text". */
export function parseCompileErrors(text: string): CompileError[] {
  const errors: CompileError[] = [];
  const re = /ERROR: (.+?)\r?\n\s*in interpreted text\r?\n\s*line (\d+) char (\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    errors.push({ message: m[1]!.trim(), line: Number(m[2]), char: Number(m[3]) });
  }
  return errors;
}

const isWordChar = (c: string | undefined): boolean =>
  c !== undefined && /[A-Za-z0-9_]/.test(c);

/** Maps an error in a chunk to a document range covering the offending token. */
export function toDocumentError(chunk: Chunk, err: CompileError): DocumentError {
  const lines = chunk.code.split("\n");
  const idx = Math.min(Math.max(err.line - 1, 0), lines.length - 1);
  const text = lines[idx] ?? "";
  let end = Math.min(err.char, text.length);
  let start = end;
  while (start > 0 && isWordChar(text[start - 1])) start--;
  if (start === end) {
    // Not a word (punctuation, end of input): mark one character.
    start = Math.max(0, end - 1);
    if (start === end) end = Math.min(text.length, start + 1);
  }
  return { message: err.message, line: chunk.startLine + idx, startCol: start, endCol: end };
}
