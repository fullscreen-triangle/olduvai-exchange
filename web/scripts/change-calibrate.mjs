/**
 * Calibrate the change test's gain tolerance on the profile's own ground, and test whether a
 * tolerance calibrated in one season holds in another.
 *
 *   node scripts/change-calibrate.mjs            # from web/; writes src/lib/change/calibration.js
 *
 * # ⭐ Why the ground needs its own tolerance
 *
 * The tolerance τ is the share by which the gain between two captures may differ from block to
 * block when nothing on the ground changed: the air is not the same everywhere, two satellites'
 * red bands do not see a leaf and a stone in quite the same proportion, the sun moved. kage
 * declared it on a desert (Libya-4). A savanna mixes trees, grass, sand and a river, and its
 * blocks differ more in that proportion: on a five-day pair of August 2026 the desert's τ
 * certified 39 blocks where at most one was allowed, all of them in clumps of trees.
 *
 * # The rule, as kage's fixed rule (C6.2)
 *
 * Pairs over which nothing is taken to have changed: captures four to six days apart in the dry
 * season (May to September), both under 1% cloud on the tile. Each pair is run at τ = 0, and
 * each block gives the least τ that leaves it uncertified (`neededTau`). The declared τ, per band
 * and block side, is the largest any block of any calibration pair needed. It is done for the
 * gain taken from the window and for unit gain, since the second must also hold the whole
 * window's difference.
 *
 * # ⭐ Two seasons, each held out from the other
 *
 * kage calibrated on one year and tested on the next. Done so here (2025, then 2026), the
 * tolerance did not hold: the late dry season of 2026 needed more than any pair of 2025. So the
 * script calibrates on each season alone and counts, on every pair of the other, the blocks
 * certified at that tolerance (`transfer`); and the tolerance the page uses is the largest need
 * over both seasons (`tau`). Its promise is then made for pairs like those it was calibrated on;
 * `transfer` says how far that is from a promise for a season not yet seen.
 *
 * A block is counted as certified at τ when the τ it needed exceeds τ in some band, as kage's
 * experiment counts it: σ is the one at τ = 0, which the tolerance only raises, so the count is
 * at least the count `decide` gives with τ declared.
 *
 * Reads only public captures, by byte range, and keeps nothing but the numbers written.
 */

import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readCapture } from "../src/lib/api/change.js";
import { listCaptures } from "../src/lib/api/sentinel2.js";
import { immerkaer } from "../src/lib/change/blocks.js";
import { BANDS, EPS, LIBYA4_TAU, SIDE, TILE_PX } from "../src/lib/change/compare.js";
import { SIZES, countTests, decide, neededTau } from "../src/lib/change/decide.js";
import { PROFILE } from "../src/lib/profile/store.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "..", "src", "lib", "change", "calibration.js");
const PLACE = PROFILE.place;
const SEASONS = { 2025: ["2025-05-01", "2025-09-30"], 2026: ["2026-05-01", "2026-09-30"] };
const MAX_CLOUD = 1;
const GAP_DAYS = [4, 6];
const GAINS = { window: TILE_PX, unit: null };

/**
 * Pairs left out, each with what was seen. ⚠️ A pair is left out only for a change on the ground
 * that can be pointed at, never for needing a large τ: the rule takes the largest need of pairs
 * over which nothing changed, and leaving out a pair because it needs much would make the rule
 * whatever one wanted.
 */
const EXCLUDED = Object.freeze({
  "S2C_36JUT_20250716_0_L2A → S2B_36JUT_20250721_0_L2A":
    "a fire: between the two captures the ground west of the track burnt, about a third of the window, and the track held as a firebreak; every block of the burn needed a τ over 0.3 in red",
  "S2B_36JUT_20260507_0_L2A → S2C_36JUT_20260512_0_L2A":
    "the river: the blocks that needed a large τ form one band along the Sabie's channel at the south-east bend, where water and wet sand moved between the captures, and nowhere else needed more than 0.07 at 40 m",
});

const dayOf = (t) => Date.parse(t) / 86400000;
const nTests = BANDS.length * countTests(SIDE, SIDE, SIZES);
const round = (v) => Number(v.toFixed(4));

async function pairsOf([from, to]) {
  const listed = await listCaptures(PLACE, from, to);
  if (!listed.ok) throw new Error(`the catalogue did not answer: ${listed.reason}`);
  const clear = listed.captures.filter((c) => c.cloud_cover != null && c.cloud_cover < MAX_CLOUD);
  const pairs = [];
  for (let i = 0; i < clear.length; i += 1) {
    for (let j = i + 1; j < clear.length; j += 1) {
      const gap = dayOf(clear[j].time) - dayOf(clear[i].time);
      if (gap >= GAP_DAYS[0] && gap <= GAP_DAYS[1]) pairs.push([clear[i], clear[j]]);
    }
  }
  return pairs;
}

