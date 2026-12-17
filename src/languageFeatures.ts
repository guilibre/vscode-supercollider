import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import {
  completionContext,
  signatureContext,
  type SignatureContext,
} from "./completionContext";
import {
  ClassLibrary,
  formatArg,
  formatArgs,
  introspectionCode,
  parseIntrospectionMessage,
  type MethodInfo,
  type SourceLocation,
} from "./introspection";
import { helpFileFor, loadClassDoc } from "./schelp";
import type { Sclang } from "./sclang";

const HELP_URL = "https://docs.supercollider.online";
const COMMON_FIRST = new Set(["new", "ar", "kr", "ir", "play", "value"]);
const MAX_VARIANTS = 8;
const MAX_DEFINITIONS = 50;

/** Hides private (prFoo) methods from suggestions. */
const isPublic = (m: MethodInfo): boolean => !/^pr[A-Z]/.test(m.name);

/** The class's parsed .schelp doc, if its defining file and help file can be found. */
function classDoc(lib: ClassLibrary, className: string) {
  const file = lib.classes.get(className)?.location?.file;
  if (!file) return null;
  const helpFile = helpFileFor(file, className);
  return helpFile ? loadClassDoc(helpFile) : null;
}

/** Appends the method's documented discussion and argument descriptions, if any. */
function appendMethodDoc(
  md: vscode.MarkdownString,
  lib: ClassLibrary,
  m: MethodInfo,
): void {
  const doc = classDoc(lib, m.owner)?.methods.get(m.name.toLowerCase());
  if (!doc) return;
  if (doc.discussion) md.appendMarkdown(`\n\n${doc.discussion}`);
  for (const a of m.args) {
    const text = doc.args.get(a.name.toLowerCase());
    if (text) md.appendMarkdown(`\n\n**${a.name}** — ${text}`);
  }
}

/**
 * Completion, signature help and hover, backed by the class library that a
 * running sclang exports. The export is cached, so it also works without sclang.
 */
