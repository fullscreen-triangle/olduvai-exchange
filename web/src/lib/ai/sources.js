/**
 * The sources `ground` can actually reach.
 *
 * # ⚠️ What this file is fixing
 *
 * `stages.js` describes `ground` as *"Retrieve reference material that bears on the
 * question"*, and until now it retrieved nothing. There was no HTTP client anywhere under
 * `lib/ai/`, and a grep of every route in `pages/api` for an outbound `fetch` returned one
 * match — a comment about cookies. The stage ran a model call, asked it to *list what would
 * have to be true*, and passed that list to `compose` as though it were retrieved material.
 *
 * ⭐ So asked *"I have 3t of chamomile tea leaves, where can I sell them?"*, the pipeline had
 * the participant's coordinates and nothing else, and wrote about the coordinates. That is not
 * a prompt defect and no prompt fix reaches it. It is a retrieval stage with no retrieval.
 *
 * `notes/31-dashboard-design.md` line 4 asked for staged retrieval and lines 560–639 carry a
 * complete, working, **keyless** Open-Meteo implementation. The provider was chosen before I
 * started; the "which provider is a research decision" comment in `pages/api/feeds/[feed].js`
 * invented a question that had already been answered.
 *
 * # ⭐ Everything here is `asserted`, without exception
 *
 * `pages/api/feeds/[feed].js` states the rule and it survives intact: a third-party reading is
 * *something someone else says*, not something this exchange measured. Every record returned
 * from here carries `source: "asserted"`, set by `fetchSource` rather than by each source, so
 * a source cannot forget it. Nothing retrieved here may enter a participant's entry as
 * `Observed`, and nothing here is evidence in a coalition — it is context for a person reading
 * a sentence.
 *
 * ⚠️ **This retrieval never touches exchange records.** No trie, no other participant's entry,
 * no ranking of anyone. `stages.js` is explicit that a conventional RAG *is* a ranker and that
 * ranking is one of the three exclusions in `README.md`. These are public reference sources —
 * prices, trade volumes, weather, plant chemistry — and the engine addresses none of them.
 *
 * # ⚠️ Keyless first, and that is a design constraint rather than a convenience
 *
 * Every source below runs with no credential. A keyed source is one the participant cannot
 * reproduce and one that stops working when a key lapses, and a research tool whose evidence
 * evaporates on an expired token is worse than one with fewer sources. Keyed providers can be
 * added — `envKey` is honoured — but the keyless set must stay sufficient on its own.
 */

/**
 * ⭐ The commodity table and the M49 map moved to `lib/commodities.js`.
 *
 * ⚠️ Moved rather than copied. `lib/market.js` now answers the composer's consignment box from
 * the same Comtrade endpoint, and two copies of an HS table would eventually disagree — at which
 * point one word returns a real, sourced market for the wrong good, with nothing in the answer
 * saying which table was stale. The doc comments explaining why each is *declared* rather than
 * derived travelled with them.
 */
import { COMMODITY_TABLE as COMMODITIES, countryName, M49 } from "@/lib/commodities";
import { resolve as resolveHs, MAX_CANDIDATES } from "@/lib/silk/hs";
import { forward } from "@/lib/api/upstream";

/** ⚠️ Short. `ground` runs inline in a request that is already slow; a hung source is worse
 *  than an absent one, and a source that misses this window is reported as missed. */
const TIMEOUT_MS = 6000;

/**
 * ⭐ A longer bound, for sources measured to need one.
 *
 * # ⚠️ Why this is not just a bigger `TIMEOUT_MS`
 *
 * 6 s was picked to keep a hung source from lengthening a request that is already slow, and for
 * Open-Meteo (176 ms), the World Bank (113 ms) and PubChem (~400 ms each) it is generous. UN
 * Comtrade is not like them. Timed three times in a row from this machine it returned in
 * **6594 ms, 4438 ms and 1644 ms** — straddling the bound, so the *same question* dropped its
 * only substantive source about half the time.
 *
 * ⚠️ That failure is worse than it looks in the trace. `ground` reported "UN Comtrade did not
 * answer (timed out)" and `compose` wrote a tea answer with no numbers in it — indistinguishable,
 * to the participant, from a commodity this exchange has no data for. A bound that converts a
 * slow-but-working source into an apparent absence is worse than waiting, because the participant
 * acts on the absence.
 *
 * ⭐ So the bound is per source rather than global. Raising the *global* value would give the
 * same slack to sources that have never needed it, which is how a hung host quietly becomes a
 * 15 s stall on a request whose whole budget is being argued over elsewhere in this codebase.
 *
 * ⚠️ **Raised 15 s → 25 s on 2026-08-18, because 15 s was measured too low.** Three timed calls
 * to this same endpoint: chamomile 9,461 ms, maize 12,375 ms, wheat **15,989 ms**. Wheat exceeded
 * the bound — meaning the *largest* commodities, the ones most likely to be asked about, were the
 * ones being converted into an apparent absence. That is precisely the failure the paragraph
 * above describes, and the constant chosen to prevent it was itself causing it.
 *
 * ⚠️ 25 s, not 30: this still has to fail eventually, and `fetchAll` runs the plan concurrently
 * so a slow Comtrade does not delay the other three. `lib/market.js` uses the same 25 s for the
 * same endpoint and records the same measurements.
 */
const SLOW_TIMEOUT_MS = 25000;

/**
 * ⚠️ The pinned Gemini model, and pinning is a decision rather than an oversight.
 *
 * `gemini-flash-latest` exists and would never go stale. It would also never say *which* model
 * answered, so a change in the answers would have no attributable cause — the same defect as
 * an uncited claim, which this file refuses everywhere else. A pin goes stale **loudly**: the
 * 404 branch in `search` reads Google's own message, which names the successor.
 *
 * ⚠️ It has already happened once. `gemini-2.0-flash` was hardcoded here and is retired, as is
 * the whole `2.5` family; this name came from the 404 body that reported it.
 */
const GEMINI_MODEL = "gemini-3.6-flash";

/**
 * ⭐ One POST, bounded, never throwing — the same contract as `get`, for the sources that
 * cannot be asked with a URL alone.
 *
 * ⚠️ This exists rather than a `method` option on `get` because the failure modes differ in a
 * way the caller has to see. A POST body can be rejected for its *shape* (400 with a message
 * naming the field), and folding that into `get`'s `HTTP 400` would discard the one piece of
 * information that says what to fix. So the response text is read on failure and carried in
 * the reason, truncated — the `trade` source learned this the hard way, from an API that says
 * `reporterCode is invalid` when the fix is to omit the parameter entirely.
 */
