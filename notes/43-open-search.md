# 43 — Open search: why the assistant could only answer twelve questions

> *"why is the search not working ? I was expecting any question, to now be answerable...
> there are gemini api tokens, and there is spraypaint, which both are search engines...
> I do not understand why it still only answers items from the local models... that is with
> everything... its so rigid and it will never work.. I can't tell keep telling you the new
> kind of question problem that exists"*

The last sentence is the specification. A system that has to be told about each failing
question, one at a time, is not a research tool — it is a lookup table, and the list of
questions it cannot answer is infinite. This note is about removing the table.

---

## 1. What was actually there

A grep of the whole AI path — `pipeline.js`, `sources.js`, `plan.js`, `agents.js`,
`ollama.js`, `huggingface.js` — for `gemini`, `openai`, `web search`:

**Zero matches**, except one, in `plan.js` line 6, quoting the instruction:

> *"The models are expected to formulate a search query, to different apis, to get results."*

⚠️ The file that was supposed to do this opens by quoting the request and then does not do
it. That is the pattern named in the standing rebuke, in the one place it is most visible.

What exists instead is five hardcoded clients — Open-Meteo, UN Comtrade, World Bank,
PubChem, Nasdaq — and behind `trade`/`chemistry`, a table of **twelve** commodities:

```
chamomile, tea, green tea, coffee, maize, soybeans,
groundnuts, cotton, tobacco, sesame, wheat, sugar
```

(`prices` reaches a narrower **eight** of those — the ones Nasdaq quotes.)

⭐ **Chamomile *is* in it, and that is the more interesting fact.** The question that opened
this note — *"where can I sell chamomile tea leaves"* — was not refused for want of an entry;
it was refused because `chamomille` was spelled with a doubled L and the near-miss guard
correctly declined. The table is not the reason that question failed. It is the reason every
*other* question fails: twelve names is the entire world the assistant can reach, and the
thirteenth thing a person asks about does not exist to it.

### 1.1 The comment that caused the rigidity, and why it was wrong

`sources.js` justifies the table:

> *"Letting the model emit a commodity code would let it invent one — HS codes are six digits
> and a plausible wrong one returns a confident answer about the wrong good."*

⭐ **The premise is true and the conclusion does not follow.** The danger is a *fabricated*
code, and the fix chosen was to enumerate twelve codes by hand. But the real defence against
fabrication is *verification against the authoritative list* — and that list is publicly
available, keyless:

```
https://comtradeapi.un.org/files/v1/app/reference/HS.json
```

**8,262 entries, 6,897 leaf codes, no key, measured this session.** The table of twelve was
not protecting against invention. It was standing in for a lookup nobody wrote.

### ⚠️⚠️ 1.2 And the table is *still load-bearing* — measured, and it changes the design

The obvious conclusion from §1.1 is that the hand table is legacy and the open lookup replaces
it. **That conclusion is wrong, and the measurement that refutes it is the one commodity the
participant actually asked about.** Substring-searched across all 6,897 leaf descriptions:

```
chamomile  -> 0 hits        matricaria -> 0 hits
hibiscus   -> 0 hits        roselle    -> 0 hits
moringa    -> 0 hits        pyrethrum  -> 0 hits
baobab     -> 0 hits
```

⭐ **Chamomile does not appear anywhere in the Harmonized System.** Its code, `121190`, reads:

> *"Plants and parts … n.e.c. in heading no. 1211, of a kind used primarily in perfumery, in
> pharmacy or for insecticidal … purposes"*

— a residual heading that names no crop at all. So `chamomile → 121190` is **human knowledge
the classification does not contain**, and no scorer over the reference file can ever recover
it. The same holds for hibiscus, moringa, pyrethrum and baobab: five of the smallholder crops
this exchange exists for are invisible to the classification that governs their trade.

⚠️ **Therefore the twelve-entry table is consulted first and the open lookup is the fallback**,
not the reverse. This is the terrain-fusion shape exactly: two mechanisms, the narrow one
preferred where it applies, and the wide one covering everything else — and §6's *"the declared
HS table is not deleted"* is a measured requirement rather than the conservatism it reads as.

