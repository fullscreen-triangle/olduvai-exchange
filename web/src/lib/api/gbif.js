/**
 * Reader: what was recorded living around a place, from GBIF.
 *
 * GBIF (the Global Biodiversity Information Facility) gathers occurrence records from many
 * publishers: a named organism, a place, a time, and how it was recorded (seen by a person,
 * a specimen in a collection, a sample that was sequenced). `readOccurrences` reads what it
 * holds for a box around a place, in two parts:
 *
 * - **counts of every record in the box**: by year, month, kind of record, kingdom, class and
 *   dataset. These are GBIF's own counts; no record is fetched for them.
 * - **a sample of the records themselves**: the first 300 records GBIF returns for each of the
 *   ten classes with the most records in the box, so 3,000 at most. A class's own counts by
 *   month and by year come back in the same request.
 *
 * # The box
 *
 * 0.1° either way from the place: 0.2° on a side, which is 22 km north to south and, at
 * Skukuza, 20 km east to west. The catalogue first described a box of 33 × 40 km; that one
 * reached ground far from the place. Much smaller would not do either: the bird atlas gives
 * every record the centre of a cell five arc minutes (about 9 km) across, so a box of a few
 * kilometres would hold or lose a whole cell's records by where that centre fell.
 *
 * # ⚠️ A count of records counts observers as much as organisms
 *
 * On 31 Dec 2026 the box held 356,061 records. 262,036 of them (74%) came from two datasets
 * of bird sightings, eBird's observations and the Southern African Bird Atlas Project 2, and
 * 288,521 (81%) were birds. That says where people with binoculars go. It does not say that
 * four organisms in five here are birds. The answer carries this as a sentence (`bias`), made
 * from the counts read that day and not from the numbers written here.
 *
 * # ⚠️ What the sample is, and is not
 *
 * GBIF returns records in an order of its own and does not state it. On the day this was
 * written it leaned to the newest: the first 300 of most classes were dated 2026. So the
 * sample says which organisms of each class were recorded, lately; it does not say how the
 * records spread over the years, and a species missing from it is not missing from the box.
 * The spread over years and months is in the counts, which are of every record.
 *
 * ⚠️ A position is the publisher's. The bird atlas gives the centre of its cell and states no
 * uncertainty, so `uncertainty_m: null` means *not stated*, never *exact*.
 *
 * # What is sent, and what is left out
 *
 * The request carries the corners of the box, a class's number in GBIF's own numbering, and
 * paging numbers; for the titles of the largest datasets, a dataset's key. No account and no
 * name. A GBIF record names the person who recorded it and the person who identified it, and
 * links their pictures. ⚠️ None of that is kept: a row holds the organism, the day, the kind
 * of record, the position, the dataset and the licence.
 *
 * # Kept
 *
 * A whole answer is about fifteen requests and twenty megabytes from GBIF (one for the counts,
 * one for each sampled class, one for each dataset holding a twentieth of the box), took seven
 * seconds on the day this was written, and is kept for a
 * day (`OLDUVAI_SOURCE_CACHE`): GBIF is added to all the time, and a day changes nothing a
 * page draws from several hundred thousand records. An answer with a part that failed is not
 * kept, so the next request asks again. When GBIF does not answer and an older copy is kept,
 * that copy is returned with `stale: true`; `read_at` says when it was read.
 *
 * The parsing is separate from the fetching and has no network in it, so the tests read a
 * recorded answer (`fixtures/gbif.json`).
 */

import { HALF_DAY_MS, getJson, keep, kept, where } from "./sources.js";

