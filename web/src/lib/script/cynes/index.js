/**
 * CyneScript, as a grammar the executor can register.
 *
 * ⭐ This object is the whole of what `executor.js` knows about the language: an id, a label,
 * a parser and an interpreter. Nothing else in `lib/script` or in `components/Sandbox.js`
 * imports the lexer, the parser or the interpreter directly, which is what keeps the second
 * grammar a registration rather than a refactor.
 *
 * See `lexer.js` and `parser.js` for what was ported from the donor compiler and what was
 * replaced, and `interpreter.js` for which verbs are real, which probe an endpoint, and which
 * are declined.
 */

import { parse } from "./parser.js";
import { execute } from "./interpreter.js";

export const cynes = Object.freeze({
  id: "cynes",
  label: "CyneScript",
  extensions: Object.freeze([".cynes"]),
  parse,
  execute,
});
