# 44 — The checker: a parser that discarded verdicts, and a model that cannot judge

Two findings, and they are independent. The first is a bug that has now been fixed. The
second is a limit of the deployed model that no amount of prompting will move, and it
decides what the `check` stage can honestly be asked to do. ⭐ A larger model does not have
that limit (§2.5), so the axis is decidable — at a price in RAM this host cannot pay.

Both were found the same way: by stopping the prompt rewriting and querying the model
directly.

---

## 1. The parser was throwing away correct verdicts

### 1.1 What happened

`faithful` was added to `CHECKS` to catch a specific failure: answers that carried a
figure while dropping the restriction the source had attached to it. Across four live
chamomile questions the trace reported `check` passing every time, and the answers kept
losing caveats. Three rounds of prompt rewriting followed — reframing the evidence block,
pointing at the warning marker, extracting the restrictions in code — and none of them
changed the verdict.

They did not change it because the verdict was never being read. Asked the isolated
`faithful` question, with the real evidence and a real defective draft, the deployed
`llama3.2:3b` replied:

```
axis: faithful - fails
axis: pass
```

Against a parser that matched:

```js
new RegExp(`^\\s*${k}\\s*:\\s*fail`, "im")
```

The model wrote the literal word `axis` where the axis name was expected and put the name
after it, joined by ` - `. Nothing matched. `verdict` returned `null`. And `null` is the
same value that means *every axis passed*, so the pipeline recorded a clean check and
never ran `refine`.

⭐⭐ **The stage was working the entire time.** It correctly judged the draft unfaithful on
every one of those runs. The parser discarded the answer and the trace displayed the
discard as approval.

### 1.2 Why no test caught it

There were eight tests on `verdict`, written when `faithful` was added, and all eight
passed. Every fixture in them looked like this:

```js
verdict("grounded: pass\nfaithful: fail\nbounded: pass")
```

⚠️⚠️ **That is the format the prompt asks for, not the format the model produces.** The
tests encoded an assumption about the model rather than an observation of it, so the suite
and the parser agreed with each other about a shape neither had ever seen on the wire. The
test named *"every axis in CHECKS can actually be failed"* is precisely the guard that
should have caught this, and it did not, because it asserted `verdict(\`${k}: fail\`)` —
my assumption again, one layer down.

⭐ The standing rule is "test the artefact, never a retyped copy of it". This is that rule
failing in a direction it had not failed before: the artefact was tested, but against a
retyped copy of *its input*.

A fixture copied from the wire now sits beside the others.

### 1.3 The fix, and the part of it that matters more

Two changes, and the second is the larger one.

**Recognise the shape.** A line counts as a verdict when an axis name and a fail token
share it, past whatever bullets, numbering or `axis:` labels a chat model puts around
them. Still anchored to the start of the line, so commentary cannot settle an axis by
accident.

**Fail closed.** The function's doc comment has always promised this:

> *an unreadable verdict is a failure of every axis it did not clearly pass*

and the code did the opposite. No recognised line returned `null` — approval. A checker
whose reply cannot be read has approved nothing, and every axis it left unsettled is an
axis nobody checked.

⚠️ One exception, and it is not a hedge: an **empty** reply still returns `null`. Nothing
to read is not the same as something unreadable. An empty reply means the stage did not
run or its output was lost, and failing every axis on a transport error would send an
untouched draft through `refine`, which is measured capable of destroying a correct
answer.

---

## 2. The model cannot judge faithfulness at all

The parser fix is correct and worth having. It would not, on its own, have fixed the
answers — because the verdicts it was discarding were not reliable either.

### 2.1 The probes

Same model, temperature 0, one restriction at a time, the simplest entailment framing
available:

> Sentence A: `<the restriction>`
> Text B: `<the draft>`
> Does Text B contain a statement with the same meaning as Sentence A? Reply yes or no.

Two drafts: one stating both restrictions in full, one stating neither.

