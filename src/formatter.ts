import { tokenize, type Token, type TokenType } from "./lexer";

/**
 * Formats SuperCollider source.
 *
 * Guarantees:
 *  - never adds or removes lines (range formatting relies on this);
 *  - never changes the token sequence, only whitespace between tokens;
 *  - never touches the inside of strings or comments;
 *  - is idempotent: format(format(x)) === format(x).
 *
 * What it does:
 *  - re-indents every line from bracket depth. Brackets opened on the same
 *    line add one level together, so `SynthDef(\a, {` indents once. A `(`
 *    alone on a line at top level (an evaluation region) adds no indentation;
 * - removes trailing whitespace (also at the end of // comments);
 *  - with `spacing` on: one space after commas and keyword arguments, none
 *    before commas and semicolons or inside () and [], and one space around
 *    binary operators.
 */

export interface FormatOptions {
  /** One indentation level, e.g. four spaces or a tab. Default: four spaces. */
  indent?: string;
  /** Normalize spaces around commas, keyword arguments and operators. Default: true. */
  spacing?: boolean;
}

/** A physical line's tokens, plus the newline that ends it (if any). */
type Line = Token[] & { newline?: string };

interface Indent {
  /** Indent level of the line where the bracket was opened. */
  lineIndent: number;
  /** Indent level for the bracket's contents. */
  inner: number;
}

const BINARY_OPS = new Set([
  "=",
  "==",
  "!=",
  "===",
  "!==",
  "<",
  ">",
  "<=",
  ">=",
  "+",
  "-",
  "*",
  "/",
  "%",
  "**",
  "++",
  "+/+",
  "->",
  "<>",
  "&&",
  "||",
  "?",
  "??",
  "!?",
]);

// Identifiers that start a declaration: `var <>x` must not space the `<>`.
const DECLARATION_WORDS = new Set(["var", "classvar", "const", "arg"]);

const OPERAND_TYPES = new Set<TokenType>([
  "ident",
  "class",
  "number",
  "string",
  "symbol",
  "char",
  "envvar",
  "close",
  "primitive",
]);

function isOperand(tok: Token | null): boolean {
  if (!tok) return false;
  if (tok.type === "ident" && DECLARATION_WORDS.has(tok.text)) return false;
  return OPERAND_TYPES.has(tok.type);
}

function isBinaryOp(tok: Token): boolean {
  if (tok.type !== "op") return false;
  const base = tok.text.replace(/\.[a-z][A-Za-z0-9_]*$/, "");
  return tok.text !== base || BINARY_OPS.has(base);
}

/** Splits tokens into physical lines. Multi-line tokens stay on the line where they start. */
function splitLines(tokens: Token[]): Line[] {
  const lines: Line[] = [[]];
  for (const t of tokens) {
    if (t.type === "newline") {
      lines[lines.length - 1]!.newline = t.text;
      lines.push([]);
    } else {
      lines[lines.length - 1]!.push(t);
    }
  }
  return lines;
}

const isSpaceLike = (t: Token): boolean => t.type === "ws";
const isComment = (t: Token): boolean => t.type === "lineComment" || t.type === "blockComment";
const hasNewline = (t: Token): boolean => /[\r\n]/.test(t.text);

export function format(src: string, options: FormatOptions = {}): string {
  const indentUnit = options.indent ?? "    ";
  const spacing = options.spacing ?? true;

  const lines = splitLines(tokenize(src));
  const stack: Indent[] = [];
  const out: string[] = [];

  for (const line of lines) {
    const sig = line.filter((t) => !isSpaceLike(t));

    // --- indentation -------------------------------------------------
    // (Multi-line strings and comments are a single token, so every entry of
    // `lines` begins at a real line start and their inner lines stay verbatim.)
    const top = stack[stack.length - 1];
    const lineIndent = !top
      ? 0
      : sig.length > 0 && sig[0]!.type === "close"
        ? top.lineIndent
        : top.inner;
    const prefix = sig.length === 0 ? "" : indentUnit.repeat(lineIndent);

    // Region paren: a lone `(` at top level, ignoring comments.
    const code = sig.filter((t) => !isComment(t));
    const isRegionOpen =
      stack.length === 0 && code.length === 1 && code[0]!.text === "(";

    // --- bracket tracking --------------------------------------------
    for (const t of line) {
      if (t.type === "open") {
        stack.push({
          lineIndent,
          inner: isRegionOpen ? lineIndent : lineIndent + 1,
        });
      } else if (t.type === "close" && stack.length > 0) {
        stack.pop();
      }
    }

    // --- rebuild the line ---------------------------------------------
    let text = prefix;

    let prev: Token | null = null; // previous significant token on this line
    let pendingWs = ""; // original whitespace before the current token
    for (const t of line) {
      if (isSpaceLike(t)) {
        pendingWs += t.text;
        continue;
      }
      if (prev !== null) {
        text += spacing ? spaceBetween(prev, t, pendingWs, line) : pendingWs;
      }
      text += t.type === "lineComment" ? t.text.replace(/\s+$/, "") : t.text;
      pendingWs = "";
      prev = t;
    }
    // trailing whitespace (left in pendingWs) is dropped
    out.push(text + (line.newline || ""));
  }
  return out.join("");
}

/** Decides the whitespace between two significant tokens on the same line. */
function spaceBetween(
  prev: Token,
  next: Token,
  orig: string,
  line: Line,
): string {
  if (hasNewline(prev) || isComment(next) || isComment(prev)) return orig;

  if (next.type === "comma" || next.type === "semicolon") return "";
  if (prev.type === "comma") return " ";
  if (prev.type === "keyword") return " ";
  if (prev.type === "open" && prev.text !== "{") return "";
  if (next.type === "close" && next.text !== "}") return "";

  if (next.type === "op" && isBinaryOp(next) && isOperand(prev)) return " ";
  if (
    prev.type === "op" &&
    isBinaryOp(prev) &&
    isOperand(prevSignificant(line, prev))
  )
    return " ";

  return orig;
}

function prevSignificant(line: Line, tok: Token): Token | null {
  const idx = line.indexOf(tok);
  for (let k = idx - 1; k >= 0; k--) {
    const t = line[k]!;
    if (!isSpaceLike(t) && !isComment(t)) return t;
  }
  return null;
}
