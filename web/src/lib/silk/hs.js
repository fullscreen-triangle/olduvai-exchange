/**
 * Resolving a commodity word to an HS code, against the whole classification.
 *
 * # ⭐ What this replaces
 *
 * `lib/commodities.js` declares twelve commodities by hand, and `lib/ai/sources.js` explains
 * why:
 *
 * > *"Letting the model emit a commodity code would let it invent one — HS codes are six
 * > digits and a plausible wrong one returns a confident answer about the wrong good."*
 *
 * The premise is right and the conclusion does not follow. The defence against a *fabricated*
 * code is verification against the authoritative list — and that list is public and keyless:
 * `comtradeapi.un.org/files/v1/app/reference/HS.json`, **8,262 entries, 6,897 of them leaf
 * codes**, measured. The twelve-entry table was not preventing invention. It was standing in
 * for a lookup nobody had written, and it is why a question about anything else was refused.
 *
 * ⚠️ **A code is still never invented.** Every code this module returns came out of the
 * reference file. What changes is that the closed set has 6,897 members instead of twelve.
 *
 * # ⚠️ Why substring matching is not good enough, measured
 *
 * `plan.js` finds commodities with `text.includes(c)`. Run against the real classification,
 * `"tea"` matches **53 leaf codes**, and the first is:
 *
 * > `030611 - Crustaceans; frozen, rock lobsters ... cooked by steaming or by boiling in
 * > water`
 *
 * — because "steaming" contains "tea". That is the wrong-good failure that the declared table
 * existed to prevent, arriving through the front door the moment the table is widened. So
 * matching here is scored and bounded rather than a substring test, and the rules below each
 * exist because of a specific way the naive version goes wrong.
 *
 * # ⭐ The tie rule
 *
 * When the two best candidates score within `TIE_RATIO` of each other, **no code is returned**
 * — the candidates are, for the asker to settle. This is `cell.js`'s rule about overlapping
 * bands applied to text: when the evidence does not separate two answers, declining to rank
 * them is the honest move, and inventing a tie-break is not made better by being invisible.
 *
 * Pure. No clock, no network, no I/O — the caller supplies the already-fetched reference rows.
 */

/**
 * ⚠️ Below this, a word is too short to carry meaning: "oil", "raw", "cut" match everywhere.
 *
 * ⚠️ **Three, not four, and the difference was measured.** At four, `"tea"` scored nothing at
 * all and the whole tea family became unreachable — a floor chosen to suppress noise silently
 * removing the commodity the participant actually asked about. That is the same shape as
 * `SLOW_TIMEOUT_MS`: a defensive constant becoming the defect. Three keeps `tea`, `rye`, `soy`
 * and drops `of`, `in`, `or`.
 */
const MIN_TERM_LEN = 3;

/**
 * ⭐ Two candidates closer than this are reported as a tie rather than ranked.
 *
 * 0.85 rather than something tighter because the scores here are small integers — a top score
 * of 12 against a runner-up of 11 is not a real separation, and treating it as one is exactly
 * the invented tie-break this module refuses to make.
 */
export const TIE_RATIO = 0.85;

/** How many candidates to hand back when the answer is a tie or a near-miss list. */
export const MAX_CANDIDATES = 5;

/**
 * ⚠️ Clauses that describe what a code **excludes**, not what it contains.
 *
 * `151590 - Fixed vegetable fats ... n.e.c. ...; other than linseed, maize (corn), castor,
 * sesame ...` names five commodities it is explicitly *not*. Scoring a hit in that tail the
 * same as a hit in the head is how "maize" resolves to a residual oils code.
 */
const EXCLUSION_MARKERS = /\b(other than|excluding|except|n\.e\.c\.|not elsewhere specified)\b/i;

/** Words too common in HS prose to discriminate between codes. */
const STOPWORDS = new Set([
  "and", "or", "not", "the", "for", "with", "whether", "than", "other", "their", "fractions",
  "including", "such", "used", "prepared", "preserved", "fresh", "chilled", "frozen", "dried",
  "products", "goods", "articles", "parts", "kind", "kinds", "form", "forms", "thereof",
  "refined", "chemically", "modified", "elsewhere", "specified", "included", "nes", "nec",
]);

/**
 * Fold a word to the form both sides of a comparison will agree on.
 *
 * # ⚠️ Every rule here exists because a real commodity resolved to nothing without it
 *
 * Measured against the live classification:
 *
 *   - `avocado` → nothing, while `080440 Fruit, edible; avocados` sits right there. **Plurals.**
 *   - `groundnuts` → nothing, while the classification spells it **`Ground-nuts`**, which splits
 *     into `ground` + `nuts` and matches neither.
 *   - `soybeans` → nothing, because HS says **`Soya beans`** — two words, and a different stem.
 *
 * ⭐ So a trailing `s`/`es` is dropped, and the caller-side alias table (§`ALIASES`) carries the
 * cases no rule can reach. ⚠️ Stemming stops at plurals deliberately: a real stemmer collapses
 * `oats` and `oat` correctly but also `beans` and `bean` **and** `raisin` and `raise`, and the
 * cost of a wrong collapse here is a confident answer about a different good.
 */
