/**
 * Dendra — lexer: source text to a token stream.
 *
 * # ⭐ Why a second copy of a lexer exists here at all
 *
 * The spec (`buhera-west/web/docs/sources/dendra-grammer.md` §0) plans *"one language, two
 * compilers"*: a TypeScript playground compiler in buhera-west's `web/`, and a Rust compiler
 * that is final. This is a third host of the first stage, and it is allowed for the same reason
 * the playground is — **the spec and its conformance corpus are canonical**, and any copy that
 * lexes the corpus identically is a valid host of stage ①. `dendra.test.mjs` holds the corpus
 * script and the donor's exact token stream for it, so a drift between the two copies is a
 * failing test rather than a disagreement nobody notices.
 *
 * ⚠️ The other choice — importing the donor's `.ts` across repositories — was rejected for the
 * reason `lib/gdc/engine.js` gives about a cross-repository path dependency: CI checks out one
 * repository. And this web app does not compile TypeScript.
 *
 * Donor: `buhera-west/web/src/dendra/lexer.ts` at `ffa02c99daad7c71f9847c1766b2678f256a6820`.
 *
 * # What is ported exactly, including what the spec says otherwise
 *
 * Every branch of the donor, in the donor's order, with the donor's messages:
 *
 * - whitespace (` `, `\t`, `\r`, `\n`) is skipped; `#` runs to the end of the line;
 * - punctuation `( ) [ ] , : =` is one token each;
 * - `"…"` is a string, ending at the next quote **or the end of the line**, with no escapes; an
 *   unclosed one is `unterminated string` and still emits its token;
 * - a number is digits with an optional fraction, and an optional leading `-` **only when a
 *   digit follows** (so `-x` is an error at `-`, not a negative identifier);
 * - letters straight after a number are its unit: `m` and `km` give a `length`; anything else is
 *   `unknown unit '…' (use m or km)` and the token is still emitted as a `length` in `m`;
 * - a word is a keyword when [`KEYWORDS`] holds it, else an `ident`;
 * - any other character is `unexpected character '…'` and is skipped.
 *
 * ⚠️ **No exponent.** Spec §2 says a number may carry *"optional exponent"*; the donor lexer
 * does not read one, so `1e3` lexes as `1` followed by the unknown unit `e3`. This copy does the
 * same. Fixing it here alone would make the two playground hosts disagree on a corpus script;
 * the fix belongs in the spec's corpus first, then in both.
 *
 * # Diagnostics
 *
 * `{ severity: "error", message, pos, line, col }` — the donor's shape. `index.js` converts them
 * to the executor's `{ line, column, length }` at the boundary, so this file stays comparable
 * line for line with its donor.
 */

import { KEYWORDS } from "./token.js";

const isDigit = (c) => c >= "0" && c <= "9";
const isAlpha = (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
const isAlnum = (c) => isAlpha(c) || isDigit(c);

const PUNCT = Object.freeze({
  "(": "lparen",
  ")": "rparen",
  "[": "lbrack",
  "]": "rbrack",
  ",": "comma",
  ":": "colon",
  "=": "equals",
});

/**
 * Lex a Dendra source.
 *
 * Returns `{ tokens, diagnostics }`. The last token is always `eof`, even after errors: a later
 * stage can always find the end without checking the length first.
 */
export function lex(src) {
  const source = String(src ?? "");
  const tokens = [];
  const diagnostics = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const peek = (k = 0) => source[i + k] ?? "";
  const advance = () => {
    const c = source[i++];
    if (c === "\n") {
      line++;
      col = 1;
    } else {
      col++;
    }
    return c;
  };
  const emit = (kind, text, pos, l, c, extra = {}) =>
    tokens.push({ kind, text, pos, line: l, col: c, ...extra });

  while (i < source.length) {
    const c = peek();

    if (c === " " || c === "\t" || c === "\r" || c === "\n") {
      advance();
      continue;
    }
    if (c === "#") {
      while (i < source.length && peek() !== "\n") advance();
      continue;
    }

    const pos = i;
    const l = line;
    const cc = col;

    if (PUNCT[c]) {
      advance();
      emit(PUNCT[c], c, pos, l, cc);
      continue;
    }

    // string literal — "…" (import paths). No escapes in v0.
    if (c === '"') {
      advance(); // opening quote
      let text = "";
      while (i < source.length && peek() !== '"' && peek() !== "\n") text += advance();
      if (peek() === '"') advance();
      else diagnostics.push({ severity: "error", message: "unterminated string", pos, line: l, col: cc });
      // ⚠️ The donor writes `value: undefined` on a string token. Kept, so a token compared
      // key-for-key against the donor's has the same keys.
      emit("string", text, pos, l, cc, { value: undefined });
      continue;
    }

    // number / length — optional leading '-' only when a digit follows
    if (isDigit(c) || (c === "-" && isDigit(peek(1)))) {
      let text = "";
      if (peek() === "-") text += advance();
      while (i < source.length && isDigit(peek())) text += advance();
      if (peek() === ".") {
        text += advance();
        while (i < source.length && isDigit(peek())) text += advance();
      }
      const value = parseFloat(text);
      if (isAlpha(peek())) {
        let unit = "";
        while (i < source.length && isAlnum(peek())) unit += advance();
        if (unit === "m" || unit === "km") {
          emit("length", text + unit, pos, l, cc, { value, unit });
        } else {
          diagnostics.push({
            severity: "error",
            message: `unknown unit '${unit}' (use m or km)`,
            pos,
            line: l,
            col: cc,
          });
          emit("length", text + unit, pos, l, cc, { value, unit: "m" });
        }
      } else {
        emit("number", text, pos, l, cc, { value });
      }
      continue;
    }

    // identifier / keyword
    if (isAlpha(c)) {
      let text = "";
      while (i < source.length && isAlnum(peek())) text += advance();
      emit(KEYWORDS.has(text) ? "kw" : "ident", text, pos, l, cc);
      continue;
    }

    diagnostics.push({ severity: "error", message: `unexpected character '${c}'`, pos, line: l, col: cc });
    advance();
  }

  emit("eof", "", i, line, col);
  return { tokens, diagnostics };
}

/**
 * The donor's human-readable token dump (`index.ts:dumpTokens`), one token per line:
 * `line:col  kind    text  (value[unit])`. Ported so the sandbox and the weather workbench
 * show the same text the buhera-west playground's "Compiled" tab shows.
 */
export function dumpTokens(tokens) {
  return tokens
    .filter((t) => t.kind !== "eof")
    .map((t) => {
      const where = `${String(t.line).padStart(3)}:${String(t.col).padStart(2)}`;
      const ann =
        t.unit !== undefined ? `  (${t.value}${t.unit})` : t.value !== undefined ? `  (${t.value})` : "";
      return `${where}  ${t.kind.padEnd(7)} ${t.text}${ann}`;
    })
    .join("\n");
}
