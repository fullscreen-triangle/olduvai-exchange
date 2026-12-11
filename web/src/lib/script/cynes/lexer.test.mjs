/**
 * `lexer.js` — chiefly the four donor behaviours that were bugs.
 *
 * ⚠️ The failure modes these cases are chosen for:
 *
 * - **A unit that never lexes.** The donor lower-cased a word before looking it up in a table
 *   keyed `Hz`, `K`, `hPa` — so those could not match. Here `K` is kelvin and `k` is a name.
 * - **A unit reserved everywhere.** `m = 3` must be an assignment; `10 m` must be ten metres;
 *   and a unit word that opens the *next line* must not attach to the number above it.
 * - **`S(` that never lexes.** The coordinate constructor is `S` followed by a parenthesis and
 *   nothing else; any other `S` is a name.
 * - **A character silently dropped.** An unknown character is a diagnostic with a position.
 * - **An unterminated string swallowing the rest of the script.**
 *
 * Run: `node --test web/src/lib/script/cynes/lexer.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { T, KEYWORDS, UNITS, tokenize } from "./lexer.js";

const types = (src) => tokenize(src).tokens.map((t) => t.type);
const texts = (src) => tokenize(src).tokens.map((t) => t.text);

test("every script ends in EOF, including an empty one", () => {
  assert.deepEqual(types(""), [T.EOF]);
  assert.deepEqual(types("   \n\t\n"), [T.EOF]);
  assert.deepEqual(types("# only a comment"), [T.EOF]);
});

test("tokens carry a one-based line and column", () => {
  const { tokens } = tokenize("log \"a\"\n  position show");
  assert.deepEqual(
    tokens.map((t) => [t.type, t.line, t.column, t.length]),
    [
      ["LOG", 1, 1, 3],
      [T.STRING, 1, 5, 3],
      ["POSITION", 2, 3, 8],
      ["SHOW", 2, 12, 4],
      [T.EOF, 2, 16, 0],
    ]
  );
});

test("keywords are matched without regard to case and keep their own text", () => {
  const { tokens } = tokenize("Position SHOW");
  assert.deepEqual(tokens.map((t) => [t.type, t.text]), [["POSITION", "Position"], ["SHOW", "SHOW"], [T.EOF, ""]]);
});

test("every keyword lexes to its own upper-cased type", () => {
  for (const k of KEYWORDS) assert.deepEqual(types(k), [k.toUpperCase(), T.EOF], k);
});

test("a comment runs to the end of its line and no further", () => {
  assert.deepEqual(types("log \"a\" # trailing\nlog \"b\""), ["LOG", T.STRING, "LOG", T.STRING, T.EOF]);
});

test("numbers: integers, decimals and exponents", () => {
  const values = (src) => tokenize(src).tokens.filter((t) => t.type === T.NUMBER).map((t) => t.value);
  assert.deepEqual(values("0 42 3.25 1e3 2.5E-2 7e+2"), [0, 42, 3.25, 1000, 0.025, 700]);
});

test("an exponent needs digits, so 2e is the number two and then a name", () => {
  const { tokens } = tokenize("2e");
  assert.deepEqual(tokens.map((t) => [t.type, t.value]), [[T.NUMBER, 2], [T.IDENTIFIER, "e"], [T.EOF, ""]]);
});

test("a dot between digits belongs to the number; elsewhere it is a dot", () => {
  assert.deepEqual(types("0.5"), [T.NUMBER, T.EOF]);
  assert.deepEqual(types("track.count"), ["TRACK", T.DOT, "COUNT", T.EOF]);
  assert.deepEqual(types("5."), [T.NUMBER, T.DOT, T.EOF]);
});

test("every unit lexes directly after a number, exactly as written", () => {
  for (const u of UNITS) {
    const { tokens } = tokenize(`10 ${u}`);
    assert.deepEqual(tokens.map((t) => [t.type, t.text]), [[T.NUMBER, "10"], [T.UNIT, u], [T.EOF, ""]], u);
  }
  // No space is needed: the donor's own tutorials write `26560km`.
  assert.deepEqual(types("26560km"), [T.NUMBER, T.UNIT, T.EOF]);
});

test("units are case-sensitive: K is kelvin and k is a name", () => {
  assert.deepEqual(types("300 K"), [T.NUMBER, T.UNIT, T.EOF]);
  assert.deepEqual(types("300 k"), [T.NUMBER, T.IDENTIFIER, T.EOF]);
  assert.deepEqual(types("5 hz"), [T.NUMBER, T.IDENTIFIER, T.EOF]);
  assert.deepEqual(types("5 Hz"), [T.NUMBER, T.UNIT, T.EOF]);
});

test("a unit word is a name anywhere but directly after a number", () => {
  assert.deepEqual(types("m = 3"), [T.IDENTIFIER, T.EQUALS, T.NUMBER, T.EOF]);
  assert.deepEqual(types("K + m"), [T.IDENTIFIER, T.PLUS, T.IDENTIFIER, T.EOF]);
  assert.deepEqual(types("(2) m"), [T.LPAREN, T.NUMBER, T.RPAREN, T.IDENTIFIER, T.EOF]);
});

test("a unit word opening the next line does not attach to the number above it", () => {
  assert.deepEqual(types("x = 5\nm = 3"), [
    T.IDENTIFIER, T.EQUALS, T.NUMBER,
    T.IDENTIFIER, T.EQUALS, T.NUMBER,
    T.EOF,
  ]);
});

test("S followed by a parenthesis is the constructor; any other S is a name", () => {
  assert.deepEqual(types("S(0.1, 0.2, 0.3)").slice(0, 2), [T.S, T.LPAREN]);
  assert.deepEqual(types("S  (0, 0, 0)").slice(0, 2), [T.S, T.LPAREN]);
  assert.deepEqual(types("S = 3"), [T.IDENTIFIER, T.EQUALS, T.NUMBER, T.EOF]);
  assert.deepEqual(types("S_local"), [T.IDENTIFIER, T.EOF]);
  // ⚠️ A parenthesis on the *next* line does not make this the constructor.
  assert.deepEqual(types("S\n(1)").slice(0, 1), [T.IDENTIFIER]);
});

test("operators, including the two-character ones", () => {
  assert.deepEqual(texts("= == != < <= > >= && || ! + - * / %").slice(0, -1), [
    "=", "==", "!=", "<", "<=", ">", ">=", "&&", "||", "!", "+", "-", "*", "/", "%",
  ]);
  assert.deepEqual(types("a<=b"), [T.IDENTIFIER, T.LTE, T.IDENTIFIER, T.EOF]);
});

test("strings take either quote and unescape", () => {
  const { tokens, diagnostics } = tokenize(`log "a \\"b\\"\\n" 'c'`);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(tokens.filter((t) => t.type === T.STRING).map((t) => t.value), ['a "b"\n', "c"]);
});

test("an unterminated string is reported and ends at its own line", () => {
  const { tokens, diagnostics } = tokenize('log "oops\nposition show');
  assert.equal(diagnostics.length, 1);
  assert.deepEqual([diagnostics[0].severity, diagnostics[0].line, diagnostics[0].column], ["error", 1, 5]);
  // ⚠️ The second line still lexes. One missing quote must not hide the rest of the script.
  assert.deepEqual(tokens.map((t) => t.type), ["LOG", T.STRING, "POSITION", "SHOW", T.EOF]);
});

test("an unknown character is a diagnostic at its position, not a silent skip", () => {
  const { tokens, diagnostics } = tokenize("x = 3 @ 4\ny = $");
  assert.deepEqual(
    diagnostics.map((d) => [d.line, d.column, d.message]),
    [
      [1, 7, 'Unexpected character "@".'],
      [2, 5, 'Unexpected character "$".'],
    ]
  );
  assert.equal(tokens[tokens.length - 1].type, T.EOF);
});

test("a single & or | is not an operator", () => {
  assert.equal(tokenize("a & b").diagnostics.length, 1);
  assert.equal(tokenize("a | b").diagnostics.length, 1);
});

test("null and undefined lex as an empty script rather than throwing", () => {
  assert.deepEqual(types(null), [T.EOF]);
  assert.deepEqual(types(undefined), [T.EOF]);
});
