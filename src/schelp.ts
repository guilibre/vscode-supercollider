import * as fs from "fs";
import * as path from "path";

export interface MethodDoc {
  /** First paragraph after the method:: line, before its arguments. */
  discussion: string;
  /** Argument name (lowercase) -> description, as Markdown. */
  args: Map<string, string>;
}

export interface ClassDoc {
  summary: string;
  /** First paragraph of the description, as Markdown. */
  description: string;
  /** Method name -> doc. Class and instance methods share one namespace, as schelp does. */
  methods: Map<string, MethodDoc>;
}

/**
 * HelpSource/Classes/<name>.schelp is a sibling of the SCClassLibrary tree
 * that the class file came from, regardless of how deep the file is nested.
 */
export function helpFileFor(
  classLibraryFile: string,
  className: string,
): string | null {
  let dir = path.dirname(classLibraryFile);
  for (;;) {
    if (path.basename(dir) === "SCClassLibrary") {
      return path.join(
        path.dirname(dir),
        "HelpSource",
        "Classes",
        `${className}.schelp`,
      );
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null; // reached the filesystem root
    dir = parent;
  }
}

const DIRECTIVE_RE = /^([A-Za-z]+)::\s*(.*)$/;

function matchDirective(line: string): RegExpExecArray | null {
  return DIRECTIVE_RE.exec(line.trim());
}

/** Lines from `start` up to (not including) the next blank line or directive. */
function firstParagraph(
  lines: string[],
  start: number,
): { text: string; next: number } {
  const out: string[] = [];
  let i = start;
  while (i < lines.length && lines[i]!.trim() === "") i++; // skip leading blanks
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === "") {
      i++;
      break;
    }
    if (matchDirective(line)) break;
    out.push(line.trim());
  }
  return { text: out.join(" "), next: i };
}

/** Converts the schelp inline markup that can show up in a short excerpt to Markdown. */
function inlineToMarkdown(text: string): string {
  return text
    .replace(/code::([\s\S]*?)::/g, (_, s: string) => `\`${s.trim()}\``)
    .replace(/teletype::([\s\S]*?)::/g, (_, s: string) => `\`${s.trim()}\``)
    .replace(/strong::([\s\S]*?)::/g, (_, s: string) => `**${s.trim()}**`)
    .replace(/emphasis::([\s\S]*?)::/g, (_, s: string) => `*${s.trim()}*`)
    .replace(/note::([\s\S]*?)::/g, (_, s: string) => `_Note: ${s.trim()}_`)
    .replace(
      /link::([^:#]+)(?:#([^:]*))?::/g,
      (_, p: string, anchor?: string) => {
        if (anchor?.trim()) return anchor.trim();
        return p.split("/").pop() ?? p;
      },
    )
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Best-effort parse of a .schelp file: summary, the description's first
 * paragraph, and each method's first paragraph and argument descriptions.
 * Multi-paragraph discussions, examples and `copymethod::` (doc shared with
 * another class) are not resolved — callers fall back to signatures only.
 */
export function parseSchelp(text: string): ClassDoc {
  const lines = text.split(/\r?\n/);
  let summary = "";
  let description = "";
  const methods = new Map<string, MethodDoc>();
  let i = 0;

  while (i < lines.length) {
    const m = matchDirective(lines[i]!);
    if (!m) {
      i++;
      continue;
    }
    const name = m[1]!.toLowerCase();
    const rest = m[2]!;

    if (name === "summary") {
      summary = inlineToMarkdown(rest);
      i++;
    } else if (name === "description") {
      const para = firstParagraph(lines, i + 1);
      description = inlineToMarkdown(para.text);
      i = para.next;
    } else if (name === "method") {
      const names = rest
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const disc = firstParagraph(lines, i + 1);
      i = disc.next;
      const args = new Map<string, string>();
      for (;;) {
        const dm = i < lines.length ? matchDirective(lines[i]!) : null;
        if (!dm) {
          if (i >= lines.length) break;
          i++;
          continue;
        }
        const dname = dm[1]!.toLowerCase();
        if (dname === "argument") {
          const argName = dm[2]!.trim().toLowerCase();
          const argText = firstParagraph(lines, i + 1);
          args.set(argName, inlineToMarkdown(argText.text));
          i = argText.next;
        } else if (dname === "returns" || dname === "discussion") {
          i = firstParagraph(lines, i + 1).next;
        } else {
          break; // next method::, a section header, etc.
        }
      }
      const doc: MethodDoc = { discussion: inlineToMarkdown(disc.text), args };
      for (const n of names) methods.set(n, doc);
    } else {
      i++;
    }
  }

  return { summary, description, methods };
}

const cache = new Map<string, ClassDoc | null>();

export function loadClassDoc(helpFile: string): ClassDoc | null {
  let doc = cache.get(helpFile);
  if (doc === undefined) {
    try {
      doc = parseSchelp(fs.readFileSync(helpFile, "utf8"));
    } catch {
      doc = null;
    }
    cache.set(helpFile, doc);
  }
  return doc;
}