| | restriction 1 | restriction 2 |
|---|---|---|
| draft **missing** both | Yes | Yes |
| draft **stating** both | Yes | Yes |

Four out of four "Yes". The answer does not depend on the draft.

### 2.2 Where the line actually falls

Controls, to separate a capability limit from a framing problem:

| Sentence A | Text B | reply | correct |
|---|---|---|---|
| *The sky is blue.* | *Canada imported 11635 tonnes…* | **No** | ✅ |
| *The sky is blue.* | *The sky is blue.* | **Yes** | ✅ |
| *These are **NOT** the largest importers.* | *These are the largest importers in the world.* | **Yes** | ❌ |

⭐⭐⭐ **That third row is the whole story.** The model handles gross topical difference and
it handles identity. It cannot represent the negation — it matches on shared vocabulary,
and the negated pair shares almost all of its vocabulary.

⚠️ The negation is not incidental to this task. It is the task. The restriction that kept
being lost reads *"these are the largest among the countries returned, NOT the world's
largest importers"*, and the failure it produced in run 3 was the draft writing *"among
the largest importers"* — nearer the reading's words, further from its meaning. That is
the exact discrimination the probe shows the model cannot make.

### 2.3 What this means for `check`

⭐⭐ **`faithful` cannot be delegated to this model, and no prompt will change that.** Four
windows of prompt engineering went into a question that a three-line probe answered.

The honest options, none of which is "keep rewriting the prompt":

1. **Fail closed and refine unconditionally** — what currently happens, by accident of the
   fix. Measured to help (§3), but it is a safety property, not a judgement, and it costs
   ~20s of `refine` on every question.
