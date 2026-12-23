import { splitChunks } from "./diagnostics";
import { tokenize, type Token } from "./lexer";

/**
 * Scope analysis for variables that are not ~environment variables: which
 * declaration each identifier refers to, so they can be renamed, highlighted
 * and listed.
 *
 * Scopes:
 *   - each `{ ... }` (function, method, class body);
 *   - in scripts, each chunk evaluated on its own (a `( ... )` region or a
 *     loose statement, as splitChunks finds them), which may start with `var`;
 *   - the file, which holds interpreter variables (single letters a-z used
 *     without a declaration, in scripts only).
 *
 * Declarations: `var`, `arg`, `|a, b|` and, in class files, `classvar` and
 * `const`; `var` directly in a class body declares an instance variable.
 */

export type VariableKind =
  | "local"
  | "argument"
  | "instance"
  | "classvar"
  | "const"
  | "interpreter";

/** One use of a variable; `end` is exclusive. */
export interface VariableOccurrence {
  start: number;
  end: number;
  /** A declaration, or `x = ...` (not `x == ...`). */
  write: boolean;
  scope: Scope;
}

export interface Variable {
  name: string;
  kind: VariableKind;
  /** The scope that declares it. */
  scope: Scope;
  /** Null for interpreter variables, which are never declared. */
  declaration: VariableOccurrence | null;
  /** Every use, the declaration included, in document order. */
  occurrences: VariableOccurrence[];
}

export interface Scope {
  parent: Scope | null;
  kind: "file" | "chunk" | "class" | "function";
  decls: Map<string, Variable>;
}

/** An identifier use: resolved to a variable, or not declared anywhere visible. */
interface Reference extends VariableOccurrence {
  name: string;
  variable: Variable | null;
}

export interface Analysis {
  variables: Variable[];
  /** Every reference, resolved or not, for conflict checks. */
  references: Reference[];
}

const NOT_VARIABLES = new Set([
  "var",
  "arg",
  "classvar",
  "const",
  "this",
  "super",
  "nil",
  "true",
  "false",
  "inf",
  "pi",
  "thisProcess",
  "thisFunction",
  "thisFunctionDef",
  "thisMethod",
  "thisThread",
  "currentEnvironment",
  "topEnvironment",
  "_",
]);

const DECL_KEYWORDS = new Set(["var", "arg", "classvar", "const"]);
const VALID_NAME = /^[a-z][A-Za-z0-9_]*$/;

const isTrivia = (t: Token): boolean =>
  t.type === "ws" ||
  t.type === "newline" ||
  t.type === "lineComment" ||
  t.type === "blockComment";

/** Character ranges of the chunks a script is evaluated in. */
function chunkRanges(src: string): { start: number; end: number }[] {
  const lineStarts = [0];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === "\n") lineStarts.push(i + 1);
  }
  return splitChunks(src).map((c) => {
    const lines = c.code.split("\n").length;
    return {
      start: lineStarts[c.startLine] ?? src.length,
      end: lineStarts[c.startLine + lines] ?? src.length,
    };
  });
}

function lookup(scope: Scope | null, name: string): Variable | null {
  for (let s = scope; s; s = s.parent) {
    const v = s.decls.get(name);
    if (v) return v;
  }
  return null;
}

