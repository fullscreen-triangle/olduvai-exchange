/**
 * CyneScript lexer: source text to tokens, with a position on every one.
 *
 * # Where this comes from
 *
 * A port of `sighthound/cynegeticus/compiler/src/lexer.ts`, which is one of the two pieces of
 * that compiler that are real — the other is its parser. (Its validator, code generator and
 * test file do not exist; `notes/22` §4 records that nothing in the repository was ever run.)
 * The token vocabulary below is the donor's, so a script the donor's grammar describes lexes
 * the same way here.
 *
 * # ⚠️ Four donor behaviours that were bugs, and what replaces each
 *
 * 1. **Units never lexed.** The donor lower-cases an identifier before looking it up, against a
 *    table whose unit keys are `"Hz"`, `"THz"`, `"K"`, `"Pa"`, `"hPa"`. A lower-cased `hz` is
 *    not `Hz`, so those five could never match. *Replacement:* units are matched
 *    **case-sensitively** — `K` is kelvin, `k` is a name.
 * 2. **Units reserved everywhere.** `m`, `K`, `cm` and the rest were keywords in every
 *    position, so no variable could be called `m`. *Replacement:* a unit is recognised only
 *    **directly after a number, on the same line**. `10 m` is ten metres; `m = 3` is an
 *    assignment.
 * 3. **`S(` never lexed.** The donor has a token type for the coordinate constructor and no
 *    table entry that produces it, so `S(0.4, 0.5, 0.6)` reached the parser as an ordinary
 *    identifier and every coordinate literal failed. *Replacement:* an `S` followed by `(` is
 *    the constructor; any other `S` is a name.
 * 4. **Unknown characters vanished.** The donor advanced past a character it did not recognise
 *    and returned nothing. *Replacement:* a diagnostic with its line and column. A character
 *    silently dropped is an instruction silently not followed.
 *
 * # ⭐ Words added to the donor's vocabulary, and why each is needed
 *
 * `to`, `step`, `end` — the donor parser *consumes* `TokenType.TO` and `TokenType.STEP`, which
 * its own type file does not define, and gives a block no terminator at all. A loop could not
 * be written. `load`, `ledger`, `track`, `satellites` — the verbs that reach real data here
 * (`interpreter.js`). Nothing else is added: `features`, `metres`, `degrees`, `number` and
 * `string` are read contextually by the parser, so they stay available as names.
 *
 * # ⚠️ Pure
 *
 * Text in, `{ tokens, diagnostics }` out. No clock, no RNG, no I/O.
 */

/** Token types. Keyword tokens use the keyword, upper-cased, as their type. */
export const T = Object.freeze({
  NUMBER: "NUMBER",
  STRING: "STRING",
  IDENTIFIER: "IDENTIFIER",
  UNIT: "UNIT",
  S: "S",
  EQUALS: "EQUALS",
  COLON: "COLON",
  LPAREN: "LPAREN",
  RPAREN: "RPAREN",
  LBRACE: "LBRACE",
  RBRACE: "RBRACE",
  LBRACKET: "LBRACKET",
  RBRACKET: "RBRACKET",
  COMMA: "COMMA",
  DOT: "DOT",
  PLUS: "PLUS",
  MINUS: "MINUS",
  STAR: "STAR",
  SLASH: "SLASH",
  PERCENT: "PERCENT",
  LT: "LT",
  GT: "GT",
  LTE: "LTE",
  GTE: "GTE",
  EQ: "EQ",
  NEQ: "NEQ",
  AND: "AND",
  OR: "OR",
  NOT: "NOT",
  EOF: "EOF",
});

/**
 * Keywords, matched case-insensitively as the donor does.
 *
 * The first block is the donor's own list, less the units (see the header) and less `action`
 * and `while`, which it reserved and its parser never read. The second is the additions.
 */
export const KEYWORDS = Object.freeze([
  "declare", "const", "partition", "satellite", "constellation", "measure", "atmosphere",
  "entropy", "resolve", "position", "triangulate", "validate", "circular", "closure", "against",
  "known", "accuracy", "check", "target", "emit", "log", "output", "show", "from", "at", "store",
  "into", "with", "of", "count", "altitude", "rmse", "here", "in", "do", "if", "else", "for",
  "vibrational", "rotational", "translational", "collisional", "energy", "coord", "measurement",
  // Added — see the header.
  "to", "step", "end", "load", "ledger", "track", "satellites",
]);

const KEYWORD_SET = new Set(KEYWORDS);

/** Units, exactly as written. `K` and `k` are different words. */
export const UNITS = Object.freeze(["cm", "mm", "m", "km", "Hz", "THz", "K", "Pa", "hPa"]);

const UNIT_SET = new Set(UNITS);

const SINGLE = Object.freeze({
  "(": T.LPAREN,
  ")": T.RPAREN,
  "{": T.LBRACE,
  "}": T.RBRACE,
  "[": T.LBRACKET,
  "]": T.RBRACKET,
  ",": T.COMMA,
  ".": T.DOT,
  ":": T.COLON,
  "+": T.PLUS,
  "-": T.MINUS,
  "*": T.STAR,
  "/": T.SLASH,
  "%": T.PERCENT,
});

