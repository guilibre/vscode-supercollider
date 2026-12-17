import { MARKER } from "./sclang";

/**
 * sclang code that writes the class library (classes, superclasses, class and
 * instance methods with argument names and defaults) as JSON to `path`, then
 * posts "@@vscode introspection <path>".
 *
 * JSON shape:
 *   { version, classes: [ { n: name, s: superclass, f: file, c: charPos,
 *                           cm: [method], im: [method] } ] }
 *   method: { n: name, p: positional arg count, a: [[argName, default], ...],
 *             v: 1 if varargs, c: charPos, f: file (only if not the class's file) }
 *   `a` lists the positional args, then the vararg (if v), then the keyword
 *   vararg (SuperCollider 3.14+), if any.
 */
export function introspectionCode(path: string): string {
  const p = JSON.stringify(path); // JSON escaping is valid SC string escaping
  return `{
var path = ${p};
var esc = { |s|
  s = s.asString;
  s = s.replace("\\\\", "\\\\\\\\");
  s = s.replace("\\"", "\\\\\\"");
  s = s.replace("\\n", "\\\\n");
  s = s.replace("\\t", "\\\\t");
  s = s.replace("\\r", "\\\\r");
  s
};
var methodJson = { |m, classFile|
  var names = m.argNames ? [];
  var frame = m.prototypeFrame ? [];
  var args = Array.fill(max(names.size - 1, 0), { |k|
    var d = frame[k + 1];
    var ds = if (d.isNil) { "" } { d.asCompileString };
    if (ds.size > 40) { ds = ds.keep(40) ++ "..." };
    "[\\"" ++ esc.(names[k + 1]) ++ "\\",\\"" ++ esc.(ds) ++ "\\"]"
  });
  "{\\"n\\":\\"" ++ esc.(m.name) ++ "\\",\\"p\\":" ++ max(m.numArgs - 1, 0)
    ++ ",\\"a\\":[" ++ args.join(",") ++ "]"
    ++ (if (m.varArgs) { ",\\"v\\":1" } { "" })
    ++ ",\\"c\\":" ++ (m.charPos ? 0)
    ++ (if (m.filenameSymbol.notNil and: { m.filenameSymbol != classFile }) {
      ",\\"f\\":\\"" ++ esc.(m.filenameSymbol) ++ "\\""
    } { "" }) ++ "}"
};
File.use(path, "w", { |f|
  var first = true;
  f.write("{\\"version\\":\\"" ++ esc.(Main.version) ++ "\\",\\"classes\\":[");
  Class.allClasses.do { |c|
    if (c.isMetaClass.not) {
      var cm = c.class.methods ? [];
      var im = c.methods ? [];
      var sup = c.superclass;
      var file = c.filenameSymbol;
      if (first.not) { f.write(",") };
      first = false;
      f.write("{\\"n\\":\\"" ++ c.name ++ "\\",\\"s\\":\\""
        ++ (if (sup.isNil) { "" } { sup.name.asString })
        ++ "\\",\\"f\\":\\"" ++ esc.(file ? "") ++ "\\",\\"c\\":" ++ (c.charPos ? 0)
        ++ ",\\"cm\\":[" ++ cm.collect { |m| methodJson.(m, file) }.join(",")
        ++ "],\\"im\\":[" ++ im.collect { |m| methodJson.(m, file) }.join(",") ++ "]}");
    };
  };
  f.write("]}");
});
(${JSON.stringify(MARKER)} ++ "introspection " ++ path).postln;
}.value;`;
}

/** Parses "introspection <path>"; returns the path or null. */
export function parseIntrospectionMessage(message: string): string | null {
  const m = /^introspection (.+)$/.exec(message);
  return m ? m[1]!.trim() : null;
}

// --- JSON written by introspectionCode -------------------------------------

interface RawMethod {
  /** name */
  n: string;
  /** number of positional args */
  p?: number;
  /** [name, default as compile string] */
  a?: [string, string][];
  /** 1 if the method takes varargs */
  v?: number;
  /** character offset of the definition in its file */
  c?: number;
  /** file, when not the class's file (class extensions) */
  f?: string;
}

interface RawClass {
  n: string;
  s?: string;
  f?: string;
  c?: number;
  cm?: RawMethod[];
  im?: RawMethod[];
}

interface RawLibrary {
  version?: string;
  classes?: RawClass[];
}

// --- index -------------------------------------------------------------------

export interface MethodArg {
  name: string;
  /** Default value as SuperCollider code; "" when none. */
  default: string;
  kind: "positional" | "rest" | "keywords";
}

/** Where something is defined: a .sc file and a character offset in it. */
export interface SourceLocation {
  file: string;
  charPos: number;
}

