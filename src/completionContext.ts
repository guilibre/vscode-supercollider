import { tokenize, type Token, type TokenType } from "./lexer";

/**
 * Works out what is being typed at the end of `prefix` (the document text up to
 * the cursor), for completion and signature help. Pure: no VS Code dependency.
 */

const SKIP = new Set<TokenType>(["ws", "newline", "lineComment", "blockComment"]);

export type CompletionContext =
  | { kind: "class"; partial: string }
  | { kind: "classMethod"; className: string; partial: string }
  | { kind: "instanceMethod"; className: string | null; partial: string };

export type SignatureContext =
  | {
      kind: "classMethod";
      className: string;
      methodName: string;
      argIndex: number;
      keyword: string | null;
    }
  | {
      kind: "instanceMethod";
      className: string | null;
      methodName: string;
      argIndex: number;
      keyword: string | null;
    };

/** Guesses the class of a receiver token when it is a literal. */
function literalClass(tok: Token | undefined): string | null {
  if (!tok) return null;
  switch (tok.type) {
    case "class":
      return null; // a class receiver is handled separately (class methods)
    case "number":
      return /[.e]|pi$/.test(tok.text) ? "Float" : "Integer";
    case "string":
      return "String";
    case "symbol":
      return "Symbol";
    case "char":
      return "Char";
    default:
      return null;
  }
}

/** Class methods whose result is an instance of the receiver class. */
const CONSTRUCTORS = new Set([
  "new",
  "newClear",
  "newFrom",
  "ar",
  "kr",
  "ir",
  "fill",
  "series",
  "geom",
  "with",
]);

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

const isOperand = (t: Token | undefined): boolean =>
  t !== undefined && OPERAND_TYPES.has(t.type);

/** An expression whose class is known, and the index of its first token. */
interface TypedExpr {
  cls: string;
  start: number;
}

/** Index of the bracket that opens the one closed at `closeIdx`, or -1. */
function matchBack(toks: Token[], closeIdx: number): number {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i--) {
    const t = toks[i]!;
    if (t.type === "close") depth++;
    else if (t.type === "open" && --depth === 0) return i;
  }
  return -1;
}

/** `Class.new` / `Class.ar` ... where `identIdx` is the method name. */
function constructorCall(toks: Token[], identIdx: number): TypedExpr | null {
  const name = toks[identIdx];
  const dot = toks[identIdx - 1];
  const cls = toks[identIdx - 2];
  if (
    name &&
    CONSTRUCTORS.has(name.text) &&
    dot?.type === "dot" &&
    dot.text === "." &&
    cls?.type === "class"
  ) {
    return { cls: cls.text, start: identIdx - 2 };
  }
  return null;
}

/**
 * Infers the class of the expression ending at toks[end], when it is simple
 * enough: a literal, an array or function literal, a constructor call
 * (`Foo(...)`, `Foo.new(...)`, `SinOsc.ar(...)`) or a variable whose last
 * assignment before `end` is one of those.
 */
export function inferClass(toks: Token[], end: number, depth = 0): TypedExpr | null {
  if (depth > 5) return null;
  const t = toks[end];
  if (!t) return null;

  const lit = literalClass(t);
  if (lit) return { cls: lit, start: end };

  if (t.type === "close") {
    const open = matchBack(toks, end);
    if (open < 0) return null;
    const before = toks[open - 1];
    // x[0] and f.(...) are not literals
    if (t.text === "]") return isOperand(before) ? null : { cls: "Array", start: open };
    if (t.text === "}") return isOperand(before) ? null : { cls: "Function", start: open };
    if (before?.type === "class" && toks[open - 2]?.type !== "dot") {
      return { cls: before.text, start: open - 1 };
    }
    if (before?.type === "ident") return constructorCall(toks, open - 1);
    return null;
  }

  if (t.type === "ident") {
    if (toks[end - 1]?.type === "dot") return constructorCall(toks, end);
    return assignedClass(toks, end, depth);
  }
  if (t.type === "envvar") return assignedClass(toks, end, depth);
  return null;
}

/** Class of the value last assigned to the variable used at toks[useIdx]. */
function assignedClass(toks: Token[], useIdx: number, depth: number): TypedExpr | null {
  const name = toks[useIdx]!.text;
  for (let i = useIdx - 1; i >= 0; i--) {
    const t = toks[i]!;
    if (t.text !== name || (t.type !== "ident" && t.type !== "envvar")) continue;
    const eq = toks[i + 1];
    if (!(eq?.type === "op" && eq.text === "=")) continue;
    const p = toks[i - 1];
    const statementStart =
      !p ||
      p.type === "semicolon" ||
      p.type === "open" ||
      p.type === "comma" ||
      (p.type === "ident" && p.text === "var");
    if (!statementStart) continue;

    // The right-hand side ends at ; or , or the enclosing closing bracket.
    let j = i + 2;
    let d = 0;
    for (; j < useIdx; j++) {
      const u = toks[j]!;
      if (u.type === "open") d++;
      else if (u.type === "close") {
        if (d === 0) break;
        d--;
      } else if (d === 0 && (u.type === "semicolon" || u.type === "comma")) break;
    }
    const rhsEnd = j - 1;
    if (rhsEnd < i + 2) return null;
    const e = inferClass(toks, rhsEnd, depth + 1);
    // Only when the whole right-hand side is that expression (not `Foo.new.bar`).
    return e && e.start === i + 2 ? { cls: e.cls, start: useIdx } : null;
  }
  return null;
}

