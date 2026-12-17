import { tokenize } from "./lexer";

/** Offsets of one occurrence; `end` is exclusive. */
export interface Occurrence {
  start: number;
  end: number;
}

export const ENV_VAR_RE = /~[a-z][A-Za-z0-9_]*/;
const VALID_NAME = /^~?[a-z][A-Za-z0-9_]*$/;

/**
 * Every use of the environment variable `name` (with its `~`) in `src`.
 * Text inside strings, symbols and comments is not a use.
 */
export function findEnvVar(src: string, name: string): Occurrence[] {
  if (!src.includes(name)) return [];
  return tokenize(src)
    .filter((t) => t.type === "envvar" && t.text === name)
    .map((t) => ({ start: t.start, end: t.start + t.text.length }));
}

/**
 * Normalizes a new name typed in rename: `foo` and `~foo` both give `~foo`.
 * Returns null when it is not a valid environment variable name.
 */
export function normalizeEnvVarName(input: string): string | null {
  const name = input.trim();
  if (!VALID_NAME.test(name)) return null;
  return name.startsWith("~") ? name : `~${name}`;
}

/** Converts offsets to line/character positions, with one pass over the text. */
export function offsetsToPositions(
  src: string,
  offsets: number[],
): { line: number; character: number }[] {
  const sorted = [...offsets].sort((a, b) => a - b);
  const result = new Map<number, { line: number; character: number }>();
  let line = 0;
  let lineStart = 0;
  let i = 0;
  for (const off of sorted) {
    for (; i < off && i < src.length; i++) {
      if (src[i] === "\n") {
        line++;
        lineStart = i + 1;
      }
    }
    result.set(off, { line, character: off - lineStart });
  }
  return offsets.map((o) => result.get(o)!);
}