export const GBIF = "https://api.gbif.org/v1";
/** How far the box reaches from the place, north, south, east and west, in degrees. */
export const HALF_BOX_DEG = 0.1;
/** The most records GBIF gives one request. */
export const PAGE = 300;
/** How many classes are sampled: the ones with the most records in the box. */
export const SAMPLED_CLASSES = 10;
/** The most values of one field GBIF is asked to count. A list this long may have been cut. */
export const FACET_LIMIT = 300;
/** The fields GBIF is asked to count by. Nothing else is put in a request as a field. */
export const FACET_FIELDS = Object.freeze(["basisOfRecord", "year", "month", "kingdomKey", "classKey", "datasetKey"]);
const KEEP_MS = 2 * HALF_DAY_MS;
// A dataset's title is asked for when it holds at least this share of the box, for five at most.
const TITLED_SHARE = 0.05;
const TITLED_MOST = 5;
const KM_PER_DEGREE = 111.195;

/**
 * The kingdoms of GBIF's backbone, by its own keys (checked against `/v1/species/<key>` on
 * 31 Dec 2026). A count by kingdom comes back with the key alone; the name is taken from a
 * sampled record where one holds it, and from here for a kingdom no sampled record is in.
 */
export const KINGDOMS = Object.freeze({
  0: "incertae sedis",
  1: "Animalia",
  2: "Archaea",
  3: "Bacteria",
  4: "Chromista",
  5: "Fungi",
  6: "Plantae",
  7: "Protozoa",
  8: "Viruses",
});

const round = (x, digits) => Math.round(x * 10 ** digits) / 10 ** digits;
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const number = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const whole = (v) => (Number.isInteger(v) ? v : null);
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * The box around a place: its four sides in degrees, to four decimals, and its size.
 * ⚠️ The place is the middle of the box, so whoever is sent the box can work out the place.
 */
export function boxOf({ latitude, longitude }, half = HALF_BOX_DEG) {
  const south = round(Math.max(-90, latitude - half), 4);
  const north = round(Math.min(90, latitude + half), 4);
  const west = round(Math.max(-180, longitude - half), 4);
  const east = round(Math.min(180, longitude + half), 4);
  return {
    west,
    south,
    east,
    north,
    height_km: round((north - south) * KM_PER_DEGREE, 1),
    width_km: round((east - west) * KM_PER_DEGREE * Math.cos((latitude * Math.PI) / 180), 1),
  };
}

/**
 * The request for records in the box around a place.
 *
 * `limit` is held to GBIF's most (300); `classKey` narrows to one class by GBIF's number;
 * `facets` adds counts by those fields to the same answer. ⚠️ The address holds the box, the
 * class, the paging numbers and the fields, and nothing else: a field not in `FACET_FIELDS`
 * is refused, so no other text can reach GBIF through here.
 */
export function occurrenceUrl(place, { offset = 0, limit = PAGE, classKey = null, facets = [] } = {}) {
  const b = boxOf(place);
  const q = [`decimalLatitude=${b.south},${b.north}`, `decimalLongitude=${b.west},${b.east}`, "hasCoordinate=true"];
  if (classKey != null) {
    if (!Number.isInteger(Number(classKey)) || Number(classKey) < 0) throw new Error("a class is asked for by GBIF's whole number for it");
    q.push(`classKey=${Number(classKey)}`);
  }
  q.push(`limit=${Math.max(0, Math.min(PAGE, Math.trunc(Number(limit)) || 0))}`, `offset=${Math.max(0, Math.trunc(Number(offset)) || 0)}`);
  for (const field of facets) {
    if (!FACET_FIELDS.includes(field)) throw new Error(`"${String(field).slice(0, 40)}" is not a field this reader asks GBIF to count by`);
    q.push(`facet=${field}`);
  }
  if (facets.length) q.push(`facetLimit=${FACET_LIMIT}`);
  return `${GBIF}/occurrence/search?${q.join("&")}`;
}

/** The request for counts by `fields` over every record in the box, with no record fetched. */
export function facetUrl(place, fields, { classKey = null } = {}) {
  return occurrenceUrl(place, { limit: 0, classKey, facets: fields });
}

/** The request for one dataset's own record, by its key; `null` for anything that is not a key. */
export function datasetUrl(key) {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(key)) ? `${GBIF}/dataset/${key}` : null;
}