export function activateLanguageFeatures(
  context: vscode.ExtensionContext,
  sclang: Sclang,
): void {
  const cacheDir = context.globalStorageUri.fsPath;
  const cacheFile = path.join(cacheDir, "classlibrary.json");
  let library: ClassLibrary | null = null;

  const load = (file: string): void => {
    try {
      library = ClassLibrary.fromJSON(fs.readFileSync(file, "utf8"));
      fileCache.clear(); // positions may have changed after a recompile
    } catch {
      // missing or partial cache: keep what we have
    }
  };
  load(cacheFile);

  sclang.on("state", (state) => {
    if (state !== "ready") return;
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
    } catch {
      return;
    }
    sclang.evaluate(introspectionCode(cacheFile), true);
  });
  sclang.on("message", (msg) => {
    const file = parseIntrospectionMessage(msg);
    if (file) load(file);
  });

  const prefixAt = (
    document: vscode.TextDocument,
    position: vscode.Position,
  ): string =>
    document.getText(new vscode.Range(new vscode.Position(0, 0), position));

  // --- completion ------------------------------------------------------
  const methodItem = (m: MethodInfo, rank: number): vscode.CompletionItem => {
    const item = new vscode.CompletionItem(
      { label: m.name, detail: `(${formatArgs(m)})`, description: m.owner },
      vscode.CompletionItemKind.Method,
    );
    item.sortText = `${rank}${COMMON_FIRST.has(m.name) ? 0 : 1}${m.name.endsWith("_") ? 1 : 0}${m.name}`;
    return item;
  };

  const completion: vscode.CompletionItemProvider = {
    provideCompletionItems(document, position) {
      const lib = library;
      if (!lib) return undefined;
      const ctx = completionContext(prefixAt(document, position));
      if (!ctx) return undefined;

      if (ctx.kind === "class") {
        return [...lib.classes.values()].map((c) => {
          const item = new vscode.CompletionItem(
            { label: c.name, description: c.superclass || "" },
            vscode.CompletionItemKind.Class,
          );
          return item;
        });
      }

      if (ctx.kind === "classMethod") {
        if (!lib.hasClass(ctx.className)) return undefined;
        return lib
          .classMethods(ctx.className)
          .filter(isPublic)
          .map((m) => methodItem(m, rankOf(ctx.className, m.owner)));
      }

      // instance methods
      const receiver = ctx.className;
      if (receiver && lib.hasClass(receiver)) {
        return lib
          .instanceMethods(receiver)
          .filter(isPublic)
          .map((m) => methodItem(m, rankOf(receiver, m.owner)));
      }
      return lib
        .allInstanceMethodNames()
        .map((name) => lib.instanceMethodsNamed(name))
        .filter((variants) => variants[0] && isPublic(variants[0]))
        .map((variants) => {
          const first = variants[0]!;
          const item = methodItem(first, 1);
          if (variants.length > 1) {
            item.label = {
              label: first.name,
              description: `${variants.length} classes`,
            };
          }
          return item;
        });
    },
  };

  // --- signature help ---------------------------------------------------
  const signature: vscode.SignatureHelpProvider = {
    provideSignatureHelp(document, position) {
      const lib = library;
      if (!lib) return undefined;
      const ctx = signatureContext(prefixAt(document, position));
      if (!ctx) return undefined;

      let methods: MethodInfo[] = [];
      let label = "";
      if (ctx.kind === "classMethod") {
        const m = lib.findClassMethod(ctx.className, ctx.methodName);
        if (m) methods = [m];
        label = `${ctx.className}.${ctx.methodName}`;
      } else if (ctx.className && lib.hasClass(ctx.className)) {
        const m = lib.findInstanceMethod(ctx.className, ctx.methodName);
        if (m) methods = [m];
      } else {
        methods = lib
          .instanceMethodsNamed(ctx.methodName)
          .slice(0, MAX_VARIANTS);
      }
      if (methods.length === 0) return undefined;

      const help = new vscode.SignatureHelp();
      help.signatures = methods.map((m) => {
        const head = label || `${m.owner}:${m.name}`;
        const parts = m.args.map(formatArg);
        let text = `${head}(`;
        const params = parts.map((p, i) => {
          const start = text.length;
          text += p;
          const end = text.length;
          if (i < parts.length - 1) text += ", ";
          return new vscode.ParameterInformation([start, end]);
        });
        text += ")";
        const sig = new vscode.SignatureInformation(text);
        sig.parameters = params;
        sig.activeParameter = activeParam(m, ctx);
        return sig;
      });
      help.activeSignature = 0;
      help.activeParameter = help.signatures[0]?.activeParameter ?? 0;
      return help;
    },
  };

  // --- hover -------------------------------------------------------------
  const hover: vscode.HoverProvider = {
    provideHover(document, position) {
      const lib = library;
      if (!lib) return undefined;
      const range = document.getWordRangeAtPosition(
        position,
        /[A-Za-z_][A-Za-z0-9_]*/,
      );
      if (!range) return undefined;
      const word = document.getText(range);
      const before = document
        .lineAt(position.line)
        .text.slice(0, range.start.character);

      const md = new vscode.MarkdownString();
      const classDot = /([A-Z][A-Za-z0-9_]*)\.$/.exec(before);
      const className = classDot?.[1];
      if (className && lib.hasClass(className)) {
        const m = lib.findClassMethod(className, word);
        if (!m) return undefined;
        md.appendCodeblock(
          `${className}.${m.name}(${formatArgs(m)})`,
          "supercollider",
        );
        if (m.owner !== className)
          md.appendMarkdown(`defined in **${m.owner}**`);
        appendMethodDoc(md, lib, m);
        return new vscode.Hover(md, range);
      }
      if (/\.$/.test(before)) {
        const variants = lib.instanceMethodsNamed(word);
        const first = variants[0];
        if (!first) return undefined;
        md.appendCodeblock(
          `${first.owner}:${word}(${formatArgs(first)})`,
          "supercollider",
        );
        if (variants.length > 1) {
          const owners = variants.map((m) => m.owner);
          const shown = owners.slice(0, 10).join(", ");
          md.appendMarkdown(
            `Defined in ${variants.length} classes: ${shown}${owners.length > 10 ? ", …" : ""}`,
          );
        }
        appendMethodDoc(md, lib, first);
        return new vscode.Hover(md, range);
      }
      const cls = lib.classes.get(word);
      if (cls) {
        const chain = lib.ancestry(word).map((c) => c.name);
        md.appendMarkdown(
          `**${chain[0]}**${chain.length > 1 ? " : " + chain.slice(1).join(" : ") : ""}\n\n`,
        );
        const doc = classDoc(lib, word);
        if (doc?.summary) md.appendMarkdown(`*${doc.summary}*\n\n`);
        if (doc?.description) md.appendMarkdown(`${doc.description}\n\n`);
        const own = [...cls.classMethods.values()].filter(isPublic);
        if (own.length) {
          md.appendCodeblock(
            own
              .slice(0, 8)
              .map((m) => `${word}.${m.name}(${formatArgs(m)})`)
              .join("\n"),
            "supercollider",
          );
        }
        md.appendMarkdown(`[Help](${HELP_URL}/Classes/${word}.html)`);
        return new vscode.Hover(md, range);
      }
      return undefined;
    },
  };

  // --- go to definition ------------------------------------------------
  const definition: vscode.DefinitionProvider = {
    provideDefinition(document, position) {
      const lib = library;
      if (!lib) return undefined;
      const range = document.getWordRangeAtPosition(
        position,
        /[A-Za-z_][A-Za-z0-9_]*/,
      );
      if (!range) return undefined;
      const word = document.getText(range);
      // What the word is, judged as if the cursor were at its end.
      const ctx = completionContext(prefixAt(document, range.end));

      let targets: (SourceLocation | null)[] = [];
      if (ctx?.kind === "class") {
        targets = [lib.classes.get(word)?.location ?? null];
      } else if (ctx?.kind === "classMethod") {
        targets = [lib.findClassMethod(ctx.className, word)?.location ?? null];
      } else if (ctx?.kind === "instanceMethod") {
        const known = ctx.className
          ? lib.findInstanceMethod(ctx.className, word)
          : null;
        targets = known
          ? [known.location]
          : lib
              .instanceMethodsNamed(word)
              .slice(0, MAX_DEFINITIONS)
              .map((m) => m.location);
      }
      return targets
        .filter((t): t is SourceLocation => t !== null)
        .map(toLocation)
        .filter((l): l is vscode.Location => l !== null);
    },
  };

  const selector = "supercollider";
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(selector, completion, "."),
    vscode.languages.registerSignatureHelpProvider(selector, signature, {
      triggerCharacters: ["(", ","],
      retriggerCharacters: [",", ":"],
    }),
    vscode.languages.registerHoverProvider(selector, hover),
    vscode.languages.registerDefinitionProvider(selector, definition),
  );
}

