/**
 * Hold a claim against the statements several extensions wrote, and say how far they carry it.
 *
 * # ⭐ Three stances, decided by containment alone
 *
 * For every facet the claim names, each statement that is about it takes one stance:
 *
 * | Stance | When |
 * |---|---|
 * | **supports** | the statement's band lies **inside** the claim's |
 * | **contradicts** | the statement's band is **disjoint** from the claim's |
 * | **silent** | they overlap without containment, or the statement has no band (a refusal, a sentence) |
 *
 * That is the whole decision. Nothing is averaged, nothing is fitted, no engine is run: a band
 * that straddles the claim's edge is silent, as `cell.js` refuses to rank two overlapping bands.
 * It is also why a latitude belt from a setting Sun can only ever contradict a farm — a belt
 * round the planet is never inside a disc — and why a claim of "frost-free" is supported only
 * by hours whose whole band sits above freezing.
 *
 * Two more stances keep the table honest without counting:
 *
 * - **stated** — the statement's basis is `stated` (a file's own tags, a submitter's claim). It is
 *   shown with the stance it *would* take, and never counted.
 * - **elsewhere** — about another subject, unit, hour or place than the claim. Not evidence
 *   either way, and listed only in the count.
 *
 * # ⭐ Sources, not statements, are counted
 *
 * Statements that share any sensor or chain part are merged into one source (union-find, as the
 * weather tools' decision rule does). A source **supports** a facet when every one of its
 * statements about that facet supports it, and **contradicts** it when any one contradicts —
 * "frost-free all fortnight" falls to one frosty hour — except for `phenomenon`, where the claim
 * is that something happened *somewhere in* a disc and window, so one supporting row suffices.
 * A source holding both stances is **contested** inside itself and says so.
 *
 * | Facet status | When |
 * |---|---|
 * | witnessed | ≥ 3 independent sources support, none contradicts |
 * | corroborated | 2 support, none contradicts |
 * | single-sourced | 1 supports, none contradicts |
 * | contested | some support and some contradict, or a source contests itself |
 * | contradicted | some contradict, none supports |
 * | unsupported | nothing supports or contradicts |
 *
 * Three is kage's number: *"a commitment is witnessed only by three independent holders."* ⚠️ The
 * weather tools use a margin from a fault rate instead (`C(N, m) uᵐ ≤ α`); this page does not,
 * because the statements it reads come from engines with no shared fault rate, and inventing
 * one would be the computing this layer exists not to do.
 *
 * The claim as a whole is a conjunction of its facets, so its status is the worst of theirs, in
 * the order contradicted < contested < unsupported < single-sourced < corroborated < witnessed.
 */

import { distanceM } from "../silk/geodesy.js";
import { FACETS, FACET_LABEL, seconds } from "./statements.js";

/**
 * ⭐ gdw's `geo.distance-relative-error`: great-circle distances on the mean sphere differ from
 * WGS 84 geodesics by less than 0.6 %. Every distance is widened by it in the direction that
 * makes containment and disjointness harder to claim.
 */
export const DISTANCE_RELATIVE_ERROR = 0.006;

/**
 * The shortest length of one degree of latitude on WGS 84 (at the equator), metres. Dividing a
 * radius by the *shortest* degree gives the *widest* latitude span, which is the conservative
 * direction for deciding that a claimed disc misses a latitude belt.
 */
const METRES_PER_DEGREE_MIN = 110_574;

/** gdw's phenomenon taxonomy (`decide.rs`): rain, drizzle, snow and hail are precipitation. */
const PARENT = Object.freeze({ rain: "precipitation", drizzle: "precipitation", snow: "precipitation", hail: "precipitation" });

/** Does an occurrence of `a` imply an occurrence of `b`? (hail → precipitation, not the reverse) */
const implies = (a, b) => a === b || PARENT[a] === b;

export const STATUSES = Object.freeze(["contradicted", "contested", "unsupported", "single-sourced", "corroborated", "witnessed"]);

// ---------------------------------------------------------------------------------------------
// Geometry of bands
// ---------------------------------------------------------------------------------------------

const centre = (d) => ({ latitude: d.latitude, longitude: d.longitude });

/** Is disc `a` inside disc `b`, with the distance widened against it? */
export function discInside(a, b) {
  const d = distanceM(centre(a), centre(b));
  return d * (1 + DISTANCE_RELATIVE_ERROR) + a.radius_m <= b.radius_m;
}

/** Are discs `a` and `b` disjoint, with the distance narrowed against it? */
export function discDisjoint(a, b) {
  const d = distanceM(centre(a), centre(b));
  return d * (1 - DISTANCE_RELATIVE_ERROR) > a.radius_m + b.radius_m;
}