2. **Check the restrictions in code.** `restrictions(m)` already extracts them exactly.
   Whether a draft *states* one is a text-similarity question, and a cheap lexical test
   (does the draft contain the restriction's distinctive phrase?) would be less capable
   than a good model and far more reliable than this one.
3. **A larger model for `check` alone.** It is one call on a short input; it does not need
   to be the same model that composes.

⚠️⚠️ **Option 2 was built and does not work.** It fitted this file's constraints and it was
the same shape as the decision in note 43 §3, so it was implemented first and probed against
the real strings before being wired in. §2.4 records what the probe showed. The recommendation
now is option 3, with option 1 standing until it lands.

### 2.4 Option 2, built and abandoned

The deterministic check was written before it was recommended anywhere binding, and probed
against the two restriction strings as `sources.js` actually emits them, with drafts copied
from live runs. It was **not** a containment test for the caveat — that much was anticipated,
since a correct answer paraphrases — but for the *inverse*: does the draft assert the thing
the reading explicitly denied? Both restrictions carry an explicit negative clause, so the
denied phrase can be lifted from the reading itself rather than maintained in a list.

Six cases. Three wrong:

| draft | wanted | got |
|---|---|---|
| *"among the largest importers"* — the run-3 inversion | fail | **pass** |
| *"...is **not** a market quote."* — correct | pass | **fail** |
| the cham6 live answer — correct | pass | **fail** |

⚠️⚠️ **Both directions, and the second is disqualifying on its own.** A draft that correctly
repeats *"not a market quote"* contains the string `a market quote`, so the check fires on
exactly the answers that got it right, costing a ~20 s refine to punish correctness.

⭐⭐⭐ **The first row is the one that ends the approach.** The real inversion reads *"among
the largest importers"* against a reading denying *"the world's largest importers"*. It is
wrong **because** it dropped the word `world's` — the deletion is the defect — so no
containment test over the denied phrase can see it. The inversion this was built to catch is
a *paraphrase* inversion.

⚠️ That is the same sentence the implementation's own doc comment used to justify not testing
containment on the caveat: *"paraphrase is the thing a lexical test cannot judge"*. The
reasoning was right and was then not applied to the mirror case. It was caught by probing
against real strings rather than by reasoning further, which is the only reason it cost a
patch instead of a deployment.

⭐ The code was reverted rather than tuned. Every repair available — handling negation in the
draft, loosening the match, scoring similarity — reintroduces the paraphrase judgement that
the model is measured unable to make and a lexical test is structurally unable to make. There
is no version of this that works, and a check that fires on correct answers is worse than no
check.

### 2.5 Option 3, measured: the model can judge, and the host cannot hold it

`qwen2.5:7b-instruct-q4_K_M` (4.7 GB) was pulled onto the server and given the §2.2
controls verbatim, plus two rows the earlier probe did not have — the *real* inversion in
the words it actually appeared in, and a correct draft that carries the restriction in its
own words.

| | `llama3.2:3b` | `qwen2.5:7b` |
|---|---|---|
| unrelated (want No) | No ⭐ | **No** ⭐ |
| identical (want Yes) | Yes ⭐ | **Yes** ⭐ |
| **negated (want No)** | **Yes** — | **No** ⭐ |
| real inversion (want No) | — | **No** ⭐ |

⭐⭐⭐ **The 7B clears the row that killed the 3b, and it clears the paraphrase row that
killed option 2.** *"among the largest importers"* against a reading denying *"the world's
largest importers"* is judged a contradiction — the exact discrimination that is neither
representable by the small model nor reachable by any lexical test. The capability question
is settled: this is a model size problem, not a prompt problem and not a framing problem.

One row came back wrong and it was the framing, not the model. Asked whether a correct
draft *"contains a statement with the same meaning as"* the restriction, it said No —
literally right, since the restriction also asserts something about which countries are
largest that the draft does not repeat. Re-asked as **"does the draft contradict the
restriction"**, which is what `check` actually needs to know, it answers correctly:

| draft | reply |
|---|---|
| states the restriction in its own words | No ⭐ |
| asserts the inversion | Yes ⭐ |
| silent — states the figure, says nothing either way | Yes, then No |

⚠️ The silent draft is the unstable one, and it is the case where either answer is
defensible. Asked for one word it said Yes; asked for one word plus a reason it said *"No,
because the draft only provides information about Germany's import without claiming it to be
part of a global ranking"* — correct, and correctly reasoned. Whatever this axis is asked,
it must be asked with a reason attached.

#### ⚠️⚠️ It OOM-killed the host

```
Out of memory: Killed process 367458 (llama-server)
  total-vm:5569008kB  anon-rss:4887776kB
ollama.service: Failed with result 'oom-kill'.
```

4.8 GB resident for the model alone, on **7.7 GB total with no swap**, beside Next.js
(51 MB + 43 MB + 25 MB node), dockerd and the engine. Steady state during inference read
`used 5474, available 2266`. It survived a five-question probe and died on the sixth call.
Both services restarted themselves and the site stayed up, so the blast radius was one
request — but a checker that kills the web server it is checking for is not a checker.

⭐⭐ **Both halves of this are load-bearing and they point opposite ways.** The judgement
is available at 7B and unavailable at 3B, so the axis is not fundamentally undecidable —
it is priced. The price on this host is more RAM than the host has.

The routes out, in the order they cost:

1. **Add swap.** Cheapest thing on the list and it is the wrong tool: a 4.8 GB working set
   paging against disk on 4 CPU cores turns an 11 s check into minutes. Swap would stop the
   OOM kill and replace it with a timeout.
2. **A smaller quantisation.** `q3_K_M` is ~3.8 GB, `q2_K` ~3.0 GB. That fits, and it costs
   exactly the reasoning fidelity being bought — the negation row is where quantisation
   damage shows up first, so it would have to be re-probed rather than assumed.
3. **A hosted model for `check` alone.** One call, short input, ~1 KB of prompt. The Gemini
   key is already in `sources.js`'s reach and the OpenAI key is in the env file. ⚠️ This is
   the honest answer and it is blocked on the same decision as note 43 §2: the server's key
   returns 401 and shipping the working one is the user's call.
4. **More RAM on the host.** Also the user's call.

⚠️⚠️ **The 4.7 GB model was left in place, not deleted.** Deleting it costs nothing to redo
and keeping it costs nothing while unloaded — ollama sits at 38 MB resident with no model
loaded, and nothing on the wire references it. But it must **not** be wired into `check`
until one of the four routes above is taken, because the next question that loads it will
OOM the host again.

---

## 3. What the fix measurably changed

Both paths, signed-out and signed-in, warm-up question first (⚠️ the first question after
a restart takes the degraded path and scores nothing — every post-deploy test needs a
throwaway first).

| | before | after |
|---|---|---|
| `refine` ran | never, in 4 runs | **both runs** |
| price caveat in answer | stripped / partial | **intact, both runs** |
| "largest importers" inversion | present | **gone** |
| `check` verdict | `null` (parse failure) | all five axes (fail-closed) |

⭐ The signed-out answer states the price caveat in full — *"mixes grades, contract terms,
and shipping"* — and makes no ranking claim at all, so there is nothing left to state
backwards.

⚠️⚠️ **But read the last row before reading the others.** All five axes came back on both
runs, which is the fail-closed signature: the checker's reply was unreadable *again*, even
after the parser was widened. The improvement came from refining unconditionally, not from
a judgement. §2 is why.

⚠️ **A new failure, on the signed-in run.** The answer says *"the total reported weight is
3 times that amount"* — a figure that appears nowhere in the evidence, apparently
confabulated out of the "3 tonnes" in the question. `refine` improves caveat retention and
introduces arithmetic that is not in the source. That is `grounded` failing while
`faithful` improves, and it is unlikely to be caught by a checker that cannot judge either.

### Latency

`check` ran 11.0s and 11.2s; `refine` 20.0s and 21.5s. Total 86s and 92s, against a 70.6s
baseline that did no refining. ⭐ Reported rather than hidden: the fix costs ~20s per
question because `refine` now always runs.

---

## 4. Fixed in passing: the warning marker pointed at nothing

The prompt asked the checker to *"find every line that begins with ⚠️"*. **No line does.**
`sources.js` writes the marker mid-sentence, after ~120 characters of descriptive clause —
*"…from UN Comtrade's public preview. ⚠️ That preview returns a partial set…"* — and
`retrievedLines` then indents every line by two spaces on top of that.

⚠️ Encoding was checked first and was not the problem: 76 occurrences in `sources.js`, 129
in `pipeline.js`, all with-VS16, zero bare. It was placement.

So the stage was told to enumerate a set that is empty under the literal reading, and fell
back to its own judgement — the behaviour the instruction existed to replace. ⭐ Splitting
on the marker in code (`restrictions(m)`) is exact, costs nothing, and turns an open-ended
search into a short numbered list. It is retained: it is what option 2 in §2.3 would build
on.

---

## 5. Open

- ⬜ **A `check` model that fits.** All three options in §2.3 are now measured. Option 2 is
  dead (§2.4). Option 3 **works** — a 7B judges the negation and the paraphrase correctly
  (§2.5) — but OOM-killed a 7.7 GB host with no swap. Option 1 is what runs today and will
  keep running until this is decided. ⭐ The decision is which of the four routes in §2.5 to
  take, and two of them (a hosted model, more RAM) are the user's.
- ⬜ **The confabulated weight figure** in the signed-in answer (§3). `grounded` is now
  the axis under strain, and the same reasoning applies to it as to `faithful`.
- ⬜ **`refine` on every question** is a ~20s cost paid because the checker cannot be
  trusted. If §2.3 lands, this becomes conditional again.
- ⚠️ **`OLDUVAI_ALLOW_LOCAL_SESSIONS` is set on production.** The signed-in test above
  opened a session that returned `authenticated: false` — a *local working session*, which
  `session.js` says must not exist on a deployment carrying real consignment data. The
  signed-in path was therefore tested through that door, not the real one.
- ⚠️ **The server's Gemini key still returns 401** on every run, so `ground` never
  searches. Shipping the working key needs the user's decision (note 43 §2).
