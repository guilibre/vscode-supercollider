import { tokenize, type Token } from "./lexer";

/**
 * Extracts an outline from SuperCollider source.
 *
 * Class files (.sc):
 *   Foo : Bar { ... }      class        (children: methods, fields)
 *   + Foo { ... }          extension    (children: methods)
 *   *new { ... } / foo { } method       (directly inside a class body)
 *   var <>x, y; classvar z field / constant
 *
 * Scripts (.scd), at any depth outside classes:
 *   SynthDef(\name, ...)   and Ndef, Pdef, Tdef, Pdefn, Pbindef
 *   ~name = ...            environment variable assigned at statement start,
 *                          outside functions
 *
 * Returns a tree of
 *   { name, kind, detail, start, end, selStart, selEnd, children }
 * with offsets into `src`; `kind` is one of
 *   class, extension, method, classMethod, field, constant, definition, variable.
 */

export type SymbolKind =
  | "class"
  | "extension"
  | "method"
  | "classMethod"
  | "field"
  | "constant"
  | "definition"
  | "variable";

export interface ScSymbol {
  name: string;
  kind: SymbolKind;
  detail: string;
  /** Offsets of the whole definition. */
  start: number;
  end: number;
  /** Offsets of the name. */
  selStart: number;
  selEnd: number;
  children: ScSymbol[];
}

type ScanContext = "top" | "class" | "code" | "function";

const DEFINERS = new Set([
  "SynthDef",
  "Ndef",
  "Pdef",
  "Tdef",
  "Pdefn",
  "Pbindef",
]);
const FIELD_WORDS: Record<string, SymbolKind> = {
  var: "field",
  classvar: "field",
  const: "constant",
};