const inside = (a, b) => a.lo >= b.lo && a.hi <= b.hi;
const disjoint = (a, b) => a.hi < b.lo || b.hi < a.lo;
const winInside = (a, b) => a.start >= b.start && a.end <= b.end;
const winDisjoint = (a, b) => a.end < b.start || b.end < a.start;

/** The range of |latitude| a disc spans, widened conservatively. */
function absLatitudeSpan(d) {
  const r = (d.radius_m / METRES_PER_DEGREE_MIN) * (1 + DISTANCE_RELATIVE_ERROR);
  const lo = d.latitude - r;
  const hi = d.latitude + r;
  if (lo <= 0 && hi >= 0) return { lo: 0, hi: Math.max(-lo, hi) };
  return { lo: Math.min(Math.abs(lo), Math.abs(hi)), hi: Math.max(Math.abs(lo), Math.abs(hi)) };
}

// ---------------------------------------------------------------------------------------------
// The claim
// ---------------------------------------------------------------------------------------------

/**
 * Normalise a claim. Every part is optional; the facets checked are the ones it states.
 *
 * ```text
 * place      {latitude, longitude, radius_m}
 * window     {start, end}             RFC 3339 or seconds
 * phenomenon {name, occurred}         needs place and window: "hail occurred there, then"
 * quantity   {subject, lo, hi, unit}  a K1 slot ("temperature") in its unit ("K"); throughout the window, at the place
 * playback   {lo, hi}                 times real time
 * grid_hz    number                   the claimant's grid, e.g. 50 for Botswana
 * area       string                   a region name or IRI
 * recording  boolean                  place and window are also where and when a recording was made
 * ```
 */
export function normaliseClaim(c = {}) {
  const out = {};
  if (c.place && [c.place.latitude, c.place.longitude, c.place.radius_m].every(Number.isFinite)) {
    out.place = { kind: "disc", latitude: c.place.latitude, longitude: c.place.longitude, radius_m: c.place.radius_m };
  }
  if (c.window) {
    const s = seconds(c.window.start);
    const e = seconds(c.window.end);
    if (s != null && e != null && e >= s) out.window = { start: s, end: e };
  }
  if (c.phenomenon?.name && typeof c.phenomenon.occurred === "boolean") {
    out.phenomenon = { name: String(c.phenomenon.name).toLowerCase(), occurred: c.phenomenon.occurred };
  }
  if (c.quantity?.subject && (Number.isFinite(c.quantity.lo) || Number.isFinite(c.quantity.hi))) {
    out.quantity = {
      subject: String(c.quantity.subject),
      lo: Number.isFinite(c.quantity.lo) ? c.quantity.lo : -Infinity,
      hi: Number.isFinite(c.quantity.hi) ? c.quantity.hi : Infinity,
      unit: String(c.quantity.unit ?? ""),
    };
  }
  if (c.playback && Number.isFinite(c.playback.lo) && Number.isFinite(c.playback.hi)) out.playback = { lo: c.playback.lo, hi: c.playback.hi };
  if (Number.isFinite(c.grid_hz)) out.grid = { lo: c.grid_hz, hi: c.grid_hz };
  if (typeof c.area === "string" && c.area.trim()) out.area = c.area.trim();
  // ⭐ "Hail fell on my holding that afternoon" names a place and a window, but they say *where
  // and when the hail is claimed*, not where a recording was made. They become facets of their
  // own only when nothing else is claimed, or when the claim says the recording was made there.
  out.located = Boolean(c.recording) || (!out.phenomenon && !out.quantity);
  return out;
}

/** The facets a normalised claim states. */
export function claimedFacets(claim) {
  return FACETS.filter((f) => {
    if (f === "phenomenon") return claim.phenomenon && claim.place && claim.window;
    if (f === "time") return Boolean(claim.window) && claim.located;
    if (f === "place") return Boolean(claim.place) && claim.located;
    return claim[f] != null;
  });
}

// ---------------------------------------------------------------------------------------------
// Stances
// ---------------------------------------------------------------------------------------------

const r = (stance, reason) => ({ stance, reason });

/** When a claim names a window, a statement held at an instant outside it is about another time. */
function outsideWindow(s, claim) {
  return claim.window && s.time && winDisjoint(s.time, claim.window);
}

function placeStance(s, claim) {
  if (outsideWindow(s, claim)) return r("elsewhere", "held at a time outside the claimed window");
  const b = s.band;
  if (!b) return r("silent", "no position — words only");
  if (b.kind === "abs-latitude") {
    const span = absLatitudeSpan(claim.place);
    if (disjoint(b, span)) return r("contradicts", `|latitude| ${b.lo.toFixed(1)}–${b.hi.toFixed(1)}° misses the claimed place, at ${span.lo.toFixed(2)}–${span.hi.toFixed(2)}°`);
    return r("silent", `|latitude| ${b.lo.toFixed(1)}–${b.hi.toFixed(1)}° includes the claimed place; a belt is never inside a disc`);
  }
  if (discInside(b, claim.place)) return r("supports", `within ${Math.round(b.radius_m)} m of a point inside the claimed disc`);
  if (discDisjoint(b, claim.place)) return r("contradicts", "the position band misses the claimed disc entirely");
  return r("silent", "the position band straddles the edge of the claimed disc");
}

