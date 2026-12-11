/**
 * Turning a question into lookups.
 *
 * # ⭐ This is the part `notes/31` asked for and I did not build
 *
 * *"The models are expected to formulate a search query, to different apis, to get results."*
 * That sentence describes a planner: the model reads the question, decides which sources bear
 * on it, and emits the parameters each one needs. `ground` then executes those lookups and the
 * results — real numbers from real sources — are what `compose` writes from.
 *
 * Without it, `ground` asked a model to *speculate about what would need to be true* and passed
 * the speculation to `compose` as retrieved material. That is why the tea answer was about
 * coordinates: the coordinates were the only concrete thing in the prompt.
 *
 * # ⚠️ The model chooses *which* sources, never *what they return*
 *
 * The planner picks from a closed set declared in `sources.js` and fills a small, typed
 * parameter list. It cannot invent a source, cannot supply a URL, and cannot supply an HS code
 * or a compound name — those come from declared tables, for the reason `sources.js` gives:
 * a fabricated six-digit code returns a confident answer about the wrong good.
 *
 * ⭐ So the model's discretion is *routing*, and the facts are the sources'. That split is what
 * keeps this from becoming the deterministic-synthesis violation `README.md` excludes — nothing
 * the model emits here becomes a value; it becomes a decision about which public API to call.
 *
 * # ⚠️ Why a deterministic pass runs first
 *
 * A model call costs 40–80s on the hardware this runs on. Most questions name their commodity
 * in plain words, and matching "chamomile" against a twelve-entry table is free and exact.
 * So `plan` extracts what it can by matching, and only asks the model when the match is empty
 * *and* the question looks like it wants external context. On the measured machine that is the
 * difference between one added stage and two.
 */

import { KNOWN_COMMODITIES, SOURCES } from "./sources";
import * as ollama from "./ollama";

/** ⚠️ Notes for a machine, not prose. Same reasoning as `TOKEN_CAP` in `pipeline.js`. */
const PLAN_TOKEN_CAP = 150;

/**
 * ⚠️ Words that mean the question is about a market rather than about the participant.
 *
 * Crude on purpose. The alternative is a model call to classify intent, which costs a stage to
 * save a regex — the same trade `facts.js` makes for its elevation gate, and for the same
 * reason.
 */
const MARKET_VOCAB =
  "sell|sold|selling|sale|buy|buys|buying|bought|buyer|buyers|market|markets|export|exports|" +
  "exporting|import|imports|importer|importers|price|prices|pricing|worth|demand|trade|volume|" +
  "per capita";

/**
 * ⚠️ Two regexes, one vocabulary, and the duplication is **required** rather than untidy.
 *
 * `MARKET_WORDS` is used with `.test()` and must **not** carry `g`: a global regex keeps a
 * `lastIndex` between calls, so `.test()` on one returns true, then false, then true for the same
 * string. `MARKET_STRIP` is used with `.replace()` and must carry `g`, or only the first market
 * word in a sentence is removed. Deriving both from `MARKET_VOCAB` is what keeps a word added to
 * one from going missing in the other.
 *
 * ⭐ `buy`/`buys`/`buying` were added here, and that is a routing change as well as a stripping
 * one. *"who buys dried moringa leaves"* is a market question by any reading, and it was not
 * being treated as one — the list had `buyer` and `buyers` but not the verb they come from.
 */
const MARKET_WORDS = new RegExp("\\b(" + MARKET_VOCAB + ")\\b", "i");
const MARKET_STRIP = new RegExp("\\b(" + MARKET_VOCAB + ")\\b", "gi");

const CHEMISTRY_WORDS =
  /\b(compound|compounds|chemical|chemicals|extract|extraction|precursor|precursors|oil|essential oil|active|process|processing|value.?add)\b/i;

/**
 * ⚠️ The shortest question worth sending to an open search.
 *
 * Four characters, which is one real word. Below it there is no subject: `"hi"` and `"?"` route
 * to whatever Wikipedia happens to title, and an answer about a different thing is worse than a
 * stated absence. ⭐ This is the *only* thing that now disqualifies a question from being
 * searched — it replaces a gate made of thirty market words with a gate made of having a
 * subject, which is the distinction that actually predicts whether a lookup can succeed.
 */
const MIN_SEARCHABLE = 4;

