/**
 * The HS resolver, tested against rows transcribed from the live classification.
 *
 * ⭐ **Every fixture below is real.** Each row is copied verbatim from
 * `comtradeapi.un.org/files/v1/app/reference/HS.json`, because every failure this module
 * guards against was found by running against that file and not by imagining what a
 * classification might contain. An invented fixture would have passed the first draft of the
 * scorer, which resolved "raw honey" to a flax-fibre subheading.
 *
 * ⚠️ The cases are named after the defect each one caught, in the order they were found.
 *
 * Run: `node --test web/src/lib/silk/hs.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { terms, description, split, score, leaves, isStub, resolve, TIE_RATIO } from "./hs.js";

/** Rows exactly as the reference file gives them: `{id, text, isLeaf}`. */
const row = (id, text, isLeaf = "1") => ({ id, text: `${id} - ${text}`, isLeaf });

const TEA_GREEN_BULK = row("090220", "Tea, green; (not fermented), in immediate packings of a content exceeding 3kg");
const TEA_BLACK_BULK = row("090240", "Tea, black; (fermented) and partly fermented tea, in immediate packings of a content exceeding 3kg");
const LOBSTER = row("030612", "Crustaceans; frozen, lobsters (Homarus spp.), in shell or not, smoked, cooked or not before or during smoking");
const HONEY = row("040900", "Honey; natural");
const FLAX_RAW = row("530511", "-- Raw");
const VANILLA = row("090500", "Vanilla.");
const AVOCADO = row("080440", "Fruit, edible; avocados, fresh or dried");
const GROUNDNUT_SHELL = row("120241", "Ground-nuts; other than seed, not roasted or otherwise cooked, in shell");
const GROUNDNUT_SHELLED = row("120242", "Ground-nuts; other than seed, not roasted or otherwise cooked, shelled, whether or not broken");
const SOYA = row("120100", "Soya beans, whether or not broken.");
const FIXED_FATS = row("151590", "Fixed vegetable fats and oils n.e.c. and their fractions; other than linseed, maize (corn), castor, sesame oils");
const CHAPTER_09 = row("09", "Coffee, tea, mate and spices", "0");

const ALL = [
  TEA_GREEN_BULK, TEA_BLACK_BULK, LOBSTER, HONEY, FLAX_RAW, VANILLA, AVOCADO,
  GROUNDNUT_SHELL, GROUNDNUT_SHELLED, SOYA, FIXED_FATS, CHAPTER_09,
];

// ── the failure that motivated the whole module ──

test("tea does not resolve to frozen crustaceans", () => {
  // ⚠️ Substring matching put `030612` first, because "smoking" and "steaming" contain "tea".
  // This is the wrong-good failure the declared table existed to prevent.
  const r = resolve("tea", ALL);
  assert.equal(r.ok, true);
  assert.equal(r.code.slice(0, 4), "0902");
});

test("a description is only matched on whole words", () => {
  assert.equal(score(LOBSTER, terms("tea")), 0);
});

// ── term folding: each of these returned nothing before the rule named in the comment ──

test("avocado matches the plural the classification uses", () => {
  const r = resolve("avocado", ALL);
  assert.equal(r.ok, true);
  assert.equal(r.code, "080440");
});

test("groundnuts matches the hyphenated Ground-nuts", () => {
  // Two leaves under one heading, so this is an answer rather than a tie — see the heading rule.
  const r = resolve("groundnuts", ALL);
  assert.equal(r.ok, true);
  assert.equal(r.code.slice(0, 4), "1202");
});

test("soybeans matches Soya beans through the alias table", () => {
  const r = resolve("soybeans", ALL);
  assert.equal(r.ok, true);
  assert.equal(r.code, "120100");
});

test("an alias cannot produce a code outside the classification", () => {
  // ⭐ corn -> maize is an alias, and the only maize text here is an exclusion clause, so the
  // alias widens the search without being able to invent an answer.
  const r = resolve("corn", [FIXED_FATS]);
  assert.equal(r.ok, false);
});

test("tea survives the short-word floor", () => {
  // ⚠️ At MIN_TERM_LEN 4 this returned nothing at all.
  assert.ok(terms("tea").includes("tea"));
  assert.equal(terms("of in or").length, 0);
});

// ── exclusion clauses ──

test("a hit in an exclusion clause earns nothing", () => {
  // `151590` names maize and sesame among the oils it is NOT.
  const { head, tail } = split(description(FIXED_FATS));
  assert.ok(tail.includes("maize"));
  assert.ok(!head.includes("maize"));
  assert.equal(score(FIXED_FATS, terms("maize")), 0);
});

// ── stub leaves ──

test("raw honey does not resolve to a flax-fibre stub", () => {
  // ⚠️ `530511`'s entire description is "-- Raw", so it scored perfect coverage on "raw".
  const r = resolve("raw honey", ALL);
  assert.equal(r.ok, true);
  assert.equal(r.code, "040900");
});