const LICENCES = [
  [/publicdomain\/zero\/1\.0/, "CC0 1.0"],
  [/licenses\/by-nc\/4\.0/, "CC BY-NC 4.0"],
  [/licenses\/by\/4\.0/, "CC BY 4.0"],
];

/** A licence by its short name where it is one of GBIF's three; any other as it was given. */
export function licenceOf(given) {
  const t = text(given);
  if (!t) return null;
  return LICENCES.find(([pattern]) => pattern.test(t))?.[1] ?? t;
}

/**
 * The records of one answer as compact rows.
 *
 * A row is `{key, kingdom, phylum, class, order, family, genus, species, rank, date, year,
 * month, basis, latitude, longitude, uncertainty_m, dataset, licence}`. What a record does not
 * state is `null`: a record named only to its genus has `species: null` and is kept, since it
 * is still a record of that genus (`rank` says how far the name goes). `date` is a day
 * (`YYYY-MM-DD`) only when GBIF read a year, a month and a day from the record; a record
 * dated to a year or a month has `date: null` and keeps what it has in `year` and `month`.
 * `basis` is the kind of record in GBIF's words (`HUMAN_OBSERVATION`, `PRESERVED_SPECIMEN`,
 * `MATERIAL_SAMPLE`, …); `dataset` is the key of the dataset the record came in.
 *
 * ⚠️ Nothing about a person is carried over (see the header). An entry with no key is not a
 * record and is left out.
 */