export interface MethodInfo {
  name: string;
  /** Class that defines the method. */
  owner: string;
  args: MethodArg[];
  varArgs: boolean;
  location: SourceLocation | null;
}

export interface ClassInfo {
  name: string;
  superclass: string | null;
  location: SourceLocation | null;
  classMethods: Map<string, MethodInfo>;
  instanceMethods: Map<string, MethodInfo>;
}

/**
 * An index over the JSON produced by introspectionCode, with inheritance lookups.
 */
export class ClassLibrary {
  readonly version: string;
  readonly classes = new Map<string, ClassInfo>();
  private instanceIdx: Map<string, MethodInfo[]> | null = null;

  constructor(data: RawLibrary) {
    this.version = data.version ?? "";
    for (const c of data.classes ?? []) {
      this.classes.set(c.n, {
        name: c.n,
        superclass: c.s || null,
        location: c.f ? { file: c.f, charPos: c.c ?? 0 } : null,
        classMethods: new Map(
          (c.cm ?? []).map((m) => [m.n, toMethod(m, c.n, c.f)]),
        ),
        instanceMethods: new Map(
          (c.im ?? []).map((m) => [m.n, toMethod(m, c.n, c.f)]),
        ),
      });
    }
  }

  static fromJSON(text: string): ClassLibrary {
    return new ClassLibrary(JSON.parse(text) as RawLibrary);
  }

  hasClass(name: string): boolean {
    return this.classes.has(name);
  }

  /** The class and its superclasses, nearest first. */
  ancestry(name: string): ClassInfo[] {
    const chain: ClassInfo[] = [];
    const seen = new Set<string>();
    let c = this.classes.get(name);
    while (c && !seen.has(c.name)) {
      seen.add(c.name);
      chain.push(c);
      c = c.superclass ? this.classes.get(c.superclass) : undefined;
    }
    return chain;
  }

  /** Class methods visible on `className` (own first). */
  classMethods(className: string): MethodInfo[] {
    return collectVisible(this.ancestry(className), "classMethods");
  }

  /** Instance methods visible on instances of `className`. */
  instanceMethods(className: string): MethodInfo[] {
    return collectVisible(this.ancestry(className), "instanceMethods");
  }

  findClassMethod(className: string, name: string): MethodInfo | null {
    for (const c of this.ancestry(className)) {
      const m = c.classMethods.get(name);
      if (m) return m;
    }
    return null;
  }

  findInstanceMethod(className: string, name: string): MethodInfo | null {
    for (const c of this.ancestry(className)) {
      const m = c.instanceMethods.get(name);
      if (m) return m;
    }
    return null;
  }

  /** Every instance method named `name`, in any class (receiver unknown). */
  instanceMethodsNamed(name: string): MethodInfo[] {
    return this.instanceIndex().get(name) ?? [];
  }

  /** One entry per instance method name across the library, for unknown receivers. */
  allInstanceMethodNames(): string[] {
    return [...this.instanceIndex().keys()];
  }

  private instanceIndex(): Map<string, MethodInfo[]> {
    if (!this.instanceIdx) {
      const idx = new Map<string, MethodInfo[]>();
      for (const c of this.classes.values()) {
        for (const m of c.instanceMethods.values()) {
          let list = idx.get(m.name);
          if (!list) idx.set(m.name, (list = []));
          list.push(m);
        }
      }
      this.instanceIdx = idx;
    }
    return this.instanceIdx;
  }
}

function toMethod(
  m: RawMethod,
  owner: string,
  classFile: string | undefined,
): MethodInfo {
  const file = m.f || classFile;
  const raw = m.a ?? [];
  const positional =
    typeof m.p === "number" ? m.p : raw.length - (m.v ? 1 : 0);
  return {
    name: m.n,
    owner,
    args: raw.map(([name, def], i) => ({
      name,
      default: i < positional ? def : "",
      kind:
        i < positional
          ? "positional"
          : i === positional && m.v
            ? "rest"
            : "keywords",
    })),
    varArgs: !!m.v,
    location: file ? { file, charPos: m.c ?? 0 } : null,
  };
}

function collectVisible(
  chain: ClassInfo[],
  key: "classMethods" | "instanceMethods",
): MethodInfo[] {
  const out = new Map<string, MethodInfo>();
  for (const c of chain) {
    for (const m of c[key].values()) {
      if (!out.has(m.name)) out.set(m.name, m);
    }
  }
  return [...out.values()];
}

/** "freq: 440", "...args" or "kwargs" */
export function formatArg(a: MethodArg): string {
  if (a.kind === "rest") return `...${a.name}`;
  return a.default !== "" && a.default !== "nil"
    ? `${a.name}: ${a.default}`
    : a.name;
}

/** "freq: 440, phase: 0, ...args" */
export function formatArgs(method: MethodInfo): string {
  return method.args.map(formatArg).join(", ");
}