⚠️ This is the second time the same shape of error has appeared in this codebase: a real
hazard, a defensive constant chosen to avoid it, and the constant itself becoming the defect
(see `SLOW_TIMEOUT_MS` in `sources.js`, raised twice because the bound meant to prevent an
apparent absence was *causing* one). Declaring a closed set is a reasonable move when no open
set exists. It is the wrong move when the open set is one HTTP request away.

---

## 2. The keys — what was measured, and what was wrongly inferred from it

⚠️⚠️ **This section asserted something false and is kept with the correction visible**, because
the mistake is more instructive than the fact. What follows is the original measurement, then
the inference drawn from it, then the later measurement that refuted the inference.

### 2.1 The original probe, which was correct as far as it went

Both engines named in the request were probed on the server, values never leaving a remote
shell variable:

| Key | Length | Prefix | Result |
|---|---|---|---|
| `GEMINI_API_KEY` | 53 | `AQ.A` | **401 `ACCESS_TOKEN_TYPE_UNSUPPORTED`** |
| `OPENAI_API_KEY` | 164 | `sk-proj-` | **401 `Incorrect API key provided`** |

Those two 401s are real and were not in doubt. The server's Gemini credential is rejected.

### 2.2 ⚠️ The inference, which was a guess dressed as a measurement

This note then said: *"A real Gemini API key is 39 characters beginning `AIza`. A 53-character
`AQ.A…` string is an OAuth access token, not an API key"*, and concluded **"it never could
have"** worked. That sentence went into `sources.js` as a doc comment and into the participant-
visible decline text.

⚠️ It was generalised from **one** rejected key to **every** key of that shape. Nothing in the
401 supports that step: `ACCESS_TOKEN_TYPE_UNSUPPORTED` says this credential was refused, not
that all 53-character credentials are.

### 2.3 ⭐ The refutation, from a second key of the identical shape

The participant later added a Gemini key to `web/.env.local`. It measured **53 characters
beginning `AQ.A`** — indistinguishable from the rejected one by the rule above — so the first
reading given was *"that's the same key as before, and it won't work."*

⭐ **Testing it anyway is what found the error.** Against the same endpoint:

```
404 - "This model models/gemini-2.0-flash is no longer available. Please update your
       code to use models/gemini-3.6-flash for the latest features and improvements."
```

⭐ **404, not 401 — the credential authenticated.** A rejected key never gets far enough to be
told which model to use. The prefix rule was wrong, and two keys of the same shape had genuinely
different fates: one rejected, one accepted. Shape was never the discriminator.

### 2.4 ⭐ What is actually true: three failures, three status codes

| code | meaning | what to do |
|---|---|---|
| **401** | the credential is genuinely rejected | replace the key |
| **404** | credential fine, the **model** is retired | update the pinned model |
| **429** | credential and model fine, the **feature** has no quota | enable billing |

All three were observed against this endpoint with real keys. `sources.js` now returns a
distinct reason for each, because they call for three different actions.

### 2.5 ⚠️⚠️ The live blocker is grounding quota, and it is a billing fact

With a valid key and a current model, the isolation test was decisive — same key, same model,
same minute:

```
with    tools:[{google_search:{}}]  →  429 RESOURCE_EXHAUSTED
without tools                       →  200, and the model answers "ok"
```

Probed across six models: `3.6-flash`, `3.5-flash`, `3.5-flash-lite`, `flash-latest` all 429;
`2.5-flash` and `2.5-flash-lite` 404 (that family is retired too). ⚠️ **Account-wide, not
per-model.** The 429 carried **no** `QuotaFailure` violations and **no** `RetryInfo.retryDelay`,
only the bare status — the signature of an account without billing, as distinct from a
per-minute burst limit, which names its metric and its retry delay.

⭐ **Google Search grounding is a billed feature and this account has essentially none of it.**
That is one setting on the participant's Google account (`aistudio.google.com`), not a code
defect and not something this exchange can route around.

### 2.6 ⭐ The ungrounded 200 is deliberately not used