function fold(word) {
  if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/**
 * ⭐ Names the classification spells differently from the way a person does.
 *
 * ⚠️ **This is not a re-declaration of the twelve-entry table.** It maps a word to *other
 * words to also try*, and the HS reference still decides which code comes back — so an alias
 * cannot produce a code that is not in the classification. The table it replaces mapped words
 * directly to codes.
 *
 * Each entry below was found by a query returning nothing against the live file.
 */
const ALIASES = new Map([
  ["soybean", ["soya", "bean"]],
  ["soy", ["soya"]],
  ["groundnut", ["ground", "nut"]],
  ["peanut", ["ground", "nut"]],
  ["corn", ["maize"]],
]);

/**
 * Split a description or a query into comparable terms.
 *
 * ⚠️ Lowercased and split on non-letters, so `n.e.c.` becomes nothing, `(corn)` becomes
 * `corn`, and `Ground-nuts` becomes `ground` + `nut`. Hyphen splitting is wanted in both
 * directions: it is what lets a query spelled solid match a description spelled hyphenated.
 */
export function terms(text) {
  const out = [];
  for (const raw of (text ?? "").toLowerCase().split(/[^a-z]+/)) {
    if (raw.length < MIN_TERM_LEN || STOPWORDS.has(raw)) continue;
    const w = fold(raw);
    if (STOPWORDS.has(w)) continue;
    out.push(w);
    for (const alt of ALIASES.get(w) ?? []) out.push(fold(alt));
  }
  return out;
}

/**
 * Strip the leading `NNNNNN - ` that every reference row carries in its `text`.
 *
 * ⭐ The digits must go before scoring. They are not description, and leaving them in lets a
 * query containing a number match an unrelated code by its own id.
 */
export function description(row) {
  return String(row?.text ?? "").replace(/^\s*\d+\s*-\s*/, "");
}

/**
 * Split a description into the part that says what the code IS and the part that says what it
 * is NOT.
 *
 * Returns `{head, tail}`. When there is no exclusion marker, `tail` is empty.
 */
export function split(desc) {
  const m = EXCLUSION_MARKERS.exec(desc ?? "");
  if (!m) return { head: desc ?? "", tail: "" };
  return { head: desc.slice(0, m.index), tail: desc.slice(m.index) };
}

/**
 * Score one reference row against a set of query terms.
 *
 * ⭐ The weights encode the three failures found by measurement:
 *
 *   - a hit in the **head** is worth 3; a hit in the **tail** (an exclusion clause) is worth
 *     *nothing*, because that clause names a good the code explicitly is not;
 *   - a hit in the **first clause** — before the first `;` or `,` — is worth 2 more, because
 *     HS descriptions lead with the good and trail into treatment and packaging. This is what
 *     keeps "tea" off frozen crustaceans cooked "by steaming";
 *   - a **whole-word** match only. `terms()` has already split both sides, so this is implicit,
 *     and it is the single most important rule here: substring matching is what produced the
 *     crustacean result.
 *
 * ⚠️ Returns 0 when nothing matched, and the caller must treat 0 as "no answer" rather than as
 * a low-ranked answer.
 */
export function score(row, queryTerms) {
  const desc = description(row);
  const { head, tail } = split(desc);

  const headTerms = new Set(terms(head));
  const tailTerms = new Set(terms(tail));
  const lead = new Set(terms(head.split(/[;,]/)[0] ?? ""));

  let s = 0;
  let hits = 0;
  for (const q of new Set(queryTerms)) {
    if (headTerms.has(q)) {
      s += 3;
      hits += 1;
      if (lead.has(q)) s += 2;
    } else if (tailTerms.has(q)) {
      // ⚠️ Deliberately zero, not negative. A code may legitimately mention a neighbour in its
      // exclusion clause without being a wrong answer; it simply earns nothing for it.
      s += 0;
    }
  }
  if (!s) return 0;

  // ⭐ **Coverage: how much of the description the query explains.** Measured, `"raw honey"`
  // resolved to `530511 -- Raw` — a flax-fibre subheading whose entire text is the word "raw" —
  // ahead of `040900 Honey; natural`, because both matched one term and the flax row is shorter.
  // Term hits alone cannot separate them: what distinguishes honey is that the query explains
  // *what the code is about*, and "raw" explains nothing about flax.
  //
  // ⚠️ So a code whose leading clause is mostly query terms outranks one that merely contains
  // them. Scaled to at most +4, i.e. below a second head hit (+3..+5), because coverage is
  // corroboration and an extra matched word is evidence.
  const leadSize = lead.size || 1;
  const covered = [...lead].filter((w) => queryTerms.includes(w)).length;
  s += Math.round((4 * covered) / leadSize);

  // ⭐ A code that matches *more distinct query words* is preferred over one matching the same
  // word twice as heavily. `hits` is folded in last so it breaks ties the raw score leaves.
  return s + hits;
}

/**
 * Keep only the six-digit leaf codes.
 *
 * ⚠️ Chapter and heading rows (`01`, `0306`) are aggregates. Comtrade will answer a query for
 * one, and the answer is "all crustaceans" when the question was about lobster — a real number
 * at the wrong altitude, which reads as precision.
 */
export function leaves(rows) {
  return (rows ?? []).filter((r) => r?.isLeaf === "1" && /^\d{6}$/.test(String(r.id ?? "")));
}

/**
 * True when a row's description carries no subject of its own.
 *
 * ⚠️ Leaves like `-- Raw`, `- Other`, `-- Of cotton` are continuations of a parent heading.
 * The dashes are the classification's own indentation, so stripping them and asking whether
 * anything contentful remains is reading its notation rather than guessing at it.
 */
export function isStub(row) {
  const bare = description(row).replace(/[-:\s]+/g, " ").trim();
  const t = terms(bare);
  if (t.length >= 2) return false;

  // ⚠️ **One contentful word is only a stub when it is a presentation, not a good.** The first
  // cut of this rule read `090500 Vanilla.` as a stub and demoted it under `090520 Spices;
  // vanilla, crushed or ground` — sending a query about vanilla to the ground-spice subheading
  // rather than to the heading for vanilla itself. A one-word row naming a *good* is the most
  // specific answer the classification has; a one-word row naming a *treatment* is inherited.
  return t.length === 1 && PRESENTATIONS.has(t[0]);
}

/**
 * ⭐ Words that describe a form or treatment rather than a good.
 *
 * A leaf whose whole description is one of these says nothing about what the commodity is — its
 * subject lives in the parent heading.
 */
const PRESENTATIONS = new Set([
  "raw", "other", "unbleached", "bleached", "whole", "broken", "crushed", "ground", "powdered",
  "shelled", "unshelled", "seed", "solid", "liquid", "bulk", "loose", "mixture", "mixtures",
  "roasted", "unroasted", "cooked", "uncooked", "salted", "unsalted", "sweetened", "unsweetened",

  // ⭐ The second row is the **plant parts**, and they were added for the query side rather
  // than the description side. `fold()` has already stripped the plural, so "leaves" arrives
  // here as `leav` and "pods" as `pod`. A person writes *"dried moringa leaves"*; the
  // classification writes *"Thyme; bay leaves"* — the same word, naming a part in one and a
  // good in the other, which is precisely why it cannot be allowed to carry a match alone.
  "leav", "leaf", "stem", "stalk", "root", "bark", "flower", "bud", "pod", "husk", "hull",
  "shell", "peel", "rind", "skin", "kernel", "bran", "meal", "flake", "chip", "powder",
]);

/**
 * ⭐ True when a row earned its whole score from **presentation words**, and nothing else.
 *
 * # ⚠️⚠️ The measurement that produced this rule
 *
 * `isStub` refuses to *rank* a row whose description is only a presentation. This is the same
 * rule applied to the other side of the comparison: refusing to *report* a match whose scoring
 * terms are only presentations. It was written after a live question came back wrong.
 *
 * Asked *"who buys dried moringa leaves"*, the resolver returned a tie across three codes:
 *
 * ```
 * 091040 s=4 on=["leav"]   - Thyme; bay leaves
 * 732010 s=4 on=["leav"]   Iron or steel; leaf-springs and leaves therefor
 * 732020 s=4 on=["leav"]   Iron or steel; helical springs and leaves for springs
 * ```
 *
 * ⭐ **Every candidate matched on `leav` and on nothing else** — measured, not inferred. The
 * query's only other term, `moringa`, appears in **zero** of the 6,897 leaves, so the question
 * was being classified using the grammatical residue of itself. The tie rule then fired
 * correctly (three distinct headings) and the caller rendered it as a paragraph about iron
 * leaf-springs, which is the wrong-good failure this whole module exists to prevent, reached
 * through the one door it had left open.
 *
 * ⚠️ The narrower fixes were tried first and are recorded because they failed:
 *
 *   - **Stripping question words before the lookup** rescues `avocado` (tie → `080440`) and
 *     `chamomile tea leaves` (tie → `090220`), and it is worth doing — but it does not touch
 *     this case, because "dried moringa leaves" contains no question words.
 *   - **Heading spread** (how many four-digit headings a term touches) does not separate them
 *     either: `leav` touches 2 headings and `maize` touches 9, so the noise word looks *more*
 *     specific than the good by that measure.
 *
 * ⭐ What actually separates them is not how common the word is but what kind of word it is,
 * and the module already had that distinction written down. This adds no new threshold and no
 * new vocabulary — it reuses `PRESENTATIONS`, which is the classification's own notion of a
 * word that names a form rather than a good.
 *
 * ⚠️ Deliberately narrow: a row matching a presentation **and** a real good keeps its score in
 * full. `"raw cotton"` is untouched, because `cotton` is a real hit; only rows riding on the
 * form word alone are dropped.
 */
function presentationOnly(row, queryTerms) {
  const desc = new Set(terms(split(description(row)).head));
  const hit = queryTerms.filter((t) => desc.has(t));
  return hit.length > 0 && hit.every((t) => PRESENTATIONS.has(t));
}

/**
 * Resolve a query to one HS code, a tie, or nothing.
 *
 * Returns one of:
 *   `{ ok: true,  code, label, score, runnerUp }`
 *   `{ ok: false, reason: "tie",  candidates: [{code,label,score}, ...] }`
 *   `{ ok: false, reason: "none" }`
 *
 * ⭐ `runnerUp` travels with a successful answer on purpose. It is the evidence that the choice
 * was separated rather than merely first, and the caller renders it — the same argument the
 * terrain page makes for showing both DEMs rather than the fused band alone.
 */
export function resolve(query, rows) {
  const q = terms(query);
  if (!q.length) return { ok: false, reason: "none" };

  const scored = [];
  for (const row of leaves(rows)) {
    // ⚠️ **Stub descriptions are skipped, and this is the last measured defect.** Many leaves
    // read only `-- Raw` or `- Other`, inheriting their subject from a parent heading the leaf
    // text never repeats. `"raw honey"` resolved to `530511 -- Raw` — a **flax fibre** row —
    // ahead of `040900 Honey; natural`, because a description whose entire text is one query
    // word scores perfect coverage. Such a row cannot be scored on its own text at all: it is
    // not a weak match, it is an unreadable one, and ranking it is worse than ignoring it.
    //
    // ⭐ The cost is real and bounded: a query naming only a presentation ("shelled", "in
    // shell") no longer reaches these leaves. That is the correct trade — those queries were
    // never answerable from leaf text alone, and the parent heading is what they actually mean.
    if (isStub(row)) continue;

    // ⚠️ A row that matched only on a form word is not a weak match, it is a wrong one, and
    // ranking it is worse than ignoring it — the identical argument `isStub` makes above.
    if (presentationOnly(row, q)) continue;

    const s = score(row, q);
    if (s > 0) scored.push({ code: String(row.id), label: description(row), score: s });
  }

  if (!scored.length) return { ok: false, reason: "none" };

  // ⚠️ Sorted by score, then by *shorter description*. Among equal scores the more specific
  // code has the terser text — `090240 Black tea, fermented, in bulk` beats a residual code
  // that happens to list tea among six other goods.
  scored.sort((a, b) => b.score - a.score || a.label.length - b.label.length);

  const [best, second] = scored;

  // ⭐ The tie rule, and the distinction it has to draw.
  //
  // ⚠️ **Not every tie is a real ambiguity, and this was measured.** `"groundnuts"` ties across
  // `120230`, `120241`, `120242` — seed, in-shell, shelled. Those are three presentations of one
  // commodity sharing heading `1202`, and reporting them as an unresolved question would be a
  // decline the evidence does not call for. `"raw honey"`, by contrast, ties across `530511`
  // (flax fibre) and `040900` (honey), which share nothing: that one **is** ambiguous.
  //
  // ⭐ So the test is not "are the scores close" but "do the close candidates agree about what
  // the good is" — read off the four-digit heading, which is the classification's own answer to
  // that question rather than one invented here. Same commodity: answer, at the heading's most
  // general leaf. Different commodities: decline, and hand back both.
  const close = scored.filter((c) => c.score >= best.score * TIE_RATIO);
  const headings = new Set(close.map((c) => c.code.slice(0, 4)));

  if (close.length > 1 && headings.size > 1) {
    return {
      ok: false,
      reason: "tie",
      candidates: close.slice(0, MAX_CANDIDATES).map((c) => ({ ...c })),
    };
  }

  return {
    ok: true,
    code: best.code,
    label: best.label,
    score: best.score,
    runnerUp: second ? { code: second.code, label: second.label, score: second.score } : null,
  };
}
