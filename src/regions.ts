import { tokenize } from "./lexer";

export interface Region {
  start: number;
  /** Exclusive; covers the closing paren. */
  end: number;
}

/**
 * Finds the code block to evaluate around `offset`, as the SuperCollider IDE does:
 * the top-level parenthesized region containing the cursor, where the `(` is the
 * first token on its line. Parens inside strings, symbols and comments are ignored.
 *
 * Returns { start, end } (end exclusive, covering the closing paren) or null when the
 * cursor is not inside such a region.
 */
export function findRegion(src: string, offset: number): Region | null {
  const tokens = tokenize(src);
  let depth = 0;
  let regionStart = -1;
  let lineStart = true; // no significant token yet on the current line

  for (const t of tokens) {
    if (t.type === "newline") {
      lineStart = true;
      continue;
    }
    if (t.type === "ws") continue;

    if (t.type === "open") {
      if (depth === 0 && t.text === "(" && lineStart) {
        regionStart = t.start;
      }
      depth++;
    } else if (t.type === "close" && depth > 0) {
      depth--;
      if (depth === 0 && regionStart >= 0) {
        const end = t.start + 1;
        if (offset >= regionStart && offset <= end) {
          return { start: regionStart, end };
        }
        regionStart = -1;
      }
    }
    if (depth === 0 && t.type !== "close") {
      regionStart = -1;
    }
    if (t.start > offset && depth === 0) break;
    lineStart = false;
  }
  return null;
}