/** Each pair's needed τ, per gain, band and block side, as a Float32Array over the blocks. */
const pairs = [];
const excluded = [];
for (const [season, window] of Object.entries(SEASONS)) {
  for (const [ca, cb] of await pairsOf(window)) {
    const name = `${ca.id} → ${cb.id}`;
    if (EXCLUDED[name]) {
      excluded.push({ pair: [ca.id, cb.id], why: EXCLUDED[name] });
      console.log(`  left out ${name}`);
      continue;
    }
    let x;
    let y;
    try {
      [x, y] = await Promise.all([readCapture(ca, PLACE), readCapture(cb, PLACE)]);
    } catch (e) {
      console.log(`  skipped ${name}: ${e.message}`);
      continue;
    }
    const need = {};
    for (const [g, tilePx] of Object.entries(GAINS)) {
      need[g] = {};
      for (const b of BANDS) {
        const levels = decide({ x: x.bands[b], y: y.bands[b], sigmaX: immerkaer(x.bands[b]), sigmaY: immerkaer(y.bands[b]) }, SIZES, EPS, nTests, { tau: 0, tilePx });
        need[g][b] = Object.fromEntries(levels.map((L) => [L.size, Float32Array.from(neededTau(L))]));
      }
    }
    pairs.push({ season, pair: [ca.id, cb.id], read: [x.read, y.read].map((v) => round(v / (SIDE * SIDE))), need });
    console.log(`  ${season} ${name}`);
  }
}

const maxOf = (arr) => arr.reduce((m, v) => (v > m ? v : m), 0);

/** The fixed rule over some pairs: per gain, band and side, the largest need. */
function fixedRule(over) {
  return Object.fromEntries(
    Object.keys(GAINS).map((g) => [g, Object.fromEntries(BANDS.map((b) => [b, Object.fromEntries(SIZES.map((s) => [s, round(Math.max(0, ...over.map((p) => maxOf(p.need[g][b][s]))))]))]))])
  );
}

/** Blocks of one pair certified at `tau` (a table by band and side), in any band, summed over sides. */
function certifiedAt(p, g, tau) {
  let n = 0;
  for (const s of SIZES) {
    const per = BANDS.map((b) => p.need[g][b][s]);
    for (let i = 0; i < per[0].length; i += 1) if (BANDS.some((b, j) => per[j][i] > tau[b][s])) n += 1;
  }
  return n;
}

const tally = (counts) => ({ pairs: counts.length, none: counts.filter((c) => c === 0).length, at_most_eps: counts.filter((c) => c <= EPS).length, total: counts.reduce((a, c) => a + c, 0) });

const bySeason = Object.fromEntries(Object.keys(SEASONS).map((s) => [s, pairs.filter((p) => p.season === s)]));
const transfer = [];
for (const [from, to] of [["2025", "2026"], ["2026", "2025"]]) {
  const tau = fixedRule(bySeason[from]);
  for (const g of Object.keys(GAINS)) {
    const counts = bySeason[to].map((p) => certifiedAt(p, g, tau[g]));
    transfer.push({ calibrated_on: from, tested_on: to, gain: g, ...tally(counts), per_pair: counts });
    console.log(`  τ of ${from} on ${to}, gain ${g}: ${JSON.stringify(tally(counts))}`);
  }
}
const libya = Object.keys(GAINS).map((g) => {
  const counts = pairs.map((p) => certifiedAt(p, g, LIBYA4_TAU));
  return { gain: g, ...tally(counts), per_pair: counts };
});
console.log(`  Libya-4 τ on every pair: ${JSON.stringify(libya.map(({ per_pair: _p, ...t }) => t))}`);

const tau = fixedRule(pairs);
const record = {
  place: { latitude: PLACE.latitude, longitude: PLACE.longitude },
  made: new Date().toISOString().slice(0, 10),
  by: "web/scripts/change-calibrate.mjs",
  rule: "per band and block side, the largest τ any block of any calibration pair needed (kage C6.2), over both dry seasons",
  pairs_of: `captures ${GAP_DAYS[0]} to ${GAP_DAYS[1]} days apart in May to September, both under ${MAX_CLOUD}% cloud on the tile`,
  seasons: SEASONS,
  eps: EPS,
  tau,
  calibration: pairs.map((p) => ({
    season: p.season,
    pair: p.pair,
    read: p.read,
    needed: Object.fromEntries(Object.keys(GAINS).map((g) => [g, Object.fromEntries(BANDS.map((b) => [b, Object.fromEntries(SIZES.map((s) => [s, round(maxOf(p.need[g][b][s]))]))]))])),
  })),
  excluded,
  transfer,
  libya4: libya,
};

writeFileSync(
  OUT,
  `/**
 * The change test's gain tolerance, calibrated on the profile's ground. Written by
 * \`web/scripts/change-calibrate.mjs\`; do not edit by hand, run the script again.
 *
 * \`tau[gain][band][side]\`: the declared relative tolerance, for the gain taken from the window
 * and for unit gain. \`transfer\`: a tolerance calibrated on one dry season, tested on the pairs of
 * the other. \`libya4\`: kage's desert tolerance on every pair here.
 */
export const CALIBRATION = Object.freeze(${JSON.stringify(record, null, 2)});
`
);
console.log(`written ${path.relative(process.cwd(), OUT)}`);