Gemini answers fine without `google_search`. Substituting that would be the easy fix and it is
refused: **an ungrounded answer is the model's recollection, not a retrieval.** §6 states the
rule this file lives by — *nothing retrieved becomes an observation* — and the inverse matters
just as much: nothing *recollected* may be presented where a retrieval was promised. A fluent
paragraph with no citations, sitting where a source belongs, is worse than a decline because it
is **invisible**. So the 429 declines and names quota as the reason.

### 2.7 ⭐ The lesson, which outlives the Gemini question

Two rules came out of this and both are now written into `sources.js`:

  - ⚠️ **A prefix is not a credential test.** The only thing that establishes whether a key
    works is sending it. The rule here was plausible, was stated with the confidence of a
    measurement, and was wrong for four windows.
  - ⭐ **Report the status code, not a story about it.** A 401 folded into "search found
    nothing" is the failure this whole note is about; a 401 folded into "keys of this shape
    never work" is the same failure aimed at the maintainer instead of the participant.

---

## 3. Keyless first, because that is this file's own constraint

`sources.js` states it as a design rule, not a convenience:

> *"A keyed source is one the participant cannot reproduce and one that stops working when a
> key lapses, and a research tool whose evidence evaporates on an expired token is worse than
> one with fewer sources."*

⭐ **That paragraph just predicted this exact failure**, and it was written before the keys
were checked. Two dead keys are the argument's own worked example. So the open search is built
keyless, and a keyed engine is added *on top* when a key exists — never underneath.

Measured this session:

| Engine | Key | Result |
|---|---|---|
| Wikipedia search + summary API | none | ✅ works, 44 hits for `chamomile export market` |
| UN Comtrade HS reference | none | ✅ works, 6,897 leaf codes |
| DuckDuckGo Instant Answer | none | ⚠️ returns empty for general queries — entity lookups only, **not a search engine** |
| Gemini grounded search | ⚠️ needs a valid key | wired, gated, off until a key exists |

⚠️ DuckDuckGo was tested and rejected on measurement rather than assumed to work. It answers
`Abstract: ""` for `chamomile export`. It is not in the implementation.

---

## 4. spraypaint is the wrong engine for this question

The request named spraypaint alongside Gemini, and it is a search engine — but of a different
kind, and three facts decide it:

1. ⚠️ **It is not installed on the server.** `which spraypaint` on `91.98.157.147` returns
   nothing; `/root/.cargo/bin/` holds only the Rust toolchain. A source that works locally and
   not in production is the "evidence evaporates" failure again.
2. ⚠️ **It searches this repo, not the world.** A participant asking where to sell chamomile
   is not asking what this codebase says about chamomile.
3. ⚠️⚠️ **It would leak.** spraypaint indexes file *content* with no `.gitignore` awareness and
   re-reads snippets from disk at query time. A dry run of credential-shaped terms against this
   very tree allocated a passage from `.claude/settings.local.json`, which holds a live gateway
   credential. Exposing that through a web-facing assistant endpoint is not acceptable at any
   convenience.

⭐ **What replaces it** (per the standing rule that a rejection names its replacement): the
job spraypaint would do here — *"what does this exchange itself say about X"* — is served by
`documents`, a source that searches `notes/` and the module doc comments through the existing
index, **local-only, gated behind `envKey`-style availability, and never reading dotfiles**.
That is deferred to §7 rather than dropped, because the question that motivated this note is
about the world, not about the repo.

---

## 5. What is built

Three changes. The contract in `sources.js` is unchanged — a source is
`{label, about, needs, envKey, fetch}` returning `{ok, lines}`, and `fetchSource` stamps
`asserted` centrally — so every one of these is a *new entry*, not a rewrite.

### 5.1 `commodity` — the HS table becomes a lookup

A new source resolving *any* commodity word to its HS code against the live UN reference —
⚠️ **behind** the twelve-entry table, not in place of it, for the reason §1.2 measures.