export function getSymbols(src: string): ScSymbol[] {
  const toks = tokenize(src).filter(
    (t) =>
      t.type !== "ws" &&
      t.type !== "newline" &&
      t.type !== "lineComment" &&
      t.type !== "blockComment",
  );
  const end = (t: Token): number => t.start + t.text.length;

  // Match brackets once.
  const match: number[] = new Array<number>(toks.length).fill(-1);
  const opens: number[] = [];
  toks.forEach((t, i) => {
    if (t.type === "open") opens.push(i);
    else if (t.type === "close" && opens.length) {
      const o = opens.pop()!;
      match[o] = i;
      match[i] = o;
    }
  });
  const closeEnd = (openIdx: number): number =>
    match[openIdx] >= 0 ? end(toks[match[openIdx]]) : src.length;

  const isStatementStart = (i: number): boolean => {
    const p = toks[i - 1];
    return (
      !p ||
      p.type === "semicolon" ||
      (p.type === "open" && p.text !== "[") ||
      (p.type === "close" && p.text === "}")
    );
  };

  const root: ScSymbol[] = [];

  /** Scans toks[from, to) whose enclosing block is `ctx`: 'top', 'class', 'code' or 'function'. */
  function scan(
    from: number,
    to: number,
    ctx: ScanContext,
    out: ScSymbol[],
  ): void {
    let i = from;
    while (i < to) {
      const t = toks[i]!;
      const n1 = toks[i + 1];
      const n2 = toks[i + 2];
      const n3 = toks[i + 3];

      // --- class / extension definitions (top level only) ---
      if (ctx === "top" && t.type === "class" && isStatementStart(i)) {
        let brace = -1;
        let detail = "";
        if (n1 && n1.text === "{") brace = i + 1;
        else if (
          n1 &&
          n1.text === ":" &&
          n2 &&
          n2.type === "class" &&
          n3 &&
          n3.text === "{"
        ) {
          brace = i + 3;
          detail = `: ${n2.text}`;
        }
        if (brace >= 0) {
          const sym = make(t.text, "class", detail, t, t, closeEnd(brace));
          scan(
            brace + 1,
            Math.max(match[brace], brace + 1),
            "class",
            sym.children,
          );
          out.push(sym);
          i = match[brace] >= 0 ? match[brace] + 1 : to;
          continue;
        }
      }
      if (
        ctx === "top" &&
        t.type === "op" &&
        t.text === "+" &&
        isStatementStart(i) &&
        n1 &&
        n1.type === "class" &&
        n2 &&
        n2.text === "{"
      ) {
        const sym = make(
          `+ ${n1.text}`,
          "extension",
          "",
          t,
          n1,
          closeEnd(i + 2),
        );
        scan(i + 3, Math.max(match[i + 2], i + 3), "class", sym.children);
        out.push(sym);
        i = match[i + 2] >= 0 ? match[i + 2] + 1 : to;
        continue;
      }

      // --- inside a class body: methods and fields ---
      if (ctx === "class") {
        const fieldKind = t.type === "ident" ? FIELD_WORDS[t.text] : undefined;
        if (fieldKind) {
          i = fields(i, fieldKind, t.text, out);
          continue;
        }
        let nameIdx = -1;
        let kind: SymbolKind = "method";
        if (
          t.type === "op" &&
          t.text === "*" &&
          n1 &&
          (n1.type === "ident" || n1.type === "op") &&
          n2 &&
          n2.text === "{"
        ) {
          nameIdx = i + 1;
          kind = "classMethod";
        } else if (
          (t.type === "ident" || t.type === "op") &&
          n1 &&
          n1.text === "{"
        ) {
          nameIdx = i;
        }
        if (nameIdx >= 0 && isStatementStart(i)) {
          const brace = nameIdx + 1;
          const nameTok = toks[nameIdx]!;
          const name =
            kind === "classMethod" ? `*${nameTok.text}` : nameTok.text;
          out.push(
            make(name, kind, argDetail(brace), t, nameTok, closeEnd(brace)),
          );
          i = match[brace] >= 0 ? match[brace] + 1 : to;
          continue;
        }
      }

      // --- scripts: SynthDef(\name, ...) and friends ---
      if (
        t.type === "class" &&
        DEFINERS.has(t.text) &&
        n1 &&
        n1.text === "(" &&
        n2 &&
        n2.type === "symbol"
      ) {
        const name = n2.text.replace(/^\\/, "").replace(/^'(.*)'$/, "$1");
        out.push(make(name, "definition", t.text, t, n2, closeEnd(i + 1)));
        // keep scanning inside: nested definitions are rare but harmless
      }

      // --- scripts: ~name = ... at statement level, outside functions ---
      if (
        ctx !== "function" &&
        ctx !== "class" &&
        t.type === "envvar" &&
        n1 &&
        n1.type === "op" &&
        n1.text === "=" &&
        isStatementStart(i)
      ) {
        let j = i + 1;
        while (j < to && toks[j]!.type !== "semicolon") {
          j = toks[j]!.type === "open" && match[j] >= 0 ? match[j] + 1 : j + 1;
        }
        const stop =
          j < to ? end(toks[j]!) : end(toks[Math.min(j, toks.length) - 1]!);
        out.push(make(t.text, "variable", "", t, t, stop));
      }

      // --- descend into brackets ---
      if (t.type === "open" && match[i] > i) {
        const inner: ScanContext =
          t.text === "{" ? "function" : ctx === "top" ? "code" : ctx;
        scan(i + 1, match[i], ctx === "class" ? "function" : inner, out);
        i = match[i] + 1;
        continue;
      }
      i++;
    }
  }

  function make(
    name: string,
    kind: SymbolKind,
    detail: string,
    startTok: Token,
    nameTok: Token,
    stop: number,
  ): ScSymbol {
    return {
      name,
      kind,
      detail,
      start: startTok.start,
      end: stop,
      selStart: nameTok.start,
      selEnd: end(nameTok),
      children: [],
    };
  }

  /** `{ |a, b = 1|` or `{ arg a, b;` right after a method's brace, as "(a, b)". */
  function argDetail(brace: number): string {
    const first = toks[brace + 1];
    if (!first) return "";
    let names: string[] = [];
    const j = brace + 2;
    if (first.text === "|" || first.text === "||") {
      if (first.text === "||") return "()";
      names = collectArgs(j, (t) => t.type === "op" && t.text.startsWith("|"));
    } else if (first.type === "ident" && first.text === "arg") {
      names = collectArgs(j, (t) => t.type === "semicolon");
    } else {
      return "";
    }
    return `(${names.join(", ")})`;
  }

  function collectArgs(j: number, isEnd: (t: Token) => boolean): string[] {
    const names: string[] = [];
    let expectName = true;
    let rest = false;
    for (; j < toks.length && !isEnd(toks[j]!); j++) {
      const t = toks[j]!;
      if (t.type === "open" && match[j] > j) {
        j = match[j];
        continue;
      }
      if (t.type === "comma") expectName = true;
      else if (t.type === "dot" && t.text === "...") rest = true;
      else if (expectName && t.type === "ident") {
        names.push(rest ? `...${t.text}` : t.text);
        expectName = false;
      }
    }
    return names;
  }

  /** var <>a, b = 1, <c;  Returns the index after the statement. */
  function fields(
    i: number,
    kind: SymbolKind,
    word: string,
    out: ScSymbol[],
  ): number {
    let j = i + 1;
    let expectName = true;
    while (j < toks.length && toks[j]!.type !== "semicolon") {
      const t = toks[j]!;
      if (t.type === "open" && match[j] > j) {
        j = match[j] + 1;
        continue;
      }
      if (t.type === "comma") expectName = true;
      else if (expectName && t.type === "ident") {
        out.push(make(t.text, kind, word, t, t, end(t)));
        expectName = false;
      }
      j++;
    }
    return j + 1;
  }

  scan(0, toks.length, "top", root);
  return root;
}
