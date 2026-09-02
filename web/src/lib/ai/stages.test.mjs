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
  // ⚠️ The three axes this reply settles are the three it mentions. `unitful` and
  // `answerable` come back as well, not because the checker failed them but because it never
  // reached them — see the fail-closed test below.
  assert.deepEqual(verdict("grounded: pass\nfaithful: fail\nbounded: pass"), [
    "unitful",
    "faithful",
    "answerable",
  ]);
});

test("the shape the deployed model actually writes is parsed", () => {
  // ⭐⭐⭐ Copied from the wire, not from the prompt. Asked the isolated `faithful` question
  // with real evidence and a real defective draft, `llama3.2:3b` replied exactly this:
  //
  //     axis: faithful - fails
  //     axis: pass
  //
  // ⚠️⚠️ The old parser matched `^\s*faithful\s*:\s*fail`, found nothing, and returned
  // `null`. Four consecutive live questions recorded a clean pass while the checker was
  // marking the draft unfaithful. The stage was right; the parser threw its answer away.
  //
  // ⚠️ The reason no test caught it is that every fixture in this file was written in the
  // format the prompt *asks* for. The suite and the parser agreed with each other about a
  // format neither had ever seen the model produce.
  const out = verdict("axis: faithful - fails\naxis: pass");
  assert.ok(out, "the model's own output must not read as a clean sheet");
  assert.ok(out.includes("faithful"), `faithful not seen in ${JSON.stringify(out)}`);
});

test("the padding a chat model puts around a verdict does not hide it", () => {
  // ⭐ Bullets, numbering and a leading label are all things this model does, and none of
  // them change what the line says.
  assert.ok(verdict("- faithful: FAILED").includes("faithful"));
  assert.ok(verdict("1. bounded — fail").includes("bounded"));
  assert.ok(verdict("axis: grounded: fail").includes("grounded"));
});

test("axes are reported in the order CHECKS declares them, not the order the model wrote", () => {
  // ⭐ The order reaches the participant through `detail: "Refined once: …"`, and a stable
  // order is what makes two traces comparable.
  const out = verdict("answerable: fail\ngrounded: fail");
  assert.deepEqual(out, ["grounded", "unitful", "bounded", "faithful", "answerable"]);
});

test("an unreadable verdict does not pass the draft", () => {
  // ⚠️⚠️ This assertion used to read `assert.equal(…, null)`, which is the opposite of what
  // the function's own doc comment promises and the reason four unchecked drafts reached
  // readers looking checked. A model that ignores the format and writes prose has approved
  // nothing, and every axis it left unsettled is an axis nobody checked.
  assert.deepEqual(verdict("I think the draft looks fine overall."), [
    "grounded",
    "unitful",
    "bounded",
    "faithful",
    "answerable",
  ]);

  // ⭐ A refusal that names an axis still counts against that axis, however it is padded —
  // and the axes the reply never reaches are returned alongside it.
  const out = verdict("Sure! Here you go:\n\n  faithful : fail  \ngrounded: pass");
  assert.ok(out.includes("faithful"));
  assert.ok(!out.includes("grounded"), "grounded was settled and passed");
});

test("nothing at all is not a pass for a claim, and does not throw", () => {
  assert.equal(verdict(""), null);
  assert.equal(verdict(null), null);
  assert.equal(verdict(undefined), null);
});

test("a mention of an axis inside a sentence is not a verdict on it", () => {
  // ⚠️ The match is anchored to the start of the line and allows only punctuation and an
  // `axis` label before the name, so commentary cannot *settle* an axis by accident. Without
  // that anchor, "the draft is grounded: fail would be wrong here" reads as a verdict.
  //
  // ⭐ The whole reply is unreadable, so every axis comes back — but by the fail-closed rule
  // rather than because a sentence was mistaken for a verdict. The distinction is visible in
  // the `pass` case, which cannot be produced by accident: prose never clears an axis.
  const out = verdict("Overall the draft is grounded: fail would be wrong here.");
  assert.deepEqual(out, ["grounded", "unitful", "bounded", "faithful", "answerable"]);
});

test("every axis in CHECKS can actually be failed", () => {
  // ⭐ The regression guard for the change that prompted these tests. `faithful` was added to
  // `CHECKS`, and an axis the parser cannot see is an axis that always passes — which is
  // indistinguishable, in a trace, from an axis nothing ever violates.
  for (const k of Object.keys(CHECKS)) {
    // ⚠️ Every *other* axis is silent in this fixture, so fail-closed returns them too. What
    // this asserts is reachability: `k` must be named, and must be named because the line was
    // read rather than because it was skipped.
    assert.ok(verdict(`${k}: fail`).includes(k), `${k} is unreachable by the parser`);
    assert.ok(
      !(verdict(`${k}: pass`) ?? []).includes(k),
      `${k} cannot be passed by the parser`
    );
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
