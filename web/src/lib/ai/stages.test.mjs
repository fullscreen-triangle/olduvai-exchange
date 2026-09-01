import test from "node:test";
import assert from "node:assert/strict";


import { CHECKS, verdict } from "./stages.js";

/**
 * ⭐ The checker's verdict is the gate behind every rule in `compose`.
 *
 * ⚠️ These are the first tests in `lib/ai`. `verdict` decides whether `refine` runs, so a bug
 * here does not produce a wrong answer — it produces an *unenforced* rule, silently, on every
 * question. That is the failure mode this whole file guards: a gate that cannot close looks
 * exactly like a draft that had nothing wrong with it.
 */

test("a clean sheet returns null, not an empty array", () => {
  const all = Object.keys(CHECKS)
    .map((k) => `${k}: pass`)
    .join("\n");

  // ⚠️ Not `deepEqual(…, [])`. The caller branches on truthiness and `[]` is truthy, so an
  // empty array would send every passing draft through a refinement pass it does not need —
  // and `refine` is measured capable of destroying a correct answer.
  assert.equal(verdict(all), null);
});

test("a failed axis is named", () => {
  assert.deepEqual(verdict("grounded: pass\nfaithful: fail\nbounded: pass"), ["faithful"]);
});

test("axes are reported in the order CHECKS declares them, not the order the model wrote", () => {
  // ⭐ The order reaches the participant through `detail: "Refined once: …"`, and a stable
  // order is what makes two traces comparable.
  const out = verdict("answerable: fail\ngrounded: fail");
  assert.deepEqual(out, ["grounded", "answerable"]);
});

test("an unreadable verdict does not pass the draft", () => {
  // ⚠️ The one-directional forgiveness. A model that ignores the format and writes prose has
  // not approved anything, and treating its silence as approval is how an unchecked draft
  // reaches a reader looking checked.
  assert.equal(verdict("I think the draft looks fine overall."), null);

  // ⭐ …but a refusal that names an axis still counts against that axis, however it is padded.
  assert.deepEqual(verdict("Sure! Here you go:\n\n  faithful : fail  \ngrounded: pass"), [
    "faithful",
  ]);
});

test("nothing at all is not a pass for a claim, and does not throw", () => {
  assert.equal(verdict(""), null);
  assert.equal(verdict(null), null);
  assert.equal(verdict(undefined), null);
});

test("a mention of an axis inside a sentence is not a verdict on it", () => {
  // ⚠️ The anchor is `^`, so commentary cannot fail an axis by accident. Without it,
  // "the draft is grounded: fail would be wrong here" reads as a failure.
  assert.equal(verdict("Overall the draft is grounded: fail would be wrong here."), null);
});

test("every axis in CHECKS can actually be failed", () => {
  // ⭐ The regression guard for the change that prompted these tests. `faithful` was added to
  // `CHECKS`, and an axis the parser cannot see is an axis that always passes — which is
  // indistinguishable, in a trace, from an axis nothing ever violates.
  for (const k of Object.keys(CHECKS)) {
    assert.deepEqual(verdict(`${k}: fail`), [k], `${k} is unreachable by the parser`);
  }
});

test("every axis carries a detail line, because the prompt is built from it", () => {
  // ⚠️ `prompts.check` renders `${k}: ${v.detail}` and `refine` renders it again for the
  // failed axes. An axis with an empty detail asks the model to score a blank criterion.
  for (const [k, v] of Object.entries(CHECKS)) {
    assert.ok(v.label, `${k} has no label`);
    assert.ok(v.detail && v.detail.length > 20, `${k} has no usable detail`);
  }
});