function timeStance(s, claim) {
  const b = s.band;
  if (!b) return r("silent", "no instant — words only");
  if (b.excludes) {
    if (winInside(claim.window, b)) return r("contradicts", "the claimed window lies inside a window this graph refutes");
    return r("silent", "a refuted window that does not hold the claimed one");
  }
  if (winInside(b, claim.window)) return r("supports", "lies inside the claimed window");
  if (winDisjoint(b, claim.window)) return r("contradicts", "lies wholly outside the claimed window");
  return r("silent", "overlaps the claimed window without lying inside it");
}

function phenomenonStance(s, claim) {
  const b = s.band;
  if (!b) return r("silent", "no decision — a refusal says why");
  const c = claim.phenomenon;
  const qInsideClaim = discInside(b.disc, claim.place) && winInside(b.window, claim.window);
  const claimInsideQ = discInside(claim.place, b.disc) && winInside(claim.window, b.window);
  // "S occurred in D, W" with D, W inside the claim's, and S implying the claimed phenomenon.
  const yesForClaim = b.occurred && implies(b.phenomenon, c.name) && qInsideClaim;
  // "S absent from all of D for all of W", D and W holding the claim's, and the claimed phenomenon implying S.
  const noForClaim = !b.occurred && implies(c.name, b.phenomenon) && claimInsideQ;
  if (c.occurred) {
    if (yesForClaim) return r("supports", `${b.phenomenon} occurred inside the claimed disc and window`);
    if (noForClaim) return r("contradicts", `no ${b.phenomenon} anywhere in a disc and window holding the claimed ones`);
  } else {
    if (noForClaim) return r("supports", `no ${b.phenomenon} anywhere in a disc and window holding the claimed ones`);
    if (yesForClaim) return r("contradicts", `${b.phenomenon} occurred inside the claimed disc and window`);
  }
  if (!implies(b.phenomenon, c.name) && !implies(c.name, b.phenomenon)) return r("elsewhere", `about ${b.phenomenon}, not ${c.name}`);
  return r("silent", "its disc and window neither hold nor lie inside the claimed ones");
}

function quantityStance(s, claim) {
  const q = claim.quantity;
  if (s.subject !== q.subject) return r("elsewhere", `about ${s.subject}, not ${q.subject}`);
  if (outsideWindow(s, claim)) return r("elsewhere", "held at a time outside the claimed window");
  if (claim.place && s.place && discDisjoint(s.place, claim.place)) return r("elsewhere", "held at a place outside the claimed disc");
  const b = s.band;
  if (!b) return r("silent", "no value — a refusal says why");
  if (b.unit !== q.unit) return r("elsewhere", `in ${b.unit || "no unit"}, the claim is in ${q.unit || "no unit"}`);
  if (inside(b, q)) return r("supports", `[${b.lo}, ${b.hi}] ${b.unit} lies inside the claimed range`);
  if (disjoint(b, q)) return r("contradicts", `[${b.lo}, ${b.hi}] ${b.unit} lies wholly outside the claimed range`);
  return r("silent", `[${b.lo}, ${b.hi}] ${b.unit} straddles an edge of the claimed range`);
}

function intervalStance(what) {
  return (s, claim, facet) => {
    const b = s.band;
    const c = claim[facet];
    if (!b) return r("silent", "no value — words only");
    if (inside(b, c)) return r("supports", `${what} [${b.lo}, ${b.hi}] lies inside the claimed [${c.lo}, ${c.hi}]`);
    if (disjoint(b, c)) return r("contradicts", `${what} [${b.lo}, ${b.hi}] is disjoint from the claimed [${c.lo}, ${c.hi}]`);
    return r("silent", `${what} [${b.lo}, ${b.hi}] overlaps the claimed [${c.lo}, ${c.hi}]`);
  };
}

function areaStance(s, claim) {
  const b = s.band;
  if (!b) return r("silent", "no region — a refusal says why");
  const same = b.area.toLowerCase() === claim.area.toLowerCase();
  if (b.status === "decided") {
    return same ? r("supports", `decided: in ${b.area}`) : r("contradicts", `decided: in ${b.area}, a region disjoint from ${claim.area}`);
  }
  if (!same) return r("elsewhere", `a check of ${b.area}, not ${claim.area}`);
  if (b.status === "contradicted") return r("contradicts", `${b.area}: contradicted`);
  return r("silent", `${b.area}: ${b.status} — consistent is not an attestation`);
}