export function occurrenceRows(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.results)) {
    throw new Error(typeof body === "string" ? body.slice(0, 200) : "GBIF answered in a shape this reader does not know");
  }
  const rows = [];
  for (const r of body.results) {
    if (!r || typeof r !== "object" || number(r.key) == null) continue;
    const year = whole(r.year);
    const month = whole(r.month);
    const day = whole(r.day);
    rows.push({
      key: r.key,
      kingdom: text(r.kingdom),
      phylum: text(r.phylum),
      class: text(r.class),
      order: text(r.order),
      family: text(r.family),
      genus: text(r.genus),
      species: text(r.species),
      rank: text(r.taxonRank),
      date: year != null && month != null && day != null ? `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null,
      year,
      month,
      basis: text(r.basisOfRecord),
      latitude: number(r.decimalLatitude),
      longitude: number(r.decimalLongitude),
      uncertainty_m: number(r.coordinateUncertaintyInMeters),
      dataset: text(r.datasetKey),
      licence: licenceOf(r.license),
    });
  }
  return rows;
}

/**
 * The counts of one answer, as `{FIELD: [{name, count}]}`. `FIELD` is as GBIF names it in
 * the answer (`YEAR`, `BASIS_OF_RECORD`, `CLASS_KEY`, …) and `name` is always text: a year, a
 * month's number, a key. The order is GBIF's, the largest count first.
 */
export function facetCounts(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.facets)) {
    throw new Error(typeof body === "string" ? body.slice(0, 200) : "GBIF answered without counts");
  }
  const out = {};
  for (const f of body.facets) {
    if (typeof f?.field !== "string" || !Array.isArray(f.counts)) continue;
    out[f.field] = f.counts.filter((c) => c && c.name != null && number(c.count) != null).map((c) => ({ name: String(c.name), count: c.count }));
  }
  return out;
}

/** Counts whose name is a number (a year, a month) as `[{[as]: number, count}]`, in order. */
export function numbered(counts, as) {
  return (counts ?? [])
    .map((c) => ({ [as]: Number(c.name), count: c.count }))
    .filter((c) => Number.isInteger(c[as]))
    .sort((a, b) => a[as] - b[as]);
}

/**
 * The names behind GBIF's keys, as far as the records of one answer hold them:
 * `{kingdoms: {key: name}, classes: {key: {class, kingdom, phylum}}}`.
 */
export function taxonNames(body) {
  const kingdoms = {};
  const classes = {};
  for (const r of Array.isArray(body?.results) ? body.results : []) {
    if (whole(r?.kingdomKey) != null && text(r.kingdom)) kingdoms[r.kingdomKey] ??= text(r.kingdom);
    if (whole(r?.classKey) != null && text(r.class)) classes[r.classKey] ??= { class: text(r.class), kingdom: text(r.kingdom), phylum: text(r.phylum) };
  }
  return { kingdoms, classes };
}

/**
 * The sentence that goes with any count drawn from the answer.
 *
 * Made from what was read: how much of the box its two largest datasets hold, by their titles
 * where those were read, and how much of it the largest class is. `null` for an empty box.
 */
export function biasSentence(total, { datasets = [], classes = [] } = {}) {
  if (!(total > 0)) return null;
  const share = (n) => `${thousands(n)} (${Math.round((100 * n) / total)}%)`;
  const parts = [];
  const top = datasets.slice(0, 2);
  if (top.length) {
    const titles = top.every((d) => d.title) ? ` (${top.map((d) => `"${d.title}"`).join(" and ")})` : "";
    const sum = top.reduce((s, d) => s + d.count, 0);
    parts.push(`${share(sum)} come from ${top.length === 2 ? "the two largest datasets" : "one dataset"}${titles}`);
  }
  const first = classes[0];
  if (first) parts.push(`${share(first.count)} are of ${first.class ? `the class ${first.class}` : "one class"}`);
  const lead = "A count of records counts observers as much as organisms.";
  if (!parts.length) return lead;
  return `${lead} Of the ${thousands(total)} records in the box, ${parts.join(" and ")}.`;
}

const PER_CLASS = Object.freeze(["month", "year"]);

/** Everything asked of GBIF for a place and put together: `{ok, complete, …}` or `{ok: false, reason}`. */
async function ask(place) {
  const first = await getJson(facetUrl(place, FACET_FIELDS));
  if (!first.ok) return { ok: false, reason: first.reason };
  const counts = facetCounts(first.body);
  const total = number(first.body.count);
  if (total == null) return { ok: false, reason: "GBIF answered without the number of records" };
  const bySize = (list) => [...(list ?? [])].sort((a, b) => b.count - a.count);
  const classCounts = bySize(counts.CLASS_KEY);
  const datasetCounts = bySize(counts.DATASET_KEY);
  const top = classCounts.slice(0, SAMPLED_CLASSES);

  // Three at a time: each answer is about two megabytes.
  const parts = [];
  for (let i = 0; i < top.length; i += 3) {
    parts.push(
      ...(await Promise.all(
        top.slice(i, i + 3).map(async (c) => ({ key: c.name, got: await getJson(occurrenceUrl(place, { classKey: c.name, facets: PER_CLASS })) }))
      ))
    );
  }
  const records = [];
  const names = { kingdoms: {}, classes: {} };
  const perClass = new Map();
  const failed = [];
  for (const { key, got } of parts) {
    if (!got.ok) {
      failed.push({ class_key: Number(key), reason: got.reason });
      continue;
    }
    try {
      const rows = occurrenceRows(got.body);
      const per = facetCounts(got.body);
      const found = taxonNames(got.body);
      for (const [k, v] of Object.entries(found.kingdoms)) names.kingdoms[k] ??= v;
      for (const [k, v] of Object.entries(found.classes)) names.classes[k] ??= v;
      perClass.set(key, { read: rows.length, month: numbered(per.MONTH, "month"), year: numbered(per.YEAR, "year") });
      records.push(...rows);
    } catch (e) {
      failed.push({ class_key: Number(key), reason: String(e?.message ?? e).slice(0, 200) });
    }
  }
  if (top.length && failed.length === top.length) return { ok: false, reason: failed[0].reason };

  // The titles of the datasets that hold most of the box, so the bias can be said by name.
  const titled = datasetCounts.filter((d) => d.count >= TITLED_SHARE * total && datasetUrl(d.name)).slice(0, TITLED_MOST);
  const titles = new Map();
  let untitled = 0;
  await Promise.all(
    titled.map(async (d) => {
      const got = await getJson(datasetUrl(d.name));
      const title = got.ok ? text(got.body?.title) : null;
      if (title) titles.set(d.name, title);
      else untitled += 1;
    })
  );

  const sum = (list) => list.reduce((s, c) => s + c.count, 0);
  // A list as long as the limit may have been cut, and then what it leaves out is not known.
  const without = (list) => ((list ?? []).length >= FACET_LIMIT ? null : Math.max(0, total - sum(list ?? [])));
  const facets = {
    year: numbered(counts.YEAR, "year"),
    month: numbered(counts.MONTH, "month"),
    basis: bySize(counts.BASIS_OF_RECORD).map((c) => ({ basis: c.name, count: c.count })),
    kingdom: bySize(counts.KINGDOM_KEY).map((c) => ({ key: Number(c.name), kingdom: names.kingdoms[c.name] ?? KINGDOMS[c.name] ?? null, count: c.count })),
    // Every class GBIF counted. One that was sampled has its name, how many records were read
    // and its own counts by month and year; for any other those were not read and are `null`.
    class: classCounts.map((c) => {
      const name = names.classes[c.name] ?? null;
      const per = perClass.get(c.name) ?? null;
      return {
        key: Number(c.name),
        class: name?.class ?? null,
        kingdom: name?.kingdom ?? null,
        phylum: name?.phylum ?? null,
        count: c.count,
        read: per?.read ?? null,
        month: per?.month ?? null,
        year: per?.year ?? null,
      };
    }),
    dataset: datasetCounts.map((c) => ({ key: c.name, title: titles.get(c.name) ?? null, count: c.count })),
    // Records GBIF read no year from, and no month: they are in `total` and in no bar of a year.
    undated: { year: without(counts.YEAR), month: without(counts.MONTH) },
  };
  const years = records.map((r) => r.year).filter((y) => y != null);
  return {
    ok: true,
    complete: failed.length === 0 && untitled === 0,
    box: boxOf(place),
    total,
    facets,
    records,
    sampled: {
      how: `the first ${PAGE} records GBIF returns, in an order of its own, for each of the ${top.length} classes with the most records in the box`,
      records: records.length,
      classes: top.length - failed.length,
      per_class: PAGE,
      // The years the sampled records are dated to: the sample leans to wherever GBIF's order does.
      first_year: years.length ? Math.min(...years) : null,
      last_year: years.length ? Math.max(...years) : null,
      failed,
    },
    bias: biasSentence(total, { datasets: facets.dataset, classes: facets.class }),
    read_at: new Date().toISOString(),
  };
}

const asking = new Map();

/**
 * What GBIF holds for the box around a place:
 * `{ok: true, box, total, facets, records, sampled: {how, records, …}, bias, read_at, kept}`,
 * or `{ok: false, blockedBy: "upstream-unreachable", reason}`. Never throws.
 *
 * `total` and `facets` are of every record in the box; `records` is the sample `sampled.how`
 * describes. `kept` says the answer came from the kept copy. Two requests for one place at
 * the same moment share one reading.
 */
export function readOccurrences(place) {
  const key = `gbif-occurrences-${where(place.latitude, place.longitude)}`;
  if (!asking.has(key)) asking.set(key, read(place, key).finally(() => asking.delete(key)));
  return asking.get(key);
}

async function read(place, key) {
  const had = await kept(key, KEEP_MS);
  if (had) return { ok: true, ...had, kept: true };
  let got;
  try {
    got = await ask(place);
  } catch (e) {
    got = { ok: false, reason: String(e?.message ?? e).slice(0, 200) };
  }
  if (!got.ok) {
    // GBIF did not answer. An older reading is still a reading, and says when it was made.
    const old = await kept(key, null);
    if (old) return { ok: true, ...old, kept: true, stale: true };
    return { ok: false, blockedBy: "upstream-unreachable", reason: got.reason };
  }
  const value = { ...got };
  delete value.ok;
  delete value.complete;
  if (got.complete) await keep(key, value);
  return { ok: true, ...value, kept: false };
}
