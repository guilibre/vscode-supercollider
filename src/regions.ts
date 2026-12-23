import { tokenize } from "./lexer";

export interface Region {
  start: number;
  /** Exclusive; covers the closing paren. */
  end: number;
}

/**
 * Finds every evaluation region in `src`, as the SuperCollider IDE does: a
 * top-level parenthesized block whose `(` is the first token on its line.
 * Parens inside strings, symbols and comments are ignored.
 */
export function findRegions(src: string): Region[] {
  const regions: Region[] = [];
  let depth = 0;
  let regionStart = -1;
  let lineStart = true; // no significant token yet on the current line

  for (const t of tokenize(src)) {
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
        regions.push({ start: regionStart, end: t.start + 1 });
        regionStart = -1;
      }
    }
    if (depth === 0 && t.type !== "close") {
      regionStart = -1;
    }
    lineStart = false;
  }
  return regions;
}

/**
 * Finds the region containing `offset` (the parens themselves included).
 *
 * Returns { start, end } (end exclusive, covering the closing paren) or null when the
 * cursor is not inside such a region.
 */
export function findRegion(src: string, offset: number): Region | null {
  return (
    findRegions(src).find((r) => offset >= r.start && offset <= r.end) ?? null
  );
}