/** Analyzes a document. `classFile` is true for .sc files. */
export function analyzeVariables(src: string, classFile: boolean): Analysis {
  // Code tokens only: whitespace, newlines and comments never matter here.
  const sig = tokenize(src).filter((t) => !isTrivia(t));
  const root: Scope = { parent: null, kind: "file", decls: new Map() };
  const variables: Variable[] = [];
  const references: Reference[] = [];

  /** Brackets; a scope for `{`, null for `(` and `[`. */
  const stack: (Scope | null)[] = [];
  const current = (): Scope => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const s = stack[i];
      if (s) return s;
    }
    return chunkScope ?? root;
  };

  const chunks = classFile ? [] : chunkRanges(src);
  let chunkIdx = 0;
  let chunkScope: Scope | null = null;
  let chunkEnd = -1;

  /**
   * Declarations being read: inside `var a, b = 1;` or `|a, b|`, names are
   * declared, not referenced. A stack, because a default value can hold a
   * function with its own (`var f = { |x| x }, g;`).
   */
  interface Decl {
    kind: VariableKind;
    /** Bracket depth of the declaration's names. */
    depth: number;
    expectName: boolean;
    pipe: boolean;
  }
  const decls: Decl[] = [];

  const declare = (t: Token, kind: VariableKind): void => {
    const scope = current();
    const occ: VariableOccurrence = {
      start: t.start,
      end: t.start + t.text.length,
      write: true,
      scope,
    };
    const existing = scope.decls.get(t.text);
    if (existing) {
      // Declared twice in one scope: treat it as the same variable.
      existing.occurrences.push(occ);
      return;
    }
    const v: Variable = {
      name: t.text,
      kind,
      scope,
      declaration: occ,
      occurrences: [occ],
    };
    scope.decls.set(t.text, v);
    variables.push(v);
  };

  for (let i = 0; i < sig.length; i++) {
    const t = sig[i]!;
    const prev = sig[i - 1];
    const next = sig[i + 1];

    // Enter and leave the chunk scopes of scripts.
    if (!classFile) {
      if (chunkScope && t.start >= chunkEnd) {
        stack.length = 0;
        chunkScope = null;
        decls.length = 0;
      }
      while (chunkIdx < chunks.length && chunks[chunkIdx]!.end <= t.start) {
        chunkIdx++;
      }
      const c = chunks[chunkIdx];
      if (!chunkScope && c && t.start >= c.start) {
        chunkScope = { parent: root, kind: "chunk", decls: new Map() };
        chunkEnd = c.end;
        chunkIdx++;
      }
    }

    if (t.type === "open") {
      if (t.text === "{") {
        const parent = current();
        const kind = classFile && parent === root ? "class" : "function";
        stack.push({ parent, kind, decls: new Map() });
        // `{ |a, b| ... }` declares arguments; `{ || ... }` declares none.
        if (next?.type === "op" && next.text.startsWith("|") && next.text !== "||") {
          decls.push({ kind: "argument", depth: stack.length, expectName: true, pipe: true });
          i++;
        }
      } else {
        stack.push(null);
      }
      continue;
    }
    if (t.type === "close") {
      // A declaration missing its `;` or closing `|` ends with its bracket.
      while (decls.length && stack.length <= decls[decls.length - 1]!.depth) decls.pop();
      stack.pop();
      continue;
    }

    const decl = decls[decls.length - 1];
    if (decl && stack.length === decl.depth) {
      // `...rest` may follow the previous argument without a comma.
      if (t.type === "comma" || t.text === "...") {
        decl.expectName = true;
        continue;
      }
      if (t.type === "semicolon" && !decl.pipe) {
        decls.pop();
        continue;
      }
      if (t.type === "op" && decl.pipe && t.text.includes("|")) {
        decls.pop();
        continue;
      }
      if (decl.expectName) {
        // Accessor markers: `var <>freq`.
        if (t.type === "op" && /^[<>]+$/.test(t.text)) {
          continue;
        }
        if (t.type === "ident" && !NOT_VARIABLES.has(t.text)) {
          declare(t, decl.kind);
        }
        decl.expectName = false;
        continue;
      }
    }

    if (t.type !== "ident") continue;

    if (DECL_KEYWORDS.has(t.text)) {
      const scope = current();
      const kind: VariableKind =
        t.text === "arg"
          ? "argument"
          : t.text === "classvar"
            ? "classvar"
            : t.text === "const"
              ? "const"
              : scope.kind === "class"
                ? "instance"
                : "local";
      decls.push({ kind, depth: stack.length, expectName: true, pipe: false });
      continue;
    }
    if (NOT_VARIABLES.has(t.text)) continue;
    // `x.foo`: foo is a method. (`1..n` is a range, n a variable.)
    if (prev?.type === "dot" && prev.text === ".") continue;
    // `foo(...)`, `foo { ... }`: method calls and method definitions. A
    // `(` on the next line may instead start a region after a bare `x`.
    if (
      next?.type === "open" &&
      (next.text === "{" ||
        (next.text === "(" &&
          !src.slice(t.start + t.text.length, next.start).includes("\n")))
    ) {
      continue;
    }
    const write = next?.type === "op" && next.text === "=";
    references.push({
      name: t.text,
      start: t.start,
      end: t.start + t.text.length,
      write,
      scope: current(),
      variable: null,
    });
  }

  // Resolve references now that every declaration is known (instance
  // variables may be declared after the methods that use them).
  for (const ref of references) {
    let v = lookup(ref.scope, ref.name);
    if (!v && !classFile && /^[a-z]$/.test(ref.name)) {
      v = {
        name: ref.name,
        kind: "interpreter",
        scope: root,
        declaration: null,
        occurrences: [],
      };
      root.decls.set(ref.name, v);
      variables.push(v);
    }
    if (!v) continue;
    ref.variable = v;
    v.occurrences.push({ start: ref.start, end: ref.end, write: ref.write, scope: ref.scope });
  }
  for (const v of variables) v.occurrences.sort((a, b) => a.start - b.start);
  return { variables, references };
}