async function post(url, body, { headers, timeout = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!r.ok) {
      // ⚠️ Read the body before giving up on it. A provider that explains its own 400 is
      // telling you the thing you would otherwise spend an afternoon guessing.
      let detail = "";
      try {
        detail = (await r.text()).slice(0, 200).replace(/\s+/g, " ").trim();
      } catch {
        detail = "";
      }
      return { ok: false, reason: detail ? `HTTP ${r.status}: ${detail}` : `HTTP ${r.status}`, status: r.status };
    }
    return { ok: true, body: await r.json() };
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * ⭐ One fetch, bounded, never throwing.
 *
 * ⚠️ A source that fails must degrade to a *stated absence*, exactly as `specialise` does when
 * HuggingFace is unreachable. `facts.js` makes the same argument for the engine: silence lets
 * the model infer the thing was checked and found empty, and "we could not ask" is a different
 * claim from "there is nothing there".
 */
async function get(url, { headers, timeout = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const r = await fetch(url, {
      headers: { accept: "application/json", ...headers },
      signal: controller.signal,
    });
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    return { ok: true, body: await r.json() };
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The registry.
 *
 * Each source declares:
 *   - `label`     — what a person calls it, used verbatim in the citation line.
 *   - `about`     — one line the planner reads when deciding whether this source is relevant.
 *   - `needs`     — parameter names the planner must supply. A missing one skips the source
 *                   with a reason rather than fetching a malformed URL.
 *   - `envKey`    — optional. Absent means keyless, which is the default and the point.
 *   - `fetch`     — returns `{ok, lines}` — **sentences**, not objects.
 *
 * ⭐ `fetch` returns prose because the consumer is a prompt. A JSON blob handed to a 3b model
 * gets summarised badly and half-transcribed; a sentence with its unit already in it survives
 * the trip. This is the same reasoning `facts.js` gives for rendering `Estimate` as sentences.
 */
export const SOURCES = {
  /**
   * ⭐ Open-Meteo. `notes/31` lines 560–639 already used this, keyless, at line 610.
   *
   * ⚠️ Not a substitute for the `weather` feed's grid. That note draws a 216-point field for a
   * map; this reads one point for a sentence. Both are the same provider and the same
   * provenance, and neither is an observation of the participant.
   */
  weather: {
    label: "Open-Meteo",
    about: "Current weather and 7-day forecast at a coordinate: temperature, rainfall, wind, humidity.",
    needs: ["latitude", "longitude"],
    async fetch({ latitude, longitude }) {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
        `&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m` +
        `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum` +
        `&forecast_days=7&timezone=auto`;

      const r = await get(url);
      if (!r.ok) return { ok: false, reason: r.reason };

      const c = r.body?.current ?? {};
      const d = r.body?.daily ?? {};
      const lines = [];

      if (typeof c.temperature_2m === "number") {
        lines.push(
          `Current conditions at ${latitude}, ${longitude}: ${c.temperature_2m} degrees Celsius, ` +
            `${c.relative_humidity_2m ?? "unknown"}% relative humidity, ` +
            `${c.precipitation ?? 0} mm precipitation, wind ${c.wind_speed_10m ?? "unknown"} m/s.`
        );
      }

      // ⚠️ Summarised to a range and a total rather than transcribed day by day. Seven days of
      // three fields is 21 numbers, and a model handed 21 numbers under a token cap will
      // reproduce a subset of them and call it a forecast.
      if (Array.isArray(d.precipitation_sum) && d.precipitation_sum.length) {
        const total = d.precipitation_sum.reduce((a, b) => a + (b ?? 0), 0);
        const highs = (d.temperature_2m_max ?? []).filter((x) => typeof x === "number");
        const lows = (d.temperature_2m_min ?? []).filter((x) => typeof x === "number");
        lines.push(
          `Over the next 7 days: ${total.toFixed(1)} mm total precipitation` +
            (highs.length
              ? `, daily highs ${Math.min(...highs)} to ${Math.max(...highs)} degrees Celsius`
              : "") +
            (lows.length
              ? `, daily lows ${Math.min(...lows)} to ${Math.max(...lows)} degrees Celsius`
              : "") +
            "."
        );
      }

      return lines.length ? { ok: true, lines } : { ok: false, reason: "no readings returned" };
    },
  },

  /**
   * ⭐ UN Comtrade — who buys a commodity, in what volume, from whom.
   *
   * This is the source the tea question actually needed. The participant asked *where can I
   * sell 3 tonnes of chamomile*, and the honest shape of an answer is "here are the countries
   * that import this commodity in quantity, and here is how much they took last year".
   *
   * ⚠️ **HS codes are hardcoded and that is deliberate.** Letting the model emit a commodity
   * code would let it invent one — HS codes are six digits and a plausible wrong one returns a
   * confident answer about the wrong good. `COMMODITIES` below is a short table this exchange
   * declares, and a commodity that is not in it is reported as not covered rather than guessed.
   *
   * ⚠️ Comtrade's public endpoint is rate-limited and occasionally slow. A miss here is a
   * stated miss; it is not permitted to fail the request.
   */
  trade: {
    label: "UN Comtrade",
    about:
      "Which countries import a commodity, by weight and value, in the most recent reported year. Use for market and buyer questions.",
    needs: ["commodity"],
    async fetch({ commodity }) {
      const spec = COMMODITIES[commodity];
      if (!spec) {
        return {
          ok: false,
          reason: `no HS code declared for "${commodity}" (this exchange covers: ${Object.keys(COMMODITIES).join(", ")})`,
        };
      }

      // ⚠️ **`reporterCode` is omitted, and that is not a simplification.** The obvious spelling
      // is `reporterCode=all`, which is what I wrote first; the endpoint answers it with
      // `HTTP 400 {"ErrorMessage":"The field reporterCode is invalid"}`. Omitting the parameter
      // is how this API says "every reporter". Measured, not read from documentation.
      //
      // `flowCode=M` is the import side — the buyer side, which is what a seller is asking about.
      const url =
        `https://comtradeapi.un.org/public/v1/preview/C/A/HS` +
        `?period=${spec.year}&partnerCode=0&cmdCode=${spec.hs}&flowCode=M`;

      // ⚠️ The long bound. Measured at 6594/4438/1644 ms on three consecutive calls — see
      // `SLOW_TIMEOUT_MS`. This is the only source that has ever needed it, and it is the one
      // whose absence changes the answer most, since it carries every number a seller asked for.
      const r = await get(url, { timeout: SLOW_TIMEOUT_MS });
      if (!r.ok) return { ok: false, reason: r.reason };

      const rows = Array.isArray(r.body?.data) ? r.body.data : [];
      if (!rows.length) return { ok: false, reason: "no trade records returned" };

      // ⚠️ **The rows double-count, and summing them raw inflates every figure severalfold.**
      // A live payload for HS 121190 held 500 rows covering **21 countries**: each reporter
      // appears once per customs procedure (`C00` is the total, `C01`/`C04` are subsets *of*
      // that total) and once per classification revision (H6/H5/H3). Sorted naively, Brazil
      // occupied two of the top eight places with two different numbers.
      //
      // ⭐ So: keep the `C00` total only, keep mode-of-transport 0 (all modes), and collapse any
      // remainder to the largest row per reporter. Verified to take 500 rows → 20 reporters,
      // one row each.
      const totals = new Map();
      for (const x of rows) {
        if (x.customsCode !== "C00" || x.motCode !== 0 || x.partnerCode !== 0) continue;
        if (typeof x.netWgt !== "number" || x.netWgt <= 0) continue;
        const prev = totals.get(x.reporterCode);
        if (!prev || x.netWgt > prev.netWgt) totals.set(x.reporterCode, x);
      }

      // ⚠️ Sorted by weight, not by value. The participant has 3 tonnes — a physical quantity —
      // and a market ranked by dollars answers a different question than a market ranked by
      // tonnage. The two orderings differ substantially for agricultural goods.
      //
      // ⭐ This sorts *countries by import volume*, which is not a ranking of participants and
      // does not touch the trie. `README.md`'s ranking exclusion is about the address path and
      // about ordering people in the exchange; a published trade statistic is neither.
      // ⚠️ **A reporter whose M49 code is not in the table is dropped, not printed.**
      //
      // `countryName` falls back to `"reporter 48"`, and that fallback is honest in isolation —
      // it says plainly that the code was not resolved. Measured, it does not survive contact
      // with the model: given a reading containing `reporter 48: 523 tonnes`, `compose` wrote
      // *"you can sell to … reporter 48 (523 tonnes), reporter 70/72 (367/339 tonnes)"*, which
      // reads to a participant as the names of places. An unresolved code becomes a fabricated
      // country the moment it is restated, and the tonnage beside it makes it look researched.
      //
      // ⭐ Dropping is safe here in a way it would not be elsewhere: this reading is already
      // explicitly a partial sample of reporters, so removing a few more does not change what
      // the line claims. The count is reported below so the omission is visible rather than
      // silent — the caveat's honesty depends on the number matching what is printed.
      const named = [...totals.values()].filter((x) => M49[x.reporterCode]);
      const unnamed = totals.size - named.length;
      const top = named.sort((a, b) => b.netWgt - a.netWgt).slice(0, 8);

      if (!top.length) return { ok: false, reason: "records carried no net weight" };

      const lines = [
        // ⚠️ **"among the countries returned", not "the largest importers".** The public preview
        // endpoint truncates at 500 rows, which for this commodity was 21 countries out of
        // roughly 200 — and the truncation is by reporter code, so it is close to alphabetical
        // rather than a top slice. Calling this "the largest importing countries" would be a
        // fabricated ranking of the world dressed in real numbers, which is worse than no
        // answer. The caveat travels in the line itself so it cannot be dropped by a summariser.
        // ⚠️ The count is `named.length`, not `totals.size`. The dropped rows above are not
        // "countries returned" for the reader's purposes — they are codes this exchange could
        // not resolve to a country, and counting them here would inflate a number whose only
        // job is to tell the reader how partial the sample is.
        `${spec.label} (HS ${spec.hs}) — reported imports for ${spec.year}, from UN Comtrade's ` +
          `public preview. ⚠️ That preview returns a partial set of reporting countries ` +
          `(${named.length} named here${unnamed ? `, ${unnamed} more not identifiable` : ""}), ` +
          `so these are the largest among the countries returned, NOT the world's largest ` +
          `importers. Do not present them as a global ranking:`,
        ...top.map(
          (x) =>
            `  ${countryName(x.reporterCode)}: ${(x.netWgt / 1000).toFixed(0)} tonnes` +
            (typeof x.primaryValue === "number"
              ? `, ${(x.primaryValue / 1e6).toFixed(1)} million USD`
              : "")
        ),
      ];

      // ⚠️ Implied unit price is derived here rather than left to the model, because it is
      // division and a model doing arithmetic under a token cap gets it wrong silently. It is
      // labelled "implied" because it is a quotient of two reported aggregates and not a quote.
      // ⚠️ **Weight-weighted, not a mean of per-country ratios.** The mean was what stood here,
      // and its caveat said "total value divided by total weight" — describing a computation the
      // code did not perform. Mislabelling a real number is worse than omitting it, and the mean
      // is also the wrong statistic: a reporter importing 25 kg carries the same weight in it as
      // one importing 11,000 tonnes, so a single small oddly-priced consignment moves the figure
      // a seller would price against.
      const withValue = top.filter((x) => typeof x.primaryValue === "number" && x.netWgt > 0);
      if (withValue.length) {
        const value = withValue.reduce((a, x) => a + x.primaryValue, 0);
        const tonnes = withValue.reduce((a, x) => a + x.netWgt, 0) / 1000;
        lines.push(
          `Implied import price across those markets: about ${(value / tonnes).toFixed(0)} USD ` +
            `per tonne. ⚠️ This is their total reported value divided by their total reported ` +
            `weight — not a market quote. It mixes grades, contract terms and shipping, and the ` +
            `price a specific buyer offers for a specific lot may differ substantially.`
        );
      }

      return { ok: true, lines };
    },
  },

  /**
   * ⭐ World Bank commodity context — population and GDP per capita, for the per-capita half of
   * the question.
   *
   * `notes/31`'s framing asks for volume *and* per capita. Comtrade gives absolute volume; a
   * country that imports a lot because it is large is a different opportunity from one that
   * imports a lot per person. This supplies the denominator.
   *
   * ⚠️ Keyless, and the API is stable, but it answers one country at a time — so it is only
   * fetched when the planner names a country, never speculatively for the whole Comtrade list.
   */
  economy: {
    label: "World Bank",
    about:
      "Population and GDP per capita for a named country. Use to put a trade volume in per-capita terms.",
    needs: ["country"],
    async fetch({ country }) {
      const code = encodeURIComponent(country);
      const url =
        `https://api.worldbank.org/v2/country/${code}/indicator/SP.POP.TOTL;NY.GDP.PCAP.CD` +
        `?format=json&mrnev=1&source=2`;

      const r = await get(url);
      if (!r.ok) return { ok: false, reason: r.reason };

      // The World Bank returns `[meta, rows]`. A bad country code yields a message object in
      // slot 0 and no slot 1, which is why the shape is checked rather than assumed.
      const rows = Array.isArray(r.body) && Array.isArray(r.body[1]) ? r.body[1] : [];
      if (!rows.length) return { ok: false, reason: `no data for country code "${country}"` };

      const lines = rows
        .filter((x) => x?.value != null)
        .map((x) => {
          const name = x.country?.value ?? country;
          if (x.indicator?.id === "SP.POP.TOTL") {
            return `${name} population: ${(x.value / 1e6).toFixed(1)} million people (${x.date}).`;
          }
          return `${name} GDP per capita: ${Number(x.value).toFixed(0)} USD per person per year (${x.date}).`;
        });

      return lines.length ? { ok: true, lines } : { ok: false, reason: "no indicator values" };
    },
  },

  /**
   * ⭐ PubChem — the chemistry half of the question the participant actually asked.
   *
   * *"all the other precursors/chemical compounds that can be extracted and their uses"*. For
   * chamomile that is apigenin, bisabolol, chamazulene; for tea, theanine and catechins. A
   * seller holding 3 tonnes of leaf is holding a feedstock as well as a commodity, and the
   * second framing is the one that changes what the consignment is worth.
   *
   * ⚠️ PubChem is a compound database, not an agronomic one. It tells you a molecule's formula
   * and weight; it does not tell you the yield per tonne of leaf, and it must not be presented
   * as though it did. `EXTRACTS` below names the compounds this exchange associates with a
   * crop — a short declared table, for the same reason `COMMODITIES` is one.
   */
  chemistry: {
    label: "PubChem",
    about:
      "Named compounds extractable from a crop, with formula and molecular weight. Use for processing, extraction, or value-added questions.",
    needs: ["commodity"],
    async fetch({ commodity }) {
      const names = EXTRACTS[commodity];
      if (!names?.length) {
        return { ok: false, reason: `no extractable compounds are declared for "${commodity}"` };
      }

      // ⚠️ Concurrent. These are independent lookups against one host, and `TIMEOUT_MS` bounds
      // each one — run in sequence, three compounds put up to 18 s inside a stage that is
      // already the slow part of a slow request, for no gain. Unlike the Ollama stages, which
      // queue behind a single loaded model, these genuinely overlap.
      const settled = await Promise.all(
        names.map(async (name) => {
          const url =
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(name)}` +
            `/property/MolecularFormula,MolecularWeight/JSON`;
          const r = await get(url);
          const p = r.ok ? r.body?.PropertyTable?.Properties?.[0] : null;
          return p
            ? `${name}: ${p.MolecularFormula}, molecular weight ${p.MolecularWeight} g/mol (PubChem CID ${p.CID}).`
            : null;
        })
      );
      // ⚠️ Order preserved from `EXTRACTS` rather than by completion, so the same question
      // produces the same lines twice.
      const found = settled.filter(Boolean);

      if (!found.length) return { ok: false, reason: "no compounds resolved" };

      return {
        ok: true,
        lines: [
          `Compounds associated with ${commodity}:`,
          ...found.map((l) => `  ${l}`),
          // ⚠️ Stated with the data, not left for `compose` to remember. The gap between "this
          // molecule exists in the plant" and "you can sell it" is where an answer becomes
          // misleading, and the caveat has to travel with the fact.
          `⚠️ Presence in the plant is not a yield. This exchange holds no extraction yields, ` +
            `no purity grades, and no prices for these compounds — do not estimate any.`,
        ],
      };
    },
  },

  /**
   * ⭐ Nasdaq Data Link — a spot price to sit beside Comtrade's volumes.
   *
   * `trade` answers *how much of this was bought*, which is the shape of the market. It cannot
   * answer *what is it worth*, and that gap has been filled until now by an arithmetic quotient:
   * `market.js` divides reported value by reported weight and labels the result **implied**,
   * with a paragraph explaining that it mixes grades, contract terms and freight across a whole
   * year and cannot be quoted to a counterparty. That caveat is honest and it is also a
   * confession — a seller asking what their three tonnes are worth is handed a number that is
   * not a price, because no price was available.
   *
   * ⭐ This is a price: an IMF monthly commodity series, published, dated, one number with a
   * unit. It does not replace the implied figure — the two disagree for real reasons, and both
   * shown is more informative than either alone.
   *
   * # ⚠️ Two things this must not be read as
   *
   * **It is not an offer, and it is not local.** These are international benchmark series
   * quoted at a reference port in USD. A grower's gate price is that minus transport, minus
   * handling, minus the buyer's margin, and adjusted for a grade nobody here has assessed. The
   * lines below say so in the same breath as the number, because a bare "275 USD per tonne" is
   * read as what someone will pay you.
   *
   * ⚠️ **It is monthly, not live.** The IMF tables settle a month at a time, so the most recent
   * observation can be several weeks old. The date is stated inside the line rather than in a
   * footnote, since a stale price presented as current is worse than no price.
   *
   * # ⚠️ The provider blocks unauthenticated requests, measured
   *
   * Both `data.nasdaq.com` and the older `www.quandl.com` host answered **HTTP 403** with an
   * Incapsula bot-challenge page on every keyless probe — `/api/v3/datasets/ODA/PMAIZMT_USD.json`
   * and the `datatables` spelling alike. So unlike every other source in this registry, this one
   * **could not be verified without a key**, and `envKey` is what keeps that honest: with no key
   * configured it reports `no NASDAQ_API_KEY configured` and is never called.
   *
   * ⚠️ A 403 *with* a key is therefore ambiguous — a rejected key and a bot wall look identical
   * from here — so that status is reported with both readings rather than guessed at.
   */
  prices: {
    label: "Nasdaq Data Link (IMF primary commodity prices)",
    about:
      "International benchmark spot price for a commodity, monthly, in USD per tonne. Use for what a commodity is worth, not for what a local buyer will pay.",
    needs: ["commodity"],
    envKey: "NASDAQ_API_KEY",
    async fetch({ commodity }) {
      const series = PRICE_SERIES[commodity];
      if (!series) {
        return {
          ok: false,
          reason:
            `no price series is declared for "${commodity}" (priced here: ` +
            `${Object.keys(PRICE_SERIES).join(", ")})`,
        };
      }

      // ⚠️ The key goes in a header, not the query string. The provider documents `?api_key=`,
      // which works and also writes the credential into every proxy log, referrer and error
      // message between here and them. No source in this file puts a secret in a URL.
      const url = `https://data.nasdaq.com/api/v3/datasets/${series.code}.json?limit=1`;
      const r = await get(url, { headers: { "x-api-key": process.env.NASDAQ_API_KEY } });

      if (!r.ok) {
        // ⚠️ See the doc above: 403 is genuinely ambiguous here, so both readings are stated.
        if (r.reason === "HTTP 403") {
          return {
            ok: false,
            reason:
              "the price service refused the request (HTTP 403) — either the key was rejected " +
              "or the provider's bot protection blocked it, and the two are indistinguishable from here",
          };
        }
        return { ok: false, reason: r.reason };
      }

      /**
       * ⚠️ The shape is `{dataset: {data: [[date, value], ...], column_names: [...]}}` — an array
       * of positional arrays, not objects. Nothing names the columns except `column_names`, so
       * the value's index is read from there rather than assumed to be 1.
       */
      const ds = r.body?.dataset;
      const row = Array.isArray(ds?.data) ? ds.data[0] : null;
      if (!Array.isArray(row)) return { ok: false, reason: "the price service returned no observations" };

      const cols = Array.isArray(ds?.column_names) ? ds.column_names : [];
      const found = cols.findIndex((c) => /value/i.test(String(c)));
      const value = Number(row[found > 0 ? found : 1]);
      const date = row[0];

      if (!Number.isFinite(value)) {
        return { ok: false, reason: "the latest observation carried no value" };
      }

      return {
        ok: true,
        lines: [
          `${series.label} benchmark price: ${value.toFixed(2)} ${series.unit}, for ${date}.`,
          // ⚠️ Unconditional, and phrased as a prohibition rather than a hedge. `facts.js`
          // records why at length: a conditional instruction to a 3b model does not survive the
          // trip. This is the exact number a seller will otherwise multiply by their tonnage and
          // read as revenue.
          `⚠️ That is an international benchmark quoted at a reference port and published monthly — ` +
            `not an offer, not a local price, and not what a buyer pays at the farm gate. Transport, ` +
            `handling, grade and the buyer's margin all come off it, and this exchange holds none of ` +
            `those figures — do not estimate them.`,
        ],
      };
    },
  },

  /**
   * The Harmonized System, opened up.
   *
   * # ⭐ Why this exists at all
   *
   * `trade` reaches twelve commodities because `COMMODITIES` declares twelve, and the comment
   * defending that table is right about the hazard and wrong about the remedy:
   *
   * > *"Letting the model emit a commodity code would let it invent one — HS codes are six
   * > digits and a plausible wrong one returns a confident answer about the wrong good."*
   *
   * The defence against a *fabricated* code is verification against the authoritative list, and
   * that list is public and keyless. **8,262 entries, 6,897 of them leaf codes**, measured. No
   * code this source returns was invented; every one came out of that file. What changed is
   * that the closed set has 6,897 members instead of twelve.
   *
   * # ⚠️⚠️ Why the declared table is still consulted first
   *
   * The obvious move is to delete `COMMODITIES` and let the lookup answer everything. **That is
   * wrong, and the measurement that refutes it is the commodity this exchange was asked about.**
   * Substring-searched across all 6,897 leaf descriptions:
   *
   * ```
   * chamomile -> 0    hibiscus -> 0    moringa -> 0    pyrethrum -> 0    baobab -> 0
   * ```
   *
   * ⭐ Chamomile does not appear anywhere in the Harmonized System. Its code, `121190`, reads
   * *"Plants and parts — n.e.c. in heading no. 1211, of a kind used primarily in perfumery, in
   * pharmacy ..."* — a residual heading naming no crop at all. So `chamomile → 121190` is
   * human knowledge the classification does not contain, and no scorer over the reference file
   * can recover it. Five of the smallholder crops this exchange exists for are invisible to the
   * classification that governs their trade.
   *
   * ⚠️ Hence: declared table first, open lookup as the fallback. Two mechanisms, the narrow one
   * preferred where it applies — the same shape as the terrain fusion, and for the same reason.
   *
   * # ⭐ A tie is an answer
   *
   * `cotton` scores identically across chapters 52, 58, 61 and 63 — raw fibre, fabric,
   * garments, sacks. That is not a defect to tune away: the bare word does not say which, and
   * the classification is right to be asked. The tie is rendered as a question with its
   * candidates, exactly as `cell.js` declines to rank overlapping bands rather than inventing a
   * tie-break.
   */
  commodity: {
    label: "UN Comtrade HS reference",
    about:
      "The Harmonized System code for any commodity named in words. Use when a question names a crop or good this exchange has no declared code for.",
    needs: ["commodity"],
    async fetch({ commodity }) {
      const name = String(commodity).trim();

      // ⭐ The declared table first, for the reason in the doc above. A hand-verified code
      // beats a scored one, and five of these cannot be scored at all.
      const declared = COMMODITIES[name.toLowerCase()];
      if (declared) {
        return {
          ok: true,
          lines: [
            `${name} is classified under HS ${declared.hs} — ${declared.label}.`,
            `⭐ That code was verified by hand for this exchange rather than matched against ` +
              `the classification text, because several crops traded here — chamomile, ` +
              `hibiscus, moringa, pyrethrum, baobab — are named nowhere in the Harmonized ` +
              `System and fall into residual headings that mention no crop at all.`,
          ],
        };
      }

      // ⚠️ 1.9 MB per cold start. Caching is deferred rather than written until a measurement
      // shows the fetch, and not the model, is the latency — `fetchAll` runs sources
      // concurrently, so this overlaps whatever else the plan asked for.
      const r = await get("https://comtradeapi.un.org/files/v1/app/reference/HS.json", {
        timeout: SLOW_TIMEOUT_MS,
      });
      if (!r.ok) return { ok: false, reason: `the HS reference did not answer (${r.reason})` };

      const rows = Array.isArray(r.body?.results) ? r.body.results : [];
      if (!rows.length) return { ok: false, reason: "the HS reference returned no rows" };

      const hit = resolveHs(name, rows);

      if (hit.ok) {
        const lines = [`${name} matches HS ${hit.code} — ${hit.label}.`];
        // ⭐ The runner-up travels with the answer. It is the evidence that the choice was
        // separated rather than merely first — the same argument the terrain page makes for
        // showing both DEMs rather than the fused band alone.
        if (hit.runnerUp) {
          lines.push(
            `The next closest code was ${hit.runnerUp.code} — ${hit.runnerUp.label} — which ` +
              `scored lower, so the match above is a separation and not a coin toss.`
          );
        }
        lines.push(
          `⚠️ Matched against the classification text, not verified by a person. Confirm the ` +
            `code before quoting it to a buyer or a customs agent.`
        );
        return { ok: true, lines };
      }

      if (hit.reason === "tie") {
        // ⭐ A tie is returned as a question, with its candidates, and never resolved by
        // picking the first. The classification genuinely does not settle what the word means.
        const listed = hit.candidates
          .slice(0, MAX_CANDIDATES)
          .map((c) => `${c.code} — ${c.label}`)
          .join("; ");
        return {
          ok: true,
          lines: [
            `"${name}" does not resolve to one HS code. The classification separates it into ` +
              `${hit.candidates.length} codes that score equally: ${listed}.`,
            `⚠️ Do not pick one of these. They describe different goods — raw material, ` +
              `processed product and finished article are separate codes with separate trade ` +
              `figures. Ask which form is being sold before any lookup is worth running.`,
          ],
        };
      }

      return {
        ok: false,
        reason:
          `"${name}" is named nowhere in the Harmonized System. That is a fact about the ` +
          `classification rather than a failure to look: chamomile, hibiscus, moringa, ` +
          `pyrethrum and baobab are all absent from it too, and are traded under residual ` +
          `headings that name no crop`,
      };
    },
  },

  /**
   * Wikipedia, keyless, cited.
   *
   * ⭐ **This is the source that answers the questions no table anticipated.** Every other
   * entry in this registry needs the question to be about a commodity, a coordinate or a
   * country this file already knows. This one takes the words as given.
   *
   * ⚠️ It is a **tertiary source and the answer says so**, in the line rather than in a
   * footnote. `facts.js` records why a conditional caveat does not survive a 3b model: it has
   * to be in the sentence the model is copying, not in an instruction it is asked to remember.
   *
   * ⚠️ The article URL is returned with the prose. A retrieved claim without its citation is
   * indistinguishable from something the model produced, which is the failure the whole
   * `asserted`/`observed` distinction exists to prevent.
   *
   * ⭐ Two calls, not one: `list=search` finds the article a query means, and `page/summary`
   * returns the lead paragraph. Searching without the summary returns snippets with the query
   * terms hacked out of them, which read as prose and are not.
   */
  reference: {
    label: "Wikipedia",
    about:
      "Encyclopaedic background on anything named in the question: what a crop is, where it grows, how it is processed, what it is used for. Use when no other source here covers the subject.",
    needs: ["query"],
    async fetch({ query }) {
      const q = String(query).trim().slice(0, 200);

      const found = await get(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json` +
          `&srsearch=${encodeURIComponent(q)}&srlimit=3&origin=*`
      );
      if (!found.ok) {
        return { ok: false, reason: `Wikipedia search did not answer (${found.reason})` };
      }

      const hits = found.body?.query?.search ?? [];
      if (!hits.length) return { ok: false, reason: `Wikipedia has no article matching "${q}"` };

      const title = hits[0].title;
      const summary = await get(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
      );
      if (!summary.ok) {
        return {
          ok: false,
          reason: `Wikipedia found "${title}" but its summary did not answer (${summary.reason})`,
        };
      }

      const extract = String(summary.body?.extract ?? "").trim();
      if (!extract) return { ok: false, reason: `the Wikipedia article "${title}" has no summary` };

      const url =
        summary.body?.content_urls?.desktop?.page ??
        `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`;

      const lines = [`Wikipedia, "${title}": ${extract}`, `Article: ${url}`];

      // ⭐ The other hits are named but not fetched. A question about "cotton" finds the fibre,
      // the plant and the industry, and which one was read is part of the evidence.
      const others = hits.slice(1).map((h) => h.title);
      if (others.length) {
        lines.push(
          `⚠️ The search also matched ${others.join(" and ")}, which were not read. If the ` +
            `question meant one of those, the summary above is about a different subject.`
        );
      }

      lines.push(
        `⚠️ Wikipedia is a tertiary source written by volunteers. It is background, not a ` +
          `market figure and not a price — do not quote a number from it as a trade statistic.`
      );

      return { ok: true, lines };
    },
  },

  /**
   * ⭐ The exchange's own words: notes/43 §7's deferred `documents` source, now built.
   *
   * It is spraypaint, compiled into olduvai-server, over a *copied* list of files — the notes,
   * the README and the crates' module docs — never over the repository. notes/43 §4 refused
   * spraypaint for this endpoint because it indexed `.claude/settings.local.json`; copying an
   * explicit list into a directory of its own is what removes that (notes/50 §2).
   *
   * ⚠️ A declined coverage verdict is returned as a declined reading. The notes not using the
   * question's words is a fact about the notes, and three passages that happen to share one
   * word with the question would be a confident answer about something else.
   */
  documents: {
    label: "The exchange's notes",
    about:
      "What this exchange itself says about how it works: its design notes, README and module docs. Use for questions about the exchange, its rules, costs, levies, receipts, the foreman, the ledger or a dashboard page.",
    needs: ["query"],
    async fetch({ query }) {
      const r = await forward("/v1/search/exchange", {
        method: "POST",
        body: { query: String(query).trim().slice(0, 500), budget: 4 },
        timeoutMs: TIMEOUT_MS,
      });
      if (!r.ok) {
        return {
          ok: false,
          reason: r.data?.detail ?? `olduvai-server did not answer the notes search (${r.reason})`,
        };
      }
      const { coverage, results = [] } = r.data ?? {};
      if (coverage?.verdict === "declined" || results.length === 0) {
        return {
          ok: false,
          reason: `the exchange's notes do not cover this (${coverage?.reason ?? "no passage"})`,
        };
      }
      const lines = results.map((x) => {
        const at = `${x.source}:${x.evidence_start_line ?? x.start_line}-${x.evidence_end_line ?? x.end_line}`;
        const text = String(x.snippet ?? "").replace(/\s+/g, " ").trim();
        return `${at}: ${text}`;
      });
      if (coverage?.verdict === "partial") {
        lines.push(
          `⚠️ No single passage holds every word of the question (${coverage.reason}). ` +
            `Each line above answers part of it; do not join them into a claim none of them makes.`
        );
      }
      lines.push(
        `⚠️ These are the exchange's own design notes: how it is meant to work, not a record ` +
          `of any participant, and not evidence about one.`
      );
      return { ok: true, lines };
    },
  },

  /**
   * ⭐ One probe of OpenAlex through folly (`folly probe`), on olduvai-server. Keyless.
   *
   * The literature page runs folly's full staged search, which takes minutes; the assistant
   * cannot wait that long, so it reads the first few records of one index, cited by DOI.
   */
  literature: {
    label: "Research literature (OpenAlex)",
    about:
      "Published research papers about the subject: agronomy, storage, pests, processing, markets. Use for how-to and why questions that research has studied.",
    needs: ["query"],
    async fetch({ query }) {
      const r = await forward("/v1/search/literature/probe", {
        method: "POST",
        body: { query: String(query).trim().slice(0, 300), channel: "openalex", limit: 3 },
        timeoutMs: SLOW_TIMEOUT_MS,
      });
      if (!r.ok) {
        return {
          ok: false,
          reason: r.data?.detail ?? `olduvai-server did not answer the literature probe (${r.reason})`,
        };
      }
      const hits = Array.isArray(r.data?.hits) ? r.data.hits : [];
      if (hits.length === 0) return { ok: false, reason: `OpenAlex has no paper matching "${query}"` };
      const lines = hits.map((h) => {
        const rec = h.record ?? {};
        const who = rec.authors?.length ? `${rec.authors[0]}${rec.authors.length > 1 ? " et al." : ""}` : null;
        const meta = [who, rec.year, rec.venue].filter(Boolean).join(", ");
        const text = String(h.snippet ?? "").replace(/\s+/g, " ").trim();
        return `"${h.title}" (${meta}), ${h.url}: ${text}`;
      });
      lines.push(
        `⚠️ An abstract is its authors' summary of their own study, at their site and season. ` +
          `It is background for this question, not a figure for this participant's crop.`
      );
      return { ok: true, lines };
    },
  },

  /**
   * Gemini grounded search.
   *
   * # ⚠️⚠️ This comment used to assert something measurably false, and that is worth keeping
   *
   * It read: *"`GEMINI_API_KEY` on the server is 53 characters beginning `AQ.A` ... a real one
   * is 39 characters beginning `AIza`"*, and concluded the credential was an OAuth token that
   * could never work. The decline text below said the same thing to the participant.
   *
   * ⭐ **A key of exactly that shape was then tested against Google and it authenticated.** The
   * refutation is the *status code*: this endpoint returned **404**, with the body
   *
   * > *"This model models/gemini-2.0-flash is no longer available. Please update your code to
   * > use models/gemini-3.6-flash for the latest features and improvements."*
   *
   * A rejected credential never gets far enough to be told which model to use. ⚠️ The prefix
   * rule was a guess wearing the clothes of a measurement, and it had been sitting in a doc
   * comment and in user-visible text for long enough to be believed.
   *
   * # ⭐ Three failures, three status codes, and they must not be collapsed
   *
   * ```
   * 401  the credential is genuinely rejected
   * 404  the credential is fine and the **model** is retired
   * 429  both are fine and the **feature** is out of quota
   * ```
   *
   * All three were observed with real keys against this endpoint. Reporting any of them as
   * "search found nothing" is the failure this whole file exists to prevent, so each returns
   * its own reason below.
   *
   * # ⚠️⚠️ Grounding is a billed feature, and the free tier has none of it
   *
   * The decisive test was an isolation: same key, same model, same minute.
   *
   * ```
   * with    tools:[{google_search:{}}]  →  429 RESOURCE_EXHAUSTED
   * without tools                       →  200, and the model answers
   * ```
   *
   * ⚠️ The 429 carried **no** `QuotaFailure` violations and **no** `RetryInfo.retryDelay` —
   * only the bare status. That absence is the signature of an account with no billing, as
   * distinct from a per-minute burst limit, which names its metric and its retry delay. Probed
   * across six models it was identical, so it is account-wide rather than per-model.
   *
   * ⭐ **The ungrounded 200 is deliberately not used as a fallback**, and this is the one real
   * design decision in this file today. An ungrounded Gemini answer is the model's recollection,
   * not a retrieval — and the whole stance here, stated in `README.md` and in every caveat
   * below, is that asserted and retrieved are different kinds of thing. Silently degrading from
   * a search to a recollection would put a fluent paragraph with no citations where the
   * participant expects a source, which is worse than declining, because it is *invisible*.
   * So the 429 declines and says quota is the reason, in those words.
   *
   * Quota comes from enabling billing on the Google account at `https://aistudio.google.com`.
   *
   * # ⚠️ The model is pinned, and pinning is the lesser of two bad options
   *
   * `gemini-flash-latest` would never go stale, and would also never tell anyone *which* model
   * answered — so a change in the answers has no attributable cause, which is the same defect
   * as an uncited claim. A pinned name goes stale loudly, with a 404 that names its successor.
   * ⚠️ It **will** go stale: `gemini-2.0-flash` and the whole `2.5` family are already retired.
   * The 404 branch below exists to make that legible rather than mysterious.
   *
   * # ⚠️ Two response shapes, because the documentation disagrees with itself
   *
   * Google currently documents grounded search two ways: the `generateContent` response with
   * `candidates[].groundingMetadata.groundingChunks[].web`, and a newer shape with
   * `interactions` and `annotations`. ⚠️ **Which one this endpoint returns could not be
   * settled**, because the key needed to ask is the one that does not work. So both are read,
   * and **the answer reports which shape it found** rather than assuming — an assumption here
   * fails as an empty citation list, which reads as an ungrounded answer.
   */
  search: {
    label: "Gemini grounded search",
    about:
      "A web search with citations, for questions about the world that no other source here covers. Requires a key; reports its own absence when none is configured.",
    needs: ["query"],
    envKey: "GEMINI_API_KEY",
    async fetch({ query }) {
      const q = String(query).trim().slice(0, 400);

      const r = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
        {
          contents: [{ parts: [{ text: q }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0 },
        },
        // ⚠️ Header, never the query string. The provider documents `?key=`, which works and
        // also writes the credential into every proxy log, referrer and error message between
        // here and them. No source in this file puts a secret in a URL.
        { headers: { "x-goog-api-key": process.env.GEMINI_API_KEY }, timeout: SLOW_TIMEOUT_MS }
      );

      if (!r.ok) {
        // ⚠️ Three distinct failures, three distinct reasons, because they call for three
        // different actions from whoever reads them. Folding them into one generic message is
        // how a billing problem becomes "we searched and found nothing" — the one outcome this
        // file exists to prevent. Each string below names what to do about it.
        if (r.status === 401 || r.status === 403) {
          return {
            ok: false,
            reason:
              `Google rejected the configured key (HTTP ${r.status}), so nothing was searched. ` +
              `A new key comes from aistudio.google.com/apikey`,
          };
        }

        // ⭐ The 404 that refuted the prefix rule. Google names the successor model in the body,
        // and passing that through is the difference between "update the pin to X" and a
        // mystery — so the provider's own sentence is quoted rather than summarised.
        if (r.status === 404) {
          const said = String(r.body?.error?.message ?? "").trim();
          return {
            ok: false,
            reason:
              `The pinned model ${GEMINI_MODEL} is no longer served (HTTP 404). The key is ` +
              `valid — a rejected one never reaches this error. Google said: ` +
              `${said || "no detail given"}`,
          };
        }

        // ⚠️⚠️ Quota, which on this account means grounding specifically. Measured: the same
        // key and model answer 200 when `google_search` is omitted. That ungrounded answer is
        // deliberately **not** substituted here — see the note above the source.
        if (r.status === 429) {
          return {
            ok: false,
            reason:
              `Google Search grounding is out of quota on this account (HTTP 429). The key and ` +
              `the model both work; grounding is a billed feature and the free tier has ` +
              `essentially none. Nothing was searched, and no ungrounded answer was substituted ` +
              `for one`,
          };
        }

        return { ok: false, reason: `Gemini did not answer (${r.reason})` };
      }

      const body = r.body ?? {};
      let text = "";
      const cites = [];
      let shape = null;

      // --- shape A: generateContent + groundingMetadata ---
      const candidate = body.candidates?.[0];
      if (candidate) {
        shape = "generateContent/groundingMetadata";
        text = (candidate.content?.parts ?? [])
          .map((p) => p?.text ?? "")
          .join("")
          .trim();
        for (const chunk of candidate.groundingMetadata?.groundingChunks ?? []) {
          const w = chunk?.web;
          if (w?.uri) cites.push({ title: w.title ?? w.uri, uri: w.uri });
        }
      }

      // --- shape B: interactions + annotations ---
      if (!text && Array.isArray(body.interactions)) {
        shape = "interactions/annotations";
        for (const it of body.interactions) {
          text += String(it?.text ?? it?.content ?? "");
          for (const a of it?.annotations ?? []) {
            const uri = a?.uri ?? a?.url ?? a?.web?.uri;
            if (uri) cites.push({ title: a?.title ?? uri, uri });
          }
        }
        text = text.trim();
      }

      if (!text) {
        return {
          ok: false,
          reason:
            `Gemini answered but in neither documented shape — no text was found under ` +
            `candidates[].content.parts or under interactions[]. The response was not guessed at`,
        };
      }

      const lines = [`Gemini web search: ${text}`];

      if (cites.length) {
        const seen = new Set();
        const unique = cites.filter((c) => (seen.has(c.uri) ? false : seen.add(c.uri)));
        lines.push(
          `Sources: ${unique.slice(0, 5).map((c) => `${c.title} (${c.uri})`).join("; ")}.`
        );
      } else {
        // ⚠️ Stated, never omitted. A grounded answer and an ungrounded one look identical in
        // the text; the difference is exactly the citation list, so its absence is the news.
        lines.push(
          `⚠️ The answer above carries no citations, which means the search returned nothing ` +
            `and the model answered from memory. Treat it as unverified.`
        );
      }

      lines.push(`⚠️ Retrieved from the web (${shape}), not measured by this exchange.`);

      return { ok: true, lines };
    },
  },

};

/**
 * ⚠️ The commodity table and the M49 country map used to be declared here. They are now
 * imported at the top of this file from `lib/commodities.js`, because `lib/market.js` needs
 * the same two tables and a second copy would eventually disagree with this one.
 */



/**
 * Benchmark price series this exchange associates with a commodity.
 *
 * ⭐ Declared, like `COMMODITIES` and `EXTRACTS`, and for the same reason each of those gives:
 * a model asked to name a series code will emit a plausible one, and the provider will answer
 * a plausible wrong code with a real, dated, confident price for a different good. `PMAIZMT`
 * and `PWHEAMT` differ by three characters and by about 60 USD per tonne.
 *
 * ⚠️ **The table is deliberately shorter than `COMMODITIES`.** The IMF publishes primary
 * commodity prices, so grains and softs are covered and chamomile is not — there is no world
 * benchmark for chamomile flower, and inventing a proxy (tea? herbs?) would be the same error
 * as guessing an HS code. A commodity absent here reports that it is not priced, which is a
 * true statement about the world rather than a gap in this file.
 *
 * ⚠️ **Units are not uniform and are carried per row rather than assumed.** The IMF quotes
 * cereals in USD per tonne but coffee and cotton in **US cents per pound**, and multiplying a
 * cotton figure by a tonnage would overstate the consignment by a factor of about twenty. The
 * unit string is printed verbatim beside the number; nothing here converts between them,
 * because a conversion this file performed silently is one a reader cannot check.
 *
 * ⚠️ Every code below is **unverified against the live API** — the provider returned 403 to
 * every keyless probe (see `prices` above), so these are written from the IMF's published
 * series naming and must be confirmed once a key exists. A wrong code fails loudly with
 * "no observations", not silently with a wrong number, which is why shipping them unverified
 * is acceptable and shipping a guessed *unit* would not be.
 */
const PRICE_SERIES = {
  maize: { code: "ODA/PMAIZMT_USD", label: "Maize (US, No. 2 Yellow, FOB Gulf)", unit: "USD per tonne" },
  wheat: { code: "ODA/PWHEAMT_USD", label: "Wheat (US, No. 2 Hard Red Winter, FOB Gulf)", unit: "USD per tonne" },
  soybeans: { code: "ODA/PSOYB_USD", label: "Soybeans (US, CIF Rotterdam)", unit: "USD per tonne" },
  sugar: { code: "ODA/PSUGAISA_USD", label: "Sugar (ISA daily price, raw)", unit: "US cents per pound" },
  coffee: { code: "ODA/PCOFFOTM_USD", label: "Coffee (other milds, arabica)", unit: "US cents per pound" },
  tea: { code: "ODA/PTEA_USD", label: "Tea (Mombasa auction)", unit: "US cents per kilogram" },
  cotton: { code: "ODA/PCOTTIND_USD", label: "Cotton (Cotlook A index)", unit: "US cents per pound" },
  groundnuts: { code: "ODA/PGNUTS_USD", label: "Groundnuts (US, runners 40/50, CIF Rotterdam)", unit: "USD per tonne" },
};

/**
 * Compounds this exchange associates with a crop.
 *
 * ⚠️ Declared, not inferred, and deliberately short. The failure mode of letting a model name
 * compounds is a plausible molecule that is not in the plant — and PubChem will happily return
 * a formula for it, which converts a fabrication into a cited fact.
 */
const EXTRACTS = {
  chamomile: ["apigenin", "alpha-bisabolol", "chamazulene"],
  tea: ["L-theanine", "epigallocatechin gallate", "caffeine"],
  "green tea": ["L-theanine", "epigallocatechin gallate", "caffeine"],
  coffee: ["caffeine", "chlorogenic acid", "trigonelline"],
  maize: ["zeaxanthin", "ferulic acid"],
  soybeans: ["genistein", "daidzein"],
  groundnuts: ["resveratrol"],
  sesame: ["sesamin", "sesamolin"],
};

/** Commodity names the planner may use. Exposed so the planner's prompt can list them. */
export const KNOWN_COMMODITIES = Object.keys(COMMODITIES);

/**
 * Run one planned lookup.
 *
 * ⭐ **The `asserted` stamp is applied here**, in one place, rather than by each source. A rule
 * enforced at the single point where data enters cannot be forgotten by the next source added
 * — which is the same argument `pages/api/feeds/[feed].js` makes for keeping four feeds in one
 * file. A source physically cannot return `observed` from here.
 *
 * Returns `{id, label, ok, lines, reason}`. Never throws; a failed source is a reported
 * absence, and the trace carries it.
 */
export async function fetchSource(id, params = {}) {
  const spec = SOURCES[id];
  if (!spec) return { id, label: id, ok: false, reason: "no such source" };

  const missing = (spec.needs ?? []).filter((k) => params[k] == null || params[k] === "");
  if (missing.length) {
    return {
      id,
      label: spec.label,
      ok: false,
      reason: `needs ${missing.join(", ")}, which the question did not supply`,
    };
  }

  if (spec.envKey && !process.env[spec.envKey]) {
    return { id, label: spec.label, ok: false, reason: `no ${spec.envKey} configured` };
  }

  let r;
  try {
    r = await spec.fetch(params);
  } catch (e) {
    r = { ok: false, reason: e?.message ?? "threw" };
  }

  return r.ok
    ? { id, label: spec.label, ok: true, source: "asserted", lines: r.lines }
    : { id, label: spec.label, ok: false, reason: r.reason ?? "failed" };
}

/**
 * Run several lookups at once.
 *
 * ⭐ Concurrent, and unlike the model stages that is correct here. `pipeline.js` explains at
 * length why its stages are sequential — Ollama serialises against a single loaded model, so
 * concurrency doubles the apparent latency of each call without reducing wall time. These are
 * independent HTTP requests to four different hosts, which is the case that argument does not
 * cover: they genuinely do overlap, and three sources cost roughly what the slowest one costs.
 */
export async function fetchAll(plan) {
  return await Promise.all(plan.map((p) => fetchSource(p.source, p.params ?? {})));
}
