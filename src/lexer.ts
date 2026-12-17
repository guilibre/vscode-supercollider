/**
 * A small, lossless SuperCollider lexer: concatenating the `text` of every
 * token gives back the input exactly.
 *
 * Token types:
 *   newline     \n or \r\n (never inside strings or comments)
 *   ws          spaces and tabs
 *   lineComment // ...
 *   blockComment /* ... *\/  (nests, may span lines)
 *   string      "..." (may span lines)
 *   symbol      'sym', \sym, \
 *   char        $a, $\n
 *   number      1, 1.5, 1e3, 2pi, 16rFF, 0xFF, 4s, 3bb
 *   keyword     freq:  (keyword argument: identifier immediately followed by a colon)
 *   ident       lowercase identifier, or _ (partial application)
 *   class       capitalized identifier
 *   primitive   _Primitive
 *   envvar      ~foo
 *   open        ( [ {
 *   close       ) ] }
 *   comma       ,
 *   semicolon   ;
 *   dot         . .. ...
 *   op          run of operator characters, possibly with an adverb: +.x
 *   other       anything else (:, #, `, unknown characters)
 */

export type TokenType =
  | "newline"
  | "ws"
  | "lineComment"
  | "blockComment"
  | "string"
  | "symbol"
  | "char"
  | "number"
  | "keyword"
  | "ident"
  | "class"
  | "primitive"
  | "envvar"
  | "open"
  | "close"
  | "comma"
  | "semicolon"
  | "dot"
  | "op"
  | "other";

export interface Token {
  type: TokenType;
  text: string;
  /** Offset of the first character in the source. */
  start: number;
}

const OP_CHARS = "-+*/%<>=!@&|^?";

const NUMBER_RES = [
  /\d+r[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)?/y, // radix
  /0x[0-9A-Fa-f]+/y, // hex
  /\d+(?:s+|b+)\d*(?![A-Za-z0-9_])/y, // scale degree
  /\d+(?:\.\d+)?(?:e[-+]?\d+)?(?:pi)?/y, // int / float / pi multiple
];

function isIdentStart(c: string | undefined): boolean {
  if (c === undefined) return false;
  return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
}
function isIdentChar(c: string | undefined): boolean {
  return isIdentStart(c) || (c !== undefined && c >= "0" && c <= "9");
}
function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= "0" && c <= "9";
}

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = src.length;

  const push = (type: TokenType, end: number): void => {
    tokens.push({ type, text: src.slice(i, end), start: i });
    i = end;
  };

  // Ends a quoted run started at i (the opening quote), honoring backslash escapes.
  const quoted = (q: string): number => {
    let j = i + 1;
    while (j < n && src[j] !== q) {
      j += src[j] === "\\" ? 2 : 1;
    }
    return Math.min(j + 1, n);
  };

  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];

    if (c === "\n") {
      push("newline", i + 1);
    } else if (c === "\r" && c2 === "\n") {
      push("newline", i + 2);
    } else if (
      c === " " ||
      c === "\t" ||
      c === "\r" ||
      c === "\f" ||
      c === "\v"
    ) {
      let j = i + 1;
      while (
        j < n &&
        (" \t\f\v".includes(src[j]) || (src[j] === "\r" && src[j + 1] !== "\n"))
      )
        j++;
      push("ws", j);
    } else if (c === "/" && c2 === "/") {
      let j = i + 2;
      while (
        j < n &&
        src[j] !== "\n" &&
        !(src[j] === "\r" && src[j + 1] === "\n")
      )
        j++;
      push("lineComment", j);
    } else if (c === "/" && c2 === "*") {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (src[j] === "/" && src[j + 1] === "*") {
          depth++;
          j += 2;
        } else if (src[j] === "*" && src[j + 1] === "/") {
          depth--;
          j += 2;
        } else {
          j++;
        }
      }
      push("blockComment", j);
    } else if (c === '"') {
      push("string", quoted('"'));
    } else if (c === "'") {
      push("symbol", quoted("'"));
    } else if (c === "\\") {
      let j = i + 1;
      if (j < n && isIdentStart(src[j])) {
        while (j < n && isIdentChar(src[j])) j++;
      }
      push("symbol", j);
    } else if (c === "$") {
      if (c2 === "\\" && i + 2 < n) push("char", i + 3);
      else push("char", Math.min(i + 2, n));
    } else if (isDigit(c)) {
      let end = i + 1;
      for (const re of NUMBER_RES) {
        re.lastIndex = i;
        const m = re.exec(src);
        if (m) {
          end = i + m[0].length;
          break;
        }
      }
      push("number", end);
    } else if (c === "~" && c2 !== undefined && isIdentStart(c2)) {
      let j = i + 1;
      while (j < n && isIdentChar(src[j])) j++;
      push("envvar", j);
    } else if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentChar(src[j])) j++;
      const word = src.slice(i, j);
      if (c === "_" && word.length > 1 && word[1] >= "A" && word[1] <= "Z") {
        push("primitive", j);
      } else if (c >= "A" && c <= "Z") {
        push("class", j);
      } else if (src[j] === ":" && src[j + 1] !== ":") {
        push("keyword", j + 1);
      } else {
        push("ident", j);
      }
    } else if (c === "(" || c === "[" || c === "{") {
      push("open", i + 1);
    } else if (c === ")" || c === "]" || c === "}") {
      push("close", i + 1);
    } else if (c === ",") {
      push("comma", i + 1);
    } else if (c === ";") {
      push("semicolon", i + 1);
    } else if (c === ".") {
      let j = i + 1;
      while (j < n && j < i + 3 && src[j] === ".") j++;
      push("dot", j);
    } else if (OP_CHARS.includes(c)) {
      let j = i + 1;
      // Stop before a comment start so `a+//x` keeps its comment.
      while (
        j < n &&
        OP_CHARS.includes(src[j]) &&
        !(src[j] === "/" && (src[j + 1] === "/" || src[j + 1] === "*"))
      )
        j++;
      // Adverb: +.x  *.t  (dot directly followed by a lowercase word)
      if (src[j] === "." && /[a-z]/.test(src[j + 1] || "")) {
        j += 2;
        while (j < n && isIdentChar(src[j])) j++;
      }
      push("op", j);
    } else {
      push("other", i + 1);
    }
  }
  return tokens;
}