const isDigit = (c) => c >= "0" && c <= "9";
const isIdentStart = (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
const isIdentChar = (c) => isIdentStart(c) || isDigit(c);

/**
 * Tokenise `source`.
 *
 * Returns `{ tokens, diagnostics }`. `tokens` always ends with an `EOF`. Each token is
 * `{ type, value, text, line, column, length }` with 1-based `line` and `column`; `value` is a
 * number for `NUMBER`, the unescaped contents for `STRING`, and the source text otherwise.
 *
 * ⚠️ An unterminated string is a diagnostic, and the token still ends at the end of its line —
 * not at the end of the file. Running on would swallow every statement below the missing quote
 * and report one error for a script that has a dozen lines the author needs to see parsed.
 */
export function tokenize(source) {
  const src = String(source ?? "");
  const tokens = [];
  const diagnostics = [];
  let pos = 0;
  let line = 1;
  let column = 1;

  const peek = (k = 0) => src[pos + k] ?? "";
  const advance = () => {
    pos += 1;
    column += 1;
  };
  const push = (type, value, text, startLine, startColumn) => {
    tokens.push({ type, value, text, line: startLine, column: startColumn, length: text.length });
  };
  const complain = (message, atLine, atColumn, length = 1) => {
    diagnostics.push({ severity: "error", message, line: atLine, column: atColumn, length });
  };

  while (pos < src.length) {
    const c = peek();

    if (c === " " || c === "\t" || c === "\r") {
      advance();
      continue;
    }
    if (c === "\n") {
      pos += 1;
      line += 1;
      column = 1;
      continue;
    }
    if (c === "#") {
      while (pos < src.length && peek() !== "\n") advance();
      continue;
    }

    const startLine = line;
    const startColumn = column;
    const startPos = pos;

    if (c === "=") {
      advance();
      if (peek() === "=") {
        advance();
        push(T.EQ, "==", "==", startLine, startColumn);
      } else {
        push(T.EQUALS, "=", "=", startLine, startColumn);
      }
      continue;
    }
    if (c === "!") {
      advance();
      if (peek() === "=") {
        advance();
        push(T.NEQ, "!=", "!=", startLine, startColumn);
      } else {
        push(T.NOT, "!", "!", startLine, startColumn);
      }
      continue;
    }
    if (c === "<" || c === ">") {
      advance();
      if (peek() === "=") {
        advance();
        push(c === "<" ? T.LTE : T.GTE, `${c}=`, `${c}=`, startLine, startColumn);
      } else {
        push(c === "<" ? T.LT : T.GT, c, c, startLine, startColumn);
      }
      continue;
    }
    if ((c === "&" && peek(1) === "&") || (c === "|" && peek(1) === "|")) {
      advance();
      advance();
      push(c === "&" ? T.AND : T.OR, c + c, c + c, startLine, startColumn);
      continue;
    }

    // ⚠️ Before the single-character table: `.5` is not a number here (the donor requires a
    // leading digit) but `0.5` must not be split at its dot.
    if (isDigit(c)) {
      while (isDigit(peek())) advance();
      if (peek() === "." && isDigit(peek(1))) {
        advance();
        while (isDigit(peek())) advance();
      }
      // An exponent only when digits actually follow, so `2e` is the number 2 and a name `e`
      // rather than `NaN`.
      if (peek() === "e" || peek() === "E") {
        const signed = peek(1) === "+" || peek(1) === "-";
        if (isDigit(peek(signed ? 2 : 1))) {
          advance();
          if (signed) advance();
          while (isDigit(peek())) advance();
        }
      }
      const text = src.slice(startPos, pos);
      push(T.NUMBER, parseFloat(text), text, startLine, startColumn);
      continue;
    }

    if (SINGLE[c]) {
      advance();
      push(SINGLE[c], c, c, startLine, startColumn);
      continue;
    }

    if (c === '"' || c === "'") {
      advance();
      let value = "";
      let closed = false;
      while (pos < src.length && peek() !== "\n") {
        const ch = peek();
        if (ch === c) {
          advance();
          closed = true;
          break;
        }
        if (ch === "\\" && pos + 1 < src.length && peek(1) !== "\n") {
          const esc = peek(1);
          value += esc === "n" ? "\n" : esc === "t" ? "\t" : esc === "r" ? "\r" : esc;
          advance();
          advance();
          continue;
        }
        value += ch;
        advance();
      }
      const text = src.slice(startPos, pos);
      if (!closed) complain("This string is not closed before the end of its line.", startLine, startColumn, text.length);
      push(T.STRING, value, text, startLine, startColumn);
      continue;
    }

    if (isIdentStart(c)) {
      while (isIdentChar(peek())) advance();
      const text = src.slice(startPos, pos);
      const previous = tokens[tokens.length - 1];

      if (UNIT_SET.has(text) && previous?.type === T.NUMBER && previous.line === startLine) {
        push(T.UNIT, text, text, startLine, startColumn);
        continue;
      }
      if (text === "S") {
        // The constructor only when a parenthesis follows; skip spaces, not newlines.
        let k = 0;
        while (peek(k) === " " || peek(k) === "\t") k += 1;
        if (peek(k) === "(") {
          push(T.S, text, text, startLine, startColumn);
          continue;
        }
      }
      const lower = text.toLowerCase();
      if (KEYWORD_SET.has(lower)) {
        push(lower.toUpperCase(), text, text, startLine, startColumn);
        continue;
      }
      push(T.IDENTIFIER, text, text, startLine, startColumn);
      continue;
    }

    complain(`Unexpected character "${c}".`, startLine, startColumn, 1);
    advance();
  }

  tokens.push({ type: T.EOF, value: "", text: "", line, column, length: 0 });
  return { tokens, diagnostics };
}