/** The variable with an occurrence at `offset` (its start, end or inside). */
export function variableAt(analysis: Analysis, offset: number): Variable | null {
  for (const v of analysis.variables) {
    if (v.occurrences.some((o) => offset >= o.start && offset <= o.end)) return v;
  }
  return null;
}

/** An identifier at `offset` that is not a known variable, if any. */
export function unresolvedAt(analysis: Analysis, offset: number): string | null {
  const ref = analysis.references.find(
    (r) => !r.variable && offset >= r.start && offset <= r.end,
  );
  return ref ? ref.name : null;
}

const isAncestorOrSelf = (a: Scope, b: Scope): boolean => {
  for (let s: Scope | null = b; s; s = s.parent) if (s === a) return true;
  return false;
};

/**
 * Why `v` cannot be renamed to `newName`, or null when it can: the name must
 * be valid, not already declared where `v` is, and not change what any
 * identifier refers to.
 */
export function renameProblem(
  analysis: Analysis,
  v: Variable,
  newName: string,
): string | null {
  if (newName === v.name) return null;
  if (v.kind === "interpreter") {
    if (!/^[a-z]$/.test(newName)) {
      return `"${v.name}" is an interpreter variable: its new name must be a single letter from a to z.`;
    }
  } else if (!VALID_NAME.test(newName) || NOT_VARIABLES.has(newName)) {
    return `"${newName}" is not a valid variable name (a lowercase letter, then letters, digits or _).`;
  }
  if (v.scope.decls.has(newName)) {
    return `"${newName}" is already used in the same scope.`;
  }
  // A declaration of newName between a use and v's scope would capture the use.
  for (const o of v.occurrences) {
    for (let s: Scope | null = o.scope; s && s !== v.scope; s = s.parent) {
      if (s.decls.has(newName)) {
        return `"${newName}" is declared in an inner scope, where it would hide "${v.name}".`;
      }
    }
  }
  // A use of an outer newName inside v's scope would be captured by v.
  for (const r of analysis.references) {
    if (r.name !== newName || !isAncestorOrSelf(v.scope, r.scope)) continue;
    if (!r.variable || isAncestorOrSelf(r.variable.scope, v.scope)) {
      return `"${newName}" is already used inside the scope of "${v.name}" and would refer to it after the rename.`;
    }
  }
  return null;
}