/**
 * ⭐ Words a person uses to **ask**, which say nothing about **what** is being asked about.
 *
 * Two lists, because they are two different mistakes. This one is grammar — interrogatives,
 * pronouns, articles, prepositions. `MARKET_STRIP` above is the vocabulary this file already
 * uses to *route* a question, and once it has done that job it is spent: having decided "this is
 * a market question", the word "sell" must not then go on to help decide *which commodity*,
 * because it names no commodity.
 */
const ASK_WORDS = new RegExp(
  "\\b(what|which|who|whom|whose|where|when|why|how|is|are|was|were|do|does|did|can|could|" +
    "should|would|will|shall|may|might|i|me|my|we|our|us|you|your|it|its|there|here|any|some|" +
    "the|a|an|of|for|to|in|on|at|with|from|about|and|or|but|if|that|this|these|those|much|" +
    "many|good|best|please|tell|show|find|get|help|know|want|wants|need|have|has|had)\\b",
  "gi",
);

/**
 * ⭐ Reduce a question to the words that might name a good.
 *
 * # ⚠️⚠️ Measured, against the live 6,897-code reference
 *
 * Written after *"who buys dried moringa leaves"* came back as a paragraph about **iron
 * leaf-springs**. That particular case is fixed in `hs.js` — the resolver now refuses a match
 * earned only by a form word — and this fixes a different half of the same defect, which the
 * `hs.js` change does not reach. Both were needed, and the measurement shows why:
 *
 * ```
 * question                                  subject               before        after
 * where can I sell chamomile tea leaves     chamomile tea leaves  tie x5    →  090220
 * what are the export markets for avocado   avocado               tie x3    →  080440
 * who imports sesame seed from Zambia       sesame seed Zambia    tie x5    →  151550
 * I have 3t of hibiscus, who wants it       3t hibiscus           tie x3    →  none
 * ```
 *
 * ⭐ The last row is the point as much as the first three. The old answer was a tie across
 * `285100`, `285300` and `490700` — **inorganic fluorides and printed matter** — reached
 * because "have", "wants" and "it" happened to score. `none` is the correct answer: hibiscus is
 * absent from HS entirely, like chamomile and moringa, and saying so is a fact about the
 * classification rather than a failure to look.
 *
 * ⚠️ This applies **only** to the lookup sources — `reference` and `commodity`, which match on
 * words. `search` keeps the whole sentence, because Gemini grounding reads natural language and
 * *"who buys dried moringa leaves"* is a better prompt for it than *"dried moringa leaves"*.
 * Sending one string to a word-matcher and to a language model is how one of them ends up
 * mis-served.
 *
 * ⚠️ Two cases it does **not** fix, checked rather than assumed:
 *
 *   - `"what is the price of maize in Zambia"` → `maize Zambia`, still a tie. `zambia` scores
 *     in zero leaves and this has no notion of a country. ⭐ Adding a country list to strip it
 *     would be a second vocabulary invented for one case; a tie is an honest decline, and the
 *     trade sources take the country through their own parameter anyway.
 *   - `"raw cotton"` → ties across gauze, garments and woven fabric. That one is **real**
 *     ambiguity between a fibre and the things made from it, and declining is right.
 */
