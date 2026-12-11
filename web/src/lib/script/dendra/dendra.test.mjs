/**
 * The Dendra port — that it lexes exactly as its donor, and that it registers as a grammar.
 *
 * ⭐ `donor-golden.json` is the donor lexer's own output (`buhera-west/web/src/dendra/lexer.ts`
 * at `ffa02c9`, run unchanged under `node --experimental-strip-types`) for the corpus script
 * `spec/corpus/munich.dra` and for a line built to reach every diagnostic. Comparing whole token
 * streams, positions included, is what makes this a second host of stage ① rather than a
 * lookalike: a drift in either copy fails here.
 *
 * Run: `node --test web/src/lib/script/dendra/dendra.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { lex, dumpTokens } from "./lexer.js";
import { dendra, compile, declarations, KEYWORDS } from "./index.js";
import { sandboxExecutor } from "../registry.js";
import { STATUS } from "../executor.js";

const golden = JSON.parse(readFileSync(new URL("./donor-golden.json", import.meta.url), "utf8"));

// The donor's JSON drops `value: undefined`; round-tripping ours does the same.
const asJson = (x) => JSON.parse(JSON.stringify(x));

for (const [name, c] of Object.entries(golden.cases)) {
  test(`lexes "${name}" exactly as the donor`, () => {
    const out = lex(c.src);
    assert.deepEqual(asJson(out.tokens), c.tokens);
    assert.deepEqual(asJson(out.diagnostics), c.diagnostics);
  });
}

test("the corpus script lexes with no diagnostics and ends in eof", () => {
  const { tokens, diagnostics } = lex(golden.cases.munich.src);
  assert.equal(diagnostics.length, 0);
  assert.equal(tokens.at(-1).kind, "eof");
});

test("pass names and observe fields are identifiers, not keywords", () => {
  for (const w of ["terrain", "light", "weather", "position", "altitude", "material", "speed"]) {
    assert.equal(KEYWORDS.has(w), false, w);
    assert.equal(lex(w).tokens[0].kind, "ident");
  }
});

test("an exponent is not read, as in the donor", () => {
  const { tokens, diagnostics } = lex("1e3");
  assert.equal(tokens[0].kind, "length");
  assert.match(diagnostics[0].message, /unknown unit 'e3'/);
});

test("the dump matches the donor's format", () => {
  const dump = dumpTokens(lex("walk you to (320m, -110m) depth 20").tokens);
  const lines = dump.split("\n");
  assert.equal(lines[0], "  1: 1  kw      walk");
  assert.equal(lines[4], "  1:14  length  320m  (320m)");
  assert.equal(lines.at(-1), "  1:33  number  20  (20)");
});

test("diagnostics cross into the executor's shape with a column and a length", () => {
  const out = compile("anchor a = (1, 2) zoom 3 @@");
  assert.equal(out.ok, false);
  assert.deepEqual(out.diagnostics[0], {
    severity: "error",
    message: "unexpected character '@'",
    line: 1,
    column: 26,
    length: 2,
  });
});

test("declarations split at the words §3 begins one with", () => {
  const ds = declarations(lex(golden.cases.munich.src).tokens);
  assert.deepEqual(
    ds.map((d) => d.verb),
    ["anchor", "field", "field", "observer", "walk", "render", "observe"],
  );
  assert.deepEqual(ds.map((d) => d.line), [4, 5, 6, 8, 10, 12, 13]);
});

test("the sandbox registry offers dendra beside cynes", () => {
  const ex = sandboxExecutor();
  assert.deepEqual(
    ex.list().map((g) => g.id),
    ["cynes", "dendra"],
  );
  assert.equal(ex.list()[1].extensions[0], ".dra");
});

test("a run declines every declaration, says why, and offers the tokens", async () => {
  const r = await sandboxExecutor().run(golden.cases.munich.src, { grammar: "dendra" });
  assert.equal(r.ok, true);
  const declined = r.steps.filter((s) => s.status === STATUS.DECLINED);
  assert.equal(declined.length, 7);
  assert.match(declined[0].summary, /^anchor: lexed into 10 tokens, not resolved$/);
  assert.match(declined[0].detail, /§9/);
  assert.equal(declined[0].data.tokens[0].text, "anchor");
  const last = r.steps.at(-1);
  assert.equal(last.status, STATUS.OK);
  assert.match(last.data.dump, /kw {6}anchor/);
});

test("a lexing error stops the run before anything executes", async () => {
  const r = await sandboxExecutor().run("anchor a = (1, 2) zoom 3mi", { grammar: "dendra" });
  assert.equal(r.ok, false);
  assert.equal(r.steps.length, 0);
  assert.match(r.diagnostics[0].message, /unknown unit 'mi'/);
});

test("tokens before any declaration are an error step, not skipped", async () => {
  const r = await sandboxExecutor().run("farm anchor a = (1, 2) zoom 3", { grammar: "dendra" });
  assert.equal(r.steps[0].status, STATUS.ERROR);
  assert.match(r.steps[0].summary, /"farm" does not begin a declaration/);
});

test("the grammar object is what the executor requires", () => {
  assert.equal(dendra.id, "dendra");
  assert.equal(typeof dendra.parse, "function");
  assert.equal(typeof dendra.execute, "function");
});