⚠️ **Scored, not substring-matched.** The naive `includes()` the current planner uses returns
**53 hits for `tea`, led by frozen crustaceans** ("...smoked, cooked or not before or during
smoking..."). That is the wrong-good failure arriving through the front door. So:

- word-boundary match, not substring;
- a hit in the *leading* clause of the description outranks one in a trailing exclusion;
- `n.e.c.` and `other than …` clauses are down-weighted — they name what a code *excludes*;
- ⭐ **when the top two candidates score within a hair of each other, the code is not chosen**
  — the question is returned with both, in the same spirit as `cell.js` declining to rank
  overlapping bands rather than inventing a tie-break.

⭐ The near-miss spelling guard in `plan.js` (`chamomille` → `chamomile`) **survives
unchanged**, and it must: it is what makes the declared table's precedence safe, since a typo
that slipped past it would now reach an open lookup and resolve to *something* rather than to
nothing. ⚠️ Its `via: "spelling"` return is read by `pipeline.js` and must not be collapsed
into `"none"`.

#### ⭐ What the scorer actually does, measured against all 6,897 leaves

25 commodities probed: **13 resolve to a single code**, **7 decline as ties**, **5 report the
commodity is absent from HS** — which is the correct answer for chamomile, hibiscus, moringa,
pyrethrum and baobab. Before the rules below, eight of the 25 returned nothing at all and `tea`
was unreachable entirely.

Each rule in `lib/silk/hs.js` exists because a named commodity failed without it:

| Rule | The failure it fixes |
|---|---|
| `MIN_TERM_LEN = 3` | at 4, `tea` scored nothing and the whole tea family vanished |
| plural folding | `avocado` missed `080440 … avocados` |
| `ALIASES` | `groundnuts` missed `Ground-nuts`; `soybeans` missed `Soya beans` |
| exclusion clauses score 0 | `maize` resolved to a residual oils code that names it as excluded |
| lead-clause coverage | `raw honey` resolved to `530511 -- Raw`, a **flax fibre** row |
| `isStub` skip | same row: a one-word description scores perfect coverage on one query word |
| `PRESENTATIONS` | but `090500 Vanilla.` is *also* one word, and demoting it sent vanilla to the ground-spice subheading |
| heading-aware tie | `groundnuts` ties across seed/in-shell/shelled — one good, so answer; `raw honey` ties across flax and honey — two goods, so decline |

⭐ That last row is the rule worth keeping: **the test is not whether scores are close but
whether the close candidates agree about what the good is**, read off the four-digit heading,
which is the classification's own answer rather than one invented here.

⚠️ **A tie is a real outcome and is rendered as one.** `cotton` ties across chapters 52, 58,
61 and 63 — raw fibre, fabric, garments, sacks — and that is not a defect to be tuned away: the
word alone does not say which, and the classification is right to be asked. The declared table
answers it as `520100` because a person verified that the exchange means raw fibre.

### 5.2 `reference` — Wikipedia, keyless, cited

Search + summary, returning prose with the article URL. This is what answers the questions no
table anticipated: what a crop is, where it grows, how it is processed, what it is used for.

⚠️ It is `asserted`, like everything else here, and its citation is rendered. Wikipedia is a
tertiary source and the answer says so.

### 5.3 `search` — Gemini grounded search, gated

Written, wired, and **off** until a valid key exists. `fetchSource` already reports
`no GEMINI_API_KEY configured` as a stated absence, which is the honest behaviour today.

⚠️ Two response shapes exist in Google's own current docs — the `generateContent` +
`groundingMetadata` shape and the newer `interactions` + `annotations` shape. The client
handles both and reports which it used, rather than assuming, because the docs disagree and
the key could not be used to settle it.

### 5.4 The planner: no match now means *search*, not *decline*

This was meant to be the smallest change of the four. It was the largest, because making a
question reach a source exposed two ways it can reach the *wrong* one.

`plan.js` ended:

```js
if (!wantsMarket && !wantsChem && !wantsWeather) {
  return { plan: [], via: "none",
    note: "The question does not ask for external market, chemical, or weather context." };
}
```

⚠️ Three regexes decide whether a question deserves any lookup at all, and everything outside
them is refused before a single source is consulted. **That line is the rigidity.**

⭐ It became: an unmatched question falls through to a fallback plan, `via: "open"`. The
regexes stay — they are a *fast path* to the right specific source, which is what they were
good at — but they no longer gate the stage.

**Three sources in the fallback, not the two this section originally named:**

```js
const asWords = subject(searchable);

if (searchable.length >= MIN_SEARCHABLE) {
  fallback.push({ source: "reference", params: { query: asWords } });
  if (process.env.GEMINI_API_KEY) {
    fallback.push({ source: "search", params: { query: searchable } });
  }
  if (!commodity) fallback.push({ source: "commodity", params: { commodity: asWords } });
}
```

⭐ `commodity` was added because §1.2 is right: the open HS lookup is the *fallback* for the
6,885 goods the declared table does not name, so it belongs on the path taken when nothing
matched. ⚠️ It is appended to **every** open question, which makes the 1.9 MB reference fetch
per cold start the live latency — see §7, now un-deferred by measurement rather than guess.

⚠️ The `search` gate tests **presence** of `GEMINI_API_KEY`, not validity. A key that exists
and is rejected produces a *reading that declines with the reason*, which is the behaviour this
exchange wants; a key that is absent should not produce a reading at all. Those are different
facts and the plan is not the place to conflate them.

⭐ **The matched path was bypassing all of this, and that was a bug.** A question that hit
`wantsMarket` got the declared-table plan and nothing else — so *"what is the price of tea"*
reached Nasdaq and never reached Wikipedia. The fallback now *augments* a matched plan rather
than only replacing an empty one.

#### ⚠️⚠️ 5.4.1 A match earned by a form word is a wrong match, not a weak one

Asked *"who buys dried moringa leaves"* against the running deployment, the resolver returned
a tie across three codes and the composer wrote a paragraph about **iron leaf-springs**:

```
091040 s=4 on=["leav"]   - Thyme; bay leaves
732010 s=4 on=["leav"]   Iron or steel; leaf-springs and leaves therefor
732020 s=4 on=["leav"]   Iron or steel; helical springs and leaves for springs
```

⭐ **Every candidate scored on `leav` and on nothing else** — measured. `moringa` appears in
**zero** of the 6,897 leaves, so the question was being classified on the grammatical residue
of itself. The tie rule then fired *correctly* (three distinct headings) and the caller
rendered the tie, which is how a working guard produced a wrong answer.

⚠️ **Two narrower fixes were tried first and are recorded because they failed:**

  - **Stripping question words** rescues `avocado` and `chamomile tea leaves` — and does not
    touch this case, because "dried moringa leaves" contains no question words.
  - **Heading spread** (how many four-digit headings a term touches) inverts: `leav` touches
    2 headings and `maize` touches 9, so the noise word looks *more* specific than the good.

⭐ What separates them is not how common a word is but **what kind of word it is**, and
`hs.js` already had that written down. `presentationOnly` reuses `PRESENTATIONS` — the
classification's own notion of a word naming a form rather than a good — and adds no new
threshold and no new vocabulary. The set was widened with the plant parts a *person* uses
("leaves", "pods", "stems"), which is the query side rather than the description side.

⚠️ Deliberately narrow: a row matching a presentation **and** a real good keeps its score in
full, so `"raw cotton"` still resolves to `520100`. A test guards that narrowness.

#### ⭐ 5.4.2 A question is not a subject

`hs.js` alone fixes moringa and nothing else. The other half is that the words a person uses
to **ask** were being fed to a word-matcher as if they described a **good**. `subject()`
strips them, and the lookup sources get the subject while the model gets the sentence:

```
question                                  subject               before        after
who buys dried moringa leaves             dried moringa leaves  tie x3    →  none
where can I sell chamomile tea leaves     chamomile tea leaves  tie x5    →  090220
what are the export markets for avocado   avocado               tie x3    →  080440
who imports sesame seed from Zambia       sesame seed Zambia    tie x5    →  151550
I have 3t of hibiscus, who wants it       3t hibiscus           tie x3    →  none
```

⭐ **The hibiscus row matters as much as the rescues.** Its old answer was a tie across
`285100`, `285300` and `490700` — **inorganic fluorides and printed matter** — reached
because "have", "wants" and "it" happened to score. `none` is correct: hibiscus is absent from
HS, and saying so is a fact about the classification rather than a failure to look.

⚠️ **`search` keeps the whole sentence.** Gemini grounding reads natural language, and *"who
buys dried moringa leaves"* is a better prompt for it than *"dried moringa leaves"*. Sending
one string to a word-matcher and to a language model is how one of them ends up mis-served;
the patch that split them asserts the `search` push still receives the sentence, so a later
edit cannot silently re-merge them.

⚠️ **Two cases it does not fix, checked rather than assumed:**

  - `"what is the price of maize in Zambia"` → `maize Zambia`, still a tie. ⭐ A country
    list would be a second vocabulary invented for one case; a tie is an honest decline, and
    the trade sources take the country through their own parameter anyway.
  - `"raw cotton"` → ties across gauze, garments and woven fabric. That is **real** ambiguity
    between a fibre and the things made from it, and declining is right.

⚠️ One implementation note that is a bug waiting to happen: `MARKET_WORDS` is used with
`.test()` and must **not** carry `g` (a global regex is stateful via `lastIndex` and returns
alternating answers), while the stripper must carry `g` or it removes only the first market
word. Both are built from one `MARKET_VOCAB` string so a word added to one cannot go missing
from the other. Adding `buy|buys|buying` there was a **routing** change as well: the list had
`buyer` and `buyers` but not the verb they come from.

#### ⭐ 5.4.3 Measured on the deployment, both paths

*"who buys dried moringa leaves"*, signed in — `shape: staged`, 73.5s:

| source | before | after |
|---|---|---|
| Wikipedia | "Ilocano people" | **"Moringa oleifera is a short-lived, fast-growing, drought-resistant tree..."** |
| UN Comtrade HS | tie across bay leaves and iron leaf-springs | **declines: "named nowhere in the Harmonized System... a fact about the classification rather than a failure to look"** |
| World Bank | — | declines: "needs country, which the question did not supply" |
| Gemini | — | declines: key rejected (§2) |

*"where can I sell chamomile tea leaves"* — the question from the complaint that opened this
note — now answers with **HS 121190**, named importers with tonnages and values, an implied
price of ~4062 USD/tonne, and its own caveat that the preview returns a partial set of
reporting countries. Wikipedia resolves *Matricaria chamomilla* and names the two articles it
did not read.

⚠️ **The composer is now the weak link, and this is newly visible.** On the signed-out path
the first call after a restart takes the `degraded`/`direct` route with a 500-token cap, and
wrote *"A missing record blocks the answer"* while four correct readings sat underneath it.
Signed in, the same question composes properly. That is a composition problem, not a retrieval
one, and it only became legible once retrieval stopped being wrong.

---

## 6. What this deliberately does not change

- ⚠️ **Nothing retrieved becomes an observation.** `fetchSource` stamps `asserted`; search
  results are context for a person reading a sentence, never evidence in a coalition, never a
  value in an entry. `README.md`'s three exclusions are untouched.
- ⚠️ **No ranking of participants.** These are public reference sources; the engine addresses
  none of them.
- ⭐ **Citations are rendered, not implied.** `retrievalDetail` already names each source in the
  trace and `compose` is already instructed not to attribute one source's number to another.
  A search result carries its URL for the same reason a terrain band carries which DEM it came
  from.
- ⚠️⚠️ **The declared HS table is not deleted, and §1.2 is why.** It stays as the *first*
  path for the twelve commodities whose codes were verified by hand — five of which cannot be
  found in the classification at all. Search covers the rest. Two mechanisms, the narrow one
  preferred when it applies — the same shape as the terrain fusion.

---

## 7. Deferred, with the trigger that un-defers it

- **`documents` (local corpus search over `notes/`).** Un-defer when a question is about how
  this exchange works rather than about the world. ⚠️ Must never index dotfiles.
- **Keyed search beyond Gemini** (Brave, Tavily, SerpAPI). Un-defer if a valid Gemini key does
  not arrive and open search proves insufficient on its own.
- **HS reference caching.** The file is 1.9 MB and fetched per cold start. ⭐ **The trigger
  has fired.** §5.4 appends `commodity` to every open question, so the fetch is now on the
  path of *all* of them rather than the twelve that matched. Un-deferred.