/** True when the cursor (end of prefix) is inside a comment or an unterminated string/symbol. */
function insideCommentOrString(last: Token | undefined): boolean {
  if (!last) return false;
  if (last.type === "lineComment") return true;
  if (last.type === "blockComment")
    return !last.text.endsWith("*/") || last.text.length < 4;
  if (
    last.type === "string" ||
    (last.type === "symbol" && last.text.startsWith("'"))
  ) {
    const q = last.text[0]!;
    if (last.text.length < 2 || !last.text.endsWith(q)) return true;
    // closing quote escaped? count trailing backslashes before it
    const m = /(\\*).$/.exec(last.text.slice(1));
    return m !== null && m[1]!.length % 2 === 1;
  }
  return false;
}

/**
 * What to complete at the end of `prefix`, or null when there is nothing to
 * complete. `className` of an instance method is null when the receiver type is
 * unknown.
 */
export function completionContext(prefix: string): CompletionContext | null {
  const all = tokenize(prefix);
  const last = all[all.length - 1];
  if (insideCommentOrString(last)) return null;

  const toks = all.filter((t) => !SKIP.has(t.type));
  const t = toks[toks.length - 1];
  if (!t) return null;
  const endsAtCursor = last === t; // no whitespace between token and cursor

  let partial = "";
  let dotIdx = -1;
  if (t.type === "dot" && t.text === "." && endsAtCursor) {
    dotIdx = toks.length - 1;
  } else if (
    endsAtCursor &&
    (t.type === "ident" || t.type === "class") &&
    toks[toks.length - 2]?.type === "dot" &&
    toks[toks.length - 2]?.text === "."
  ) {
    partial = t.text;
    dotIdx = toks.length - 2;
  }

  if (dotIdx >= 0) {
    const recv = toks[dotIdx - 1];
    if (!recv) return null;
    if (recv.type === "class") {
      return { kind: "classMethod", className: recv.text, partial };
    }
    return {
      kind: "instanceMethod",
      className: inferClass(toks, dotIdx - 1)?.cls ?? null,
      partial,
    };
  }

  if (endsAtCursor && t.type === "class") {
    return { kind: "class", partial: t.text };
  }
  return null;
}

/**
 * The call the cursor is in, for signature help. `argIndex` counts commas at the call's top level; `keyword` is the keyword
 * argument name (without colon) used in the current argument, if any.
 * Returns null outside a call, inside a function body or a collection.
 */
export function signatureContext(prefix: string): SignatureContext | null {
  const all = tokenize(prefix);
  if (insideCommentOrString(all[all.length - 1])) return null;
  const toks = all.filter((t) => !SKIP.has(t.type));

  let depth = 0;
  let commas = 0;
  let keyword: string | null = null;
  let open = -1;
  for (let i = toks.length - 1; i >= 0; i--) {
    const t = toks[i]!;
    if (t.type === "close") depth++;
    else if (t.type === "open") {
      if (depth === 0) {
        open = i;
        break;
      }
      depth--;
    } else if (depth === 0 && t.type === "comma") {
      commas++;
    } else if (
      depth === 0 &&
      commas === 0 &&
      t.type === "keyword" &&
      keyword === null
    ) {
      keyword = t.text.slice(0, -1);
    }
  }
  if (open < 0 || toks[open]!.text !== "(") return null;

  const a = toks[open - 1];
  const b = toks[open - 2];
  const c = toks[open - 3];
  if (!a) return null;

  // Class.method(
  if (a.type === "ident" && b && b.type === "dot" && b.text === "." && c) {
    if (c.type === "class") {
      return {
        kind: "classMethod",
        className: c.text,
        methodName: a.text,
        argIndex: commas,
        keyword,
      };
    }
    return {
      kind: "instanceMethod",
      className: inferClass(toks, open - 3)?.cls ?? null,
      methodName: a.text,
      argIndex: commas,
      keyword,
    };
  }
  // Class(  ->  Class.new(
  if (a.type === "class" && !(b && b.type === "dot")) {
    return {
      kind: "classMethod",
      className: a.text,
      methodName: "new",
      argIndex: commas,
      keyword,
    };
  }
  // method(receiver, args...)  ->  receiver.method(args...)
  if (
    a.type === "ident" &&
    !(b && b.type === "dot") &&
    !isControlWord(a.text)
  ) {
    if (commas === 0 && keyword === null) return null; // still typing the receiver
    return {
      kind: "instanceMethod",
      className: null,
      methodName: a.text,
      argIndex: commas - 1,
      keyword,
    };
  }
  return null;
}

function isControlWord(w: string): boolean {
  return (
    w === "if" ||
    w === "while" ||
    w === "for" ||
    w === "forBy" ||
    w === "switch" ||
    w === "case"
  );
}