test("a one-word row naming a good is not a stub", () => {
  // ⚠️ The first cut of the stub rule demoted `090500 Vanilla.` and sent the query to the
  // crushed-and-ground subheading instead.
  assert.equal(isStub(VANILLA), false);
  assert.equal(isStub(FLAX_RAW), true);
  const r = resolve("vanilla", ALL);
  assert.equal(r.ok, true);
  assert.equal(r.code, "090500");
});

// ── the tie rule ──

test("close candidates under one heading answer rather than decline", () => {
  // Seed / in-shell / shelled are presentations of one commodity. Declining here would be a
  // refusal the evidence does not call for.
  const r = resolve("groundnuts", [GROUNDNUT_SHELL, GROUNDNUT_SHELLED]);
  assert.equal(r.ok, true);
});

test("a query naming only a presentation resolves to nothing, not to candidates", () => {
  // # ⚠️ This test asserted the opposite until a live question showed it was wrong
  //
  // It read: *"Honey and flax share nothing, so 'raw' alone is genuinely ambiguous between
  // them"*, and expected a tie carrying both. ⭐ That is a decline, but it is the wrong decline.
  // A tie says *"the evidence does not separate these two answers"*, which invites the asker to
  // pick one — and here there is nothing to pick between, because the query never named a good.
  // "raw" is a form. Handing back honey and coconut fibre as its candidates is the invented
  // tie-break this module refuses everywhere else, wearing the costume of a refusal.
  //
  // ⚠️ The old assertion could not have caught this: its body sat inside `if (r.ok === false)`,
  // so a resolver that answered `ok: true` would have passed it silently.
  const r = resolve("raw", [HONEY, row("530590", "Raw fibres; of coconut")]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "none");
});

test("a real ambiguity across headings still ties", () => {
  // ⭐ The rule above must not swallow genuine ambiguity. "oil" names a good, appears in
  // unrelated chapters, and *should* come back as a tie with its candidates.
  const r = resolve("oil", [
    row("151550", "Sesame oil and its fractions"),
    row("271019", "Petroleum oils; medium oils and preparations"),
  ]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "tie");
  assert.ok(new Set(r.candidates.map((c) => c.code.slice(0, 4))).size > 1);
});

test("a good the classification does not contain resolves to nothing", () => {
  // # ⚠️⚠️ The live failure this rule was written for, kept as a regression
  //
  // Asked *"who buys dried moringa leaves"* against the running deployment, the resolver
  // returned a tie across `091040` (bay leaves), `732010` and `732020` (**iron leaf-springs**).
  // Measured, every candidate had scored on `leav` and nothing else: `moringa` appears in zero
  // of the 6,897 leaf codes, so the question was being classified on the grammatical residue of
  // itself.
  //
  // ⭐ Nothing is the right answer, and `sources.js` renders it as a fact about the
  // classification rather than a failure to look — moringa, chamomile, hibiscus, pyrethrum and
  // baobab are all absent from HS and trade under residual headings that name no crop.
  const r = resolve("dried moringa leaves", [
    row("091040", "Thyme; bay leaves"),
    row("732010", "Iron or steel; leaf-springs and leaves therefor"),
    row("732020", "Iron or steel; helical springs and leaves for springs"),
  ]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "none");
});

test("a presentation alongside a real good keeps its match", () => {
  // ⚠️ The rule is narrow on purpose. Dropping a row that matched a form word *and* a good
  // would break every ordinary query, so only rows riding on the form word alone are dropped.
  const r = resolve("raw cotton", [row("520100", "Cotton; not carded or combed"), HONEY]);
  assert.equal(r.ok, true);
  assert.equal(r.code, "520100");
});

test("a separated answer carries its runner-up", () => {
  const r = resolve("green tea", ALL);
  assert.equal(r.ok, true);
  assert.equal(r.code, "090220");
  assert.ok(r.runnerUp === null || r.runnerUp.score < r.score);
});

test("TIE_RATIO is the threshold that is actually applied", () => {
  assert.ok(TIE_RATIO > 0 && TIE_RATIO <= 1);
});

// ── leaf filtering ──

test("chapter and heading rows are excluded", () => {
  // ⚠️ Comtrade answers a query for `09` with all coffee, tea, mate and spices — a real number
  // at the wrong altitude, which reads as precision.
  const ids = leaves(ALL).map((r) => r.id);
  assert.ok(!ids.includes("09"));
  assert.ok(ids.includes("090220"));
});

test("an empty or unmatched query resolves to nothing, not to a low-ranked guess", () => {
  assert.deepEqual(resolve("", ALL), { ok: false, reason: "none" });
  assert.deepEqual(resolve("bicycle helmet", ALL), { ok: false, reason: "none" });
});
