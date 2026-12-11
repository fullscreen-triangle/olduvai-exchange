/**
 * Dendra, as a grammar the sandbox executor can register.
 *
 * Dendra is buhera-west's scene language (`.dra`): a script declares an anchor on real ground
 * and the fields resolved there, and *"compile = resolve = render = measure"* (the spec, §0).
 * The canonical spec is `buhera-west/web/docs/sources/dendra-grammer.md`; the lexer here is a
 * port of the playground's (see `lexer.js` for why, and for what it copies exactly).
 *
 * # ⚠️ What runs, and what declines
 *
 * The donor has stage ① only. Its roadmap (§9) lists the parser (M2), the checker, the resolver
 * and the renderer as not started. So this grammar can do exactly one honest thing with a
 * script — lex it — and it says so line by line:
 *
 * - `parse` lexes, converts the lexer's diagnostics to the executor's shape, and splits the
 *   tokens into **declarations** at the words §3 begins a declaration with ([`DECL_STARTS`]).
 *   That split is not a parse: it reads one token per declaration and builds no tree. It exists
 *   so that a step can point at a line.
 * - `execute` returns one `declined` step per declaration — *lexed, not resolved, because the
 *   resolver is not written* — with the declaration's tokens in `data`, and one closing `ok`
 *   step holding the token dump.
 *
 * ⭐ That is `executor.js`'s rule applied, not a placeholder: *"a verb that cannot honestly be
 * performed returns a step with status `declined` — a stated reason and the thing offered
 * instead."* The thing offered is the token stream. The alternative — fetching tiles for an
 * `anchor` here — would make this sandbox the first Dendra resolver, written in the wrong
 * repository and ahead of the spec's corpus, which is the order §0 forbids (*"nothing enters
 * Rust until proven on the playground"*, and the playground is buhera-west's).
 *
 * ⚠️ Tokens before the first declaration word are one `error` step: §3 has no production that
 * starts any other way, and silently skipping them is what the CyneScript donor did and what
 * `cynes/parser.js` documents as the failure to avoid.
 */

import { lex, dumpTokens } from "./lexer.js";
import { STATUS, step } from "../executor.js";

export { lex, dumpTokens } from "./lexer.js";
export { KEYWORDS, TOKEN_KINDS } from "./token.js";

/** The words a declaration starts with — the alternatives of `program` and `decl` in §3. */
export const DECL_STARTS = Object.freeze(
  new Set(["import", "anchor", "field", "region", "observer", "walk", "render", "observe", "measure", "include"]),
);

/** Lexer diagnostic → executor diagnostic (`{ severity, message, line, column, length }`). */
function toExecutorDiagnostic(d, source) {
  // The donor records a position, not an extent; the length is the rest of the offending lexeme
  // up to whitespace, which is what an editor underlines.
  let end = d.pos;
  while (end < source.length && !/\s/.test(source[end])) end++;
  return { severity: d.severity, message: d.message, line: d.line, column: d.col, length: Math.max(1, end - d.pos) };
}

/** Split tokens into declarations at [`DECL_STARTS`]. The `eof` token is dropped. */
export function declarations(tokens) {
  const out = [];
  let current = null;
  for (const t of tokens) {
    if (t.kind === "eof") break;
    if (t.kind === "kw" && DECL_STARTS.has(t.text)) {
      current = { verb: t.text, line: t.line, tokens: [t] };
      out.push(current);
    } else if (current) {
      current.tokens.push(t);
    } else {
      current = { verb: null, line: t.line, tokens: [t] };
      out.push(current);
    }
  }
  return out;
}

/**
 * Lex a source, the donor's `compile()` with the executor's diagnostic shape alongside.
 * Returns `{ ok, tokens, diagnostics, lexDiagnostics, dump }`.
 */
export function compile(source) {
  const src = String(source ?? "");
  const { tokens, diagnostics } = lex(src);
  return {
    ok: diagnostics.length === 0,
    tokens,
    lexDiagnostics: diagnostics,
    diagnostics: diagnostics.map((d) => toExecutorDiagnostic(d, src)),
    dump: dumpTokens(tokens),
  };
}

function parse(source) {
  const out = compile(source);
  return {
    program: { tokens: out.tokens, declarations: declarations(out.tokens), dump: out.dump },
    diagnostics: out.diagnostics,
  };
}

async function execute(program, { state }) {
  const steps = [];
  for (const d of program.declarations) {
    if (d.verb === null) {
      steps.push(
        step(
          d.line,
          "?",
          STATUS.ERROR,
          `"${d.tokens[0].text}" does not begin a declaration`,
          `Every Dendra declaration starts with one of: ${[...DECL_STARTS].join(", ")} (dendra-grammer.md §3).`,
        ),
      );
      continue;
    }
    steps.push(
      step(
        d.line,
        d.verb,
        STATUS.DECLINED,
        `${d.verb}: lexed into ${d.tokens.length} tokens, not resolved`,
        "Dendra's parser, checker and resolver are stages ②–⑤ of the buhera-west roadmap " +
          "(dendra-grammer.md §9) and are not written yet. This line was lexed only; its tokens are attached.",
        { tokens: d.tokens.map(({ kind, text, line, col }) => ({ kind, text, line, col })) },
      ),
    );
  }
  const count = program.tokens.length - 1; // without eof
  steps.push(
    step(
      0,
      "lex",
      STATUS.OK,
      `${count} tokens in ${program.declarations.length} declarations`,
      "The token stream, in the playground's dump format.",
      { dump: program.dump },
    ),
  );
  return { steps, state };
}

/** The grammar object `lib/script/registry.js` registers. */
export const dendra = Object.freeze({
  id: "dendra",
  label: "Dendra",
  extensions: Object.freeze([".dra"]),
  parse,
  execute,
});