export function subject(query) {
  const bare = String(query ?? "")
    .replace(/[?!.,;:"']/g, " ")
    .replace(ASK_WORDS, " ")
    .replace(MARKET_STRIP, " ")
    .replace(/\s+/g, " ")
    .trim();

  // ⚠️ If stripping leaves nothing usable, the question was all grammar and the original is no
  // better — hand back the original rather than an empty string, and let `MIN_SEARCHABLE`
  // decide. Returning "" here would silently drop the source instead of letting it decline.
  return bare.length >= MIN_SEARCHABLE ? bare : String(query ?? "").trim();
}

const WEATHER_WORDS =
  /\b(weather|rain|rainfall|forecast|temperature|dry|drought|wet|humid|humidity|wind|season|planting|harvest)\b/i;

/**
 * ⭐ Find a declared commodity in the question by plain substring match.
 *
 * ⚠️ Longest first. "green tea" and "tea" both match a question about green tea, and matching
 * "tea" would look up HS 090240 — black tea in bulk — and return a confidently wrong market.
 *
 * Returns `{ commodity, nearMiss }`. `nearMiss` is a commodity the question probably meant but
 * did not spell exactly; when it is set, `commodity` is not to be used.
 *
 * # ⚠️ Why longest-first was not enough, measured
 *
 * The participant's own question read *"I have 3t of chamomille tea leaves, where can I sell
 * them?"* — chamomile with a doubled L. `"chamomile"` is not a substring of `"chamomille"`, so
 * that entry never matched, `"tea"` did, and the exchange answered with **black tea import
 * markets** — Chile, Sri Lanka, tonnages, an implied price per tonne. Every figure was copied
 * from UN Comtrade correctly. They were figures for the wrong crop.
 *
 * ⭐ That is worse than answering nothing, and it is the exact failure the comment above was
 * written to prevent, reached by a route it did not cover. The whole reason `sources.js` keeps
 * HS codes in a declared table is that *"a wrong HS code returns a confident, well-formed answer
 * about a different good"* — and a typo walked straight past the table into the same outcome.
 */
function commodityIn(text) {
  const t = (text ?? "").toLowerCase();
  const byLength = [...KNOWN_COMMODITIES].sort((a, b) => b.length - a.length);
  const matched = byLength.find((c) => t.includes(c)) ?? null;

  // ⚠️ **A near miss is checked even when something matched, and especially then.** The
  // dangerous case is not "nothing matched" — that already declines honestly. It is a *shorter*
  // commodity matching while a longer one sits one letter away in the same sentence, because
  // that produces an answer rather than a refusal.
  const words = t.match(/[a-z]+/g) ?? [];
  const near = byLength.find(
    (c) =>
      c !== matched &&
      // Only single-word entries. "green tea" cannot be compared against one word, and the
      // compound entries are already reached by exact match when they are spelled at all.
      !c.includes(" ") &&
      // ⚠️ Not a substring of the text — if it were, it would have matched above and be the
      // answer. This looks only at words the exact pass rejected.
      !t.includes(c) &&
      words.some((w) => isNearMiss(w, c))
  );

  // ⭐ A near miss that is *longer* than what matched overrules it: "chamomille" beats "tea".
  // A near miss when nothing matched is reported too, so the participant is told which crop the
  // exchange thought they meant instead of being told it knows no crop by that name.
  if (near && (!matched || near.length > matched.length)) {
    return { commodity: null, nearMiss: near };
  }
  return { commodity: matched, nearMiss: null };
}

/**
 * ⚠️ One edit away from `target`, and no closer than that.
 *
 * # ⭐ Why this is not, and must not become, fuzzy commodity matching
 *
 * This function never *selects* a commodity. Its only caller uses it to **withhold** one — to
 * turn a confident answer about the wrong crop into a question. Widening it costs nothing when
 * it is wrong, because being wrong here means asking rather than asserting.
 *
 * ⚠️ Selecting on a near miss would be the opposite trade, and is the reason the threshold is
 * one edit rather than a ratio: `sesame` and `sugar` differ by three, `maize` and `wheat` by
 * four, and a looser rule would silently route a question about one to the HS code of another.
 * At distance one no two entries in the table collide — checked against the twelve.
 *
 * ⚠️ Short words are excluded outright. Every four-letter string is one edit from several
 * others, and "team", "teas", "sell" would each start proposing crops.
 */
function isNearMiss(word, target) {
  if (word.length < 5 || target.length < 5) return false;
  if (Math.abs(word.length - target.length) > 1) return false;
  return editDistanceWithin1(word, target);
}

/**
 * True when `a` and `b` differ by at most one insertion, deletion, or substitution.
 *
 * ⭐ Written out rather than a full Levenshtein matrix because only the bound matters here, and
 * a bound of one is a single pass: find the first difference, then require the remainders to be
 * equal under exactly one of the three edits.
 */
function editDistanceWithin1(a, b) {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;

  let i = 0;
  while (i < short.length && short[i] === long[i]) i += 1;

  return short.length === long.length
    ? // Substitution: the tails after the differing character must match.
      short.slice(i + 1) === long.slice(i + 1)
    : // Insertion in `long`: skip that one character and the rest must match.
      short.slice(i) === long.slice(i + 1);
}

/**
 * Build the lookup plan for one question.
 *
 * Returns `{ plan, via, note }` — `plan` is an array of `{source, params}`, `via` names how the
 * plan was arrived at, and `note` explains an empty plan.
 *
 * `via` is one of:
 *   - `"matched"`  — a declared commodity or a topic word routed straight to a specific source.
 *   - `"open"`     — ⭐ nothing specific matched, so the question goes to the open sources as
 *                    written. **This is the path that makes an unanticipated question answerable**,
 *                    and it costs no model call.
 *   - `"model"`    — the base model chose the sources.
 *   - `"spelling"` — ⚠️ a near-miss on a declared commodity; the note *is* the reply.
 *   - `"none"`     — nothing to look up at all.
 *
 * ⚠️ `position` is the participant's own estimate, passed in rather than read here. Weather
 * needs a coordinate, and the only honest coordinate is the fused one — but it is supplied
 * **only when it rests on an observation**. `facts.js` is explicit that the uninformed prior
 * "must NOT be used to derive anything about their location — not weather, not distance".
 * Fetching a forecast for the centroid of the country would be exactly that.
 */
export async function plan({ query, understanding, base, position }) {
  const text = `${query ?? ""}\n${understanding ?? ""}`;
  const { commodity, nearMiss } = commodityIn(text);
  const wantsMarket = MARKET_WORDS.test(text);
  const wantsChem = CHEMISTRY_WORDS.test(text);
  const wantsWeather = WEATHER_WORDS.test(text);

  const measured = position?.rests_on_observation === true;
  const at = position?.at ?? null;

  // ⚠️ **Asks, rather than guessing either way.** The question spelled something one letter
  // from a crop this exchange holds. Looking up `nearMiss` would be the model-fabricates-an-HS-
  // code failure with a spellchecker in place of the model; looking up whatever *did* match is
  // what returned black-tea markets for a chamomile question. Neither is defensible, and the
  // participant can settle it in four words.
  //
  // ⭐ This runs before the plan is built, so no source is consulted at all — a wrong lookup is
  // not merely unreported here, it does not happen.
  // ⭐ `via: "spelling"` rather than `"none"`, and the distinction is load-bearing rather than
  // cosmetic. Both return an empty plan, but they are different *kinds* of empty: "the question
  // did not ask for external context" leaves the model with a question it can still answer, while
  // this one leaves it with a question it must not answer — the note is not context for a reply,
  // it **is** the reply. `pipeline.js` reads this value to decide that, so it must not be
  // collapsed back into `"none"` for tidiness.
  if (nearMiss) {
    return {
      plan: [],
      via: "spelling",
      note:
        `This exchange holds trade data for "${nearMiss}" but the question does not spell it ` +
        `exactly, so no lookup was made — an approximate match would return figures for a ` +
        `different crop. Ask again spelling it "${nearMiss}" if that is the one meant. ` +
        `The full list: ${KNOWN_COMMODITIES.join(", ")}.`,
    };
  }

  // ⭐ The open sources are built *before* the fast path, not after it, and that ordering is
  // the whole of the second fix. Building the list costs nothing — it is string work, and no
  // source is fetched until `fetchAll` runs — so there is no reason to make the specific
  // routes return before it exists.
  const searchable = String(query ?? "").trim();

  // ⭐ The lookup sources get the **subject**; the language model gets the **sentence**. See
  // `subject()` above for the measurement — one string served both badly.
  const asWords = subject(searchable);
  const fallback = [];

  if (searchable.length >= MIN_SEARCHABLE) {
    // ⭐ Wikipedia first, and unconditionally, because it is keyless. `sources.js` states the
    // rule this follows: *"a research tool whose evidence evaporates on an expired token is
    // worse than one with fewer sources"*. The open path must not depend on a credential.
    fallback.push({ source: "reference", params: { query: asWords } });

    // ⚠️ Gemini is added only when a key is configured, and ⚠️⚠️ **`process.env` can only test
    // that a key is present, never that it works**. Measured on this deployment: the variable
    // is set and holds a Google OAuth access token, so the source is planned, runs, and is
    // refused 401. That is not a bug to hide — `sources.js` reports the rejection in those
    // words rather than as "no results", which is the distinction that matters. The gate stops
    // a plan from carrying a source when *nothing at all* is configured; it cannot stop one
    // from carrying a source configured wrongly.
    if (process.env.GEMINI_API_KEY) {
      fallback.push({ source: "search", params: { query: searchable } });
    }

    // ⭐ A named commodity with no other route still gets its code looked up. This is the case
    // the twelve-entry table could never reach: a crop nobody declared, asked about in a
    // sentence with no market word in it. `commodity` consults the declared table first and the
    // open HS reference second, so a hand-verified code still wins where one exists.
    if (!commodity) fallback.push({ source: "commodity", params: { commodity: asWords } });

    // ⭐ notes/43 §7 deferred a `documents` source until a question was about the exchange
    // itself. It is planned on every open question rather than behind a vocabulary of
    // "exchange words", because the source answers that question itself: spraypaint's coverage
    // verdict declines when the notes do not hold the question's words, and a declined
    // reading is a stated absence, not a passage about something else (notes/50 §4).
    fallback.push({ source: "documents", params: { query: asWords } });

    // ⭐ One probe of one scholarly index: what research says about the subject. Keyless, and
    // the papers are cited by DOI, like Wikipedia's article URL.
    fallback.push({ source: "literature", params: { query: asWords } });
  }

  const out = [];

  // ⭐ The commodity path. A named commodity plus a market question is the tea case exactly,
  // and it resolves with no model call at all.
  if (commodity && (wantsMarket || !wantsChem)) {
    out.push({ source: "trade", params: { commodity } });
  }
  if (commodity && wantsChem) {
    out.push({ source: "chemistry", params: { commodity } });
  }

  if (wantsWeather && measured && at) {
    out.push({
      source: "weather",
      params: { latitude: at.latitude.toFixed(4), longitude: at.longitude.toFixed(4) },
    });
  }

  // # ⚠️⚠️ A matched question was left *worse off* than an unmatched one, and it was measured
  //
  // The first cut of this fix returned here, with `out` alone. Asked
  // *"who buys dried moringa leaves"* against the running deployment, the word **buys** hit
  // `MARKET_WORDS`, the specific path fired, and the answer came back built on one source that
  // declined: *"World Bank — needs country, which the question did not supply"*. Wikipedia was
  // never consulted, because a market word had already decided the question was handled.
  //
  // ⚠️ That is the same rigidity as the block below, wearing the opposite mask. There it was
  // *"no market word, so no lookup"*; here it was *"a market word, so no **other** lookup"*.
  // Both mistake a regex hit for knowledge of what the question needs.
  //
  // ⭐ So the open sources are a **floor, not a last resort**. They are appended to the
  // specific plan rather than replaced by it, and the ordering is deliberate: `out` leads, so
  // the trade or chemistry figure is the first reading the composer sees and the encyclopaedia
  // is context behind it. `fetchAll` runs the plan concurrently, so this costs no latency
  // beyond the slowest source already in it.
  if (out.length) return { plan: [...out, ...fallback], via: "matched", note: null };

  // # ⭐⭐ Nothing matched, and that is a reason to search rather than to decline.
  //
  // This block used to end the stage:
  //
  // > ```js
  // > if (!wantsMarket && !wantsChem && !wantsWeather) {
  // >   return { plan: [], via: "none", note: "The question does not ask for external ..." };
  // > }
  // > ```
  //
  // ⚠️⚠️ **Three regexes decided whether a question deserved any lookup at all**, and everything
  // outside them was refused before a single source was consulted. That is the rigidity the
  // participant named: *"I can't keep telling you the new kind of question problem that exists"*.
  // A system that has to be told about each failing question, one at a time, is a lookup table,
  // and the list of questions it cannot answer is infinite.
  //
  // ⭐ The regexes are kept and demoted. They were good at one thing — routing straight to the
  // *right specific source* with no model call — and they stay above, as a fast path. What they
  // are no longer is a gate on the whole stage.
  //
  // ⚠️ The word gate is replaced by a *shape* gate, and the distinction is the point. `reference`
  // and `search` take the question as given, so the only thing that disqualifies a question is
  // having no subject for them to look up — not failing to contain one of thirty market words.
  if (!wantsMarket && !wantsChem && !wantsWeather) {
    // ⚠️ Still a stated absence when there is nothing to search *with*. An empty or one-word
    // question has no subject, and routing it to Wikipedia returns whatever that word happens to
    // title — an answer about a different thing, which is worse than saying nothing.
    if (!fallback.length) {
      return {
        plan: [],
        via: "none",
        note:
          "The question is too short to look anything up. Name the crop, place or subject it " +
          "is about and it will be searched.",
      };
    }

    // ⭐ This is the fix. An unmatched question now reaches the open sources instead of a
    // refusal, and it does so **without a model call** — the 40–80s routing stage is skipped
    // entirely, because there is nothing to route: the question itself is the query.
    return { plan: fallback, via: "open", note: null };
  }

  const asked = await ask({ query, understanding, base });

  if (!asked.length) {
    // ⭐ The model declined to route, which used to end here with a note listing twelve
    // commodities — a sentence that answered a question about the world by describing the
    // limits of a table. The open sources are the answer to that: the model failing to pick a
    // specific source is not evidence that nothing can be looked up.
    if (fallback.length) return { plan: fallback, via: "open", note: null };

    return {
      plan: [],
      via: "model",
      note: commodity
        ? null
        : `No source could be selected. This exchange looks up trade data only for: ${KNOWN_COMMODITIES.join(", ")}.`,
    };
  }

  // ⭐ The model's routing is treated exactly as the regexes' is — a specific answer worth
  // leading with, not a reason to stop looking. A 3b model that picks one source has not
  // established that the others are irrelevant; it has established that one is relevant.
  return { plan: [...asked, ...fallback], via: "model", note: null };
}

/**
 * Ask the base model to route.
 *
 * ⚠️ **Constrained output, parsed forgivingly.** A 3b model asked for JSON produces JSON with a
 * preamble, or with a trailing comma, or wrapped in a fence. So the format is one line per
 * lookup — `source: parameter` — which survives all three, and anything unparseable is dropped
 * rather than failing the stage. An unroutable question gets no sources, which is a correct
 * outcome, not an error.
 */
async function ask({ query, understanding, base }) {
  const catalogue = Object.entries(SOURCES).map(
    ([id, s]) => `- ${id}: ${s.about} Needs: ${(s.needs ?? []).join(", ") || "nothing"}.`
  );

  const prompt = [
    "Choose which reference sources would help answer the question below. Reply with one line",
    "per source, in the form `source: value`, and nothing else. Choose none if none apply.",
    "",
    "Available sources:",
    ...catalogue,
    "",
    // ⚠️ The closed list is given explicitly. Told only "a commodity", the model supplies
    // whatever the question names — "herbs", "leaves", "produce" — none of which have an HS
    // code here, and each of which spends a lookup to learn that.
    `For \`trade\` and \`chemistry\`, the value must be exactly one of: ${KNOWN_COMMODITIES.join(", ")}.`,
    "For `economy`, the value is a country name or ISO code.",
    "Do not choose `weather` — it is selected automatically when a position is known.",
    "",
    "Question:",
    query ?? "",
    ...(understanding ? ["", "A reading of it:", understanding] : []),
  ].join("\n");

  const r = await ollama.generate({
    model: base.model,
    prompt,
    // ⭐ Zero. This is routing, and the same question should route the same way twice.
    temperature: 0,
    maxTokens: PLAN_TOKEN_CAP,
  });

  if (!r.ok) return [];

  const out = [];
  for (const raw of (r.text ?? "").split("\n")) {
    const m = /^\s*[-*]?\s*(\w+)\s*:\s*(.+?)\s*$/.exec(raw);
    if (!m) continue;

    const source = m[1].toLowerCase();
    const value = m[2].replace(/[`"'.]/g, "").trim().toLowerCase();
    if (!SOURCES[source] || source === "weather") continue;

    if (source === "trade" || source === "chemistry") {
      // ⚠️ Verified against the table rather than trusted. This is the line that stops a
      // hallucinated commodity from reaching a fetch.
      if (!KNOWN_COMMODITIES.includes(value)) continue;
      out.push({ source, params: { commodity: value } });
    } else if (source === "economy") {
      out.push({ source, params: { country: value } });
    }
  }

  // Deduplicated — a model listing `trade: tea` twice should cost one lookup.
  const seen = new Set();
  return out.filter((p) => {
    const k = `${p.source}:${Object.values(p.params).join(",")}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
