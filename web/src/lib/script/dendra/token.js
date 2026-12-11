/**
 * Dendra — token definitions.
 *
 * # Where this comes from
 *
 * A port of `buhera-west/web/src/dendra/token.ts` at commit
 * `ffa02c99daad7c71f9847c1766b2678f256a6820` (see `lexer.js` for why there are two copies).
 * The spec both copies answer to is `buhera-west/web/docs/sources/dendra-grammer.md` §2, and
 * ⭐ **that spec is canonical**, not this file and not the donor: when they disagree, the spec
 * decides and both compilers move.
 *
 * A token is `{ kind, text, value?, unit?, pos, line, col }`:
 *
 * | kind | lexeme |
 * |---|---|
 * | `kw` | a structural keyword, from [`KEYWORDS`] |
 * | `ident` | a user name **or** a closed-set word (a pass name, an observe field) |
 * | `number` | a numeric literal without a unit; `value` holds it |
 * | `length` | a numeric literal with `m` or `km`; `value` and `unit` hold them |
 * | `string` | a double-quoted literal (an import path); `text` is the content |
 * | `lparen` `rparen` `lbrack` `rbrack` `comma` `colon` `equals` | punctuation |
 * | `eof` | one, last, at the end of the source |
 *
 * `pos` is a 0-based offset into the source; `line` and `col` are 1-based.
 *
 * ⚠️ Pass names (`terrain`, `light`, …) and observe fields (`position`, `altitude`, …) are
 * **not** keywords. The donor keeps the keyword set to the words that shape a declaration and
 * leaves the closed sets to be checked where they appear; a port that promoted them would lex
 * `field terrain = …` differently from the donor, which is the drift a second compiler must not
 * introduce.
 */

/** The token kinds, as a closed set. */
export const TOKEN_KINDS = Object.freeze([
  "kw",
  "ident",
  "number",
  "length",
  "string",
  "lparen",
  "rparen",
  "lbrack",
  "rbrack",
  "comma",
  "colon",
  "equals",
  "eof",
]);

/**
 * Structural keywords only — the donor's set, in the donor's order.
 *
 * ⚠️ `region`, `poly`, `draw` and `measure` are in the donor's set though §2 of the spec does
 * not list them yet; §3 uses them (`region`, `measure`). The donor is followed, because the
 * lexer is what a script meets first, and a script valid in the buhera-west playground must
 * lex the same here.
 */
export const KEYWORDS = Object.freeze(
  new Set([
    "import",
    "anchor", "field", "observer", "walk", "render", "observe",
    // field kinds — faces of the same partition state at the anchor
    "partition", "atmosphere", "vegetation", "surface", "traffic", "activity",
    "body", "height", "at", "spawn", "include",
    // regions: a drawn spatial selector + the verb to aggregate a field over it
    "region", "poly", "draw", "measure",
    "to", "depth", "passes", "zoom",
  ]),
);