const STANCE = {
  place: placeStance,
  time: timeStance,
  phenomenon: phenomenonStance,
  quantity: quantityStance,
  playback: intervalStance("playback factor"),
  grid: intervalStance("grid frequency (Hz)"),
  area: areaStance,
};

/** The stance one statement takes on one facet of a claim, with its reason in words. */
export function stanceOf(s, claim, facet) {
  let got = STANCE[facet](s, claim, facet);
  if (got.stance === "supports" && s.role === "carried") {
    got = r("silent", `${got.reason}, but the band is carried from an undecided node and supports nothing`);
  }
  if (s.basis === "stated" && got.stance !== "elsewhere") {
    got = r("stated", `stated, not observed — would ${got.stance === "silent" ? "be silent" : got.stance.replace(/s$/, "")}: ${got.reason}`);
  }
  return got;
}

// ---------------------------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------------------------

/**
 * Merge statements that share a sensor into sources (union-find). A statement that lists no
 * sensor is keyed to its graph: with nothing to say it is independent of its neighbours, it is
 * assumed not to be.
 */
export function sources(statements) {
  const parent = new Map();
  const find = (k) => {
    while (parent.get(k) !== k) {
      parent.set(k, parent.get(parent.get(k)));
      k = parent.get(k);
    }
    return k;
  };
  const join = (a, b) => parent.set(find(a), find(b));
  const keysOf = (s) => (s.sensors.length ? s.sensors : [`graph:${s.graph}`]);
  for (const s of statements) for (const k of keysOf(s)) if (!parent.has(k)) parent.set(k, k);
  for (const s of statements) {
    const ks = keysOf(s);
    for (let i = 1; i < ks.length; i++) join(ks[0], ks[i]);
  }
  const groups = new Map();
  for (const s of statements) {
    const root = find(keysOf(s)[0]);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(s);
  }
  return [...groups.values()].map((members, i) => ({
    id: `source ${i + 1}`,
    sensors: [...new Set(members.flatMap(keysOf))].sort(),
    holders: [...new Set(members.map((m) => m.holder.extension))],
    members,
  }));
}

function sourceStance(stances, facet) {
  const sup = stances.filter((x) => x === "supports").length;
  const con = stances.filter((x) => x === "contradicts").length;
  if (sup && con) return "contested";
  if (con) return "contradicts";
  if (facet === "phenomenon") return sup ? "supports" : "silent";
  return sup && sup === stances.length ? "supports" : "silent";
}

function facetStatus(srcs) {
  const sup = srcs.filter((s) => s.stance === "supports").length;
  const con = srcs.filter((s) => s.stance === "contradicts").length;
  const own = srcs.filter((s) => s.stance === "contested").length;
  if ((sup && con) || own) return "contested";
  if (con) return "contradicted";
  if (sup >= 3) return "witnessed";
  if (sup === 2) return "corroborated";
  if (sup === 1) return "single-sourced";
  return "unsupported";
}

/**
 * Validate a claim against statements.
 *
 * Returns `{claim, status, facets: [{facet, label, status, rows, sources, elsewhere, summary}]}`.
 * `rows` are the statements that bear on the facet with their stance and reason; `sources` the
 * independent sources among the counted ones with each source's stance.
 */
export function validate(rawClaim, statements) {
  const claim = normaliseClaim(rawClaim);
  const facets = [];
  for (const facet of claimedFacets(claim)) {
    const about = statements.filter((s) => s.facet === facet);
    const rows = [];
    let elsewhere = 0;
    for (const s of about) {
      const { stance, reason } = stanceOf(s, claim, facet);
      if (stance === "elsewhere") elsewhere += 1;
      else rows.push({ statement: s, stance, reason });
    }
    const counted = rows.filter((x) => x.stance !== "stated");
    const stanceById = new Map(counted.map((x) => [x.statement.id, x.stance]));
    const srcs = sources(counted.map((x) => x.statement)).map((src) => {
      const stance = sourceStance(src.members.map((m) => stanceById.get(m.id)), facet);
      return { ...src, stance };
    });
    const status = facetStatus(srcs);
    const n = (k) => srcs.filter((s) => s.stance === k).length;
    facets.push({
      facet,
      label: FACET_LABEL[facet],
      status,
      rows,
      sources: srcs,
      elsewhere,
      summary: `${n("supports")} independent source(s) support, ${n("contradicts")} contradict, ${n("contested")} contest themselves, ${n("silent")} silent; ${rows.length - counted.length} stated statement(s) not counted; ${elsewhere} about something else`,
    });
  }
  const status = facets.length
    ? facets.map((f) => f.status).reduce((a, b) => (STATUSES.indexOf(a) <= STATUSES.indexOf(b) ? a : b))
    : "nothing claimed";
  return { claim, status, facets };
}