/** 0 for the class's own methods, 1 for inherited ones, 2 for Object's. */
function rankOf(className: string, owner: string): number {
  if (owner === className) return 0;
  if (owner === "Object" || owner === "Class") return 2;
  return 1;
}

/** Index of the parameter to highlight. */
function activeParam(m: MethodInfo, ctx: SignatureContext): number {
  if (ctx.keyword) {
    const k = m.args.findIndex((a) => a.name === ctx.keyword);
    if (k >= 0) return k;
  }
  const rest = m.args.findIndex((a) => a.kind === "rest");
  if (rest >= 0 && ctx.argIndex >= rest) return rest;
  return Math.min(ctx.argIndex, Math.max(m.args.length - 1, 0));
}

/** Files already read for go-to-definition, by path. */
const fileCache = new Map<string, string>();

/**
 * A Location for a definition. sclang's charPos is a character offset; the
 * position is moved past leading whitespace so it lands on the name.
 */
function toLocation(loc: SourceLocation): vscode.Location | null {
  let text = fileCache.get(loc.file);
  if (text === undefined) {
    try {
      text = fs.readFileSync(loc.file, "utf8");
    } catch {
      return null;
    }
    fileCache.set(loc.file, text);
  }
  let offset = Math.min(loc.charPos, text.length);
  while (offset < text.length && /[ \t]/.test(text[offset]!)) offset++;
  const before = text.slice(0, offset);
  const line = (before.match(/\n/g) ?? []).length;
  const col = offset - (before.lastIndexOf("\n") + 1);
  return new vscode.Location(
    vscode.Uri.file(loc.file),
    new vscode.Position(line, col),
  );
}
