/**
 * The fleet: the machines a participant keeps, and the life each has had.
 *
 * # Where it is kept
 *
 * In this browser's `localStorage`, under one key, and in a file the keeper can save and open.
 * A machine's record says where its keeper works and how much. Like a recording on the Tracks
 * rail it stays in the tab, and no route sees it.
 *
 * ⚠️ That makes the browser the only copy. The page says so beside the save and open controls,
 * and `notes/53` §6 lists a store on `olduvai-server` as open: an account that moves to a new
 * phone should find its machines there.
 *
 * # A fleet is checked on the way in
 *
 * Anything on the origin can write to the key, and a file comes from outside. `parseFleet`
 * returns the fleet or one sentence saying what is wrong with it. It never repairs a field: a
 * record with a quietly defaulted reading would be counted as a reading.
 *
 * No clock and no RNG here. Ids and days are passed in by the caller.
 */

import { declarationFrom, kindOf } from "./templates.js";
import { sameStretch } from "./work.js";

export const FLEET_KEY = "olduvai:machines";
export const FLEET_FORMAT = "olduvai-machines/1";

export const emptyFleet = () => ({ format: FLEET_FORMAT, machines: [] });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const isBand = (b) => isObject(b) && Number.isFinite(b.lo) && Number.isFinite(b.hi) && b.lo <= b.hi;

/**
 * A new machine of a kind, entering service on `day`.
 *
 * `yearly` is the keeper's own estimate of a year's work, `{ km: [lo, hi] }` for a machine with
 * an odometer and `{ hours: [lo, hi] }` for one counted by the hour. ⚠️ It is asked for and not
 * defaulted: a yearly figure decides the day a part falls due, and a default here would be a
 * date nobody stood behind. The engine uses it only until two readings a month apart, or a
 * month of recorded work, give a rate of their own.
 */
export function newMachine({ id, kind, label, day, yearly = {} }) {
  const k = kindOf(kind);
  if (!k) throw new Error(`no machine kind \`${kind}\``);
  if (!DAY.test(day)) throw new Error("a machine enters service on a day written YYYY-MM-DD");
  const pair = (v) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] > 0 && v[1] >= v[0] ? { lo: v[0], hi: v[1] } : null);
  const km = pair(yearly.km);
  const hours = pair(yearly.hours);
  const byKm = k.meters.includes("km");
  if (byKm && !km) throw new Error(`a ${k.label.toLowerCase()} needs the distance it covers in a year, from a figure above zero to one no smaller`);
  if (!byKm && !hours) throw new Error(`a ${k.label.toLowerCase()} needs the hours it runs in a year, from a figure above zero to one no smaller`);
  const stated = (band) => ({ band, basis: "declared", source: "the keeper's estimate" });
  return {
    id,
    kind,
    label,
    model: declarationFrom(kind, { id, name: label }),
    life: {
      in_service: day,
      readings: [],
      acts: [],
      work: [],
      fuel: [],
      usage: {
        annual_km: stated(km ?? { lo: 0, hi: 0 }),
        ...(hours ? { annual_hours: stated(hours) } : {}),
        horizon_years: 5,
        surface: {},
        conditions: {},
        energy_price: {},
      },
    },
    busy: [],
  };
}

function machineProblem(m, i) {
  const at = `machine ${i + 1}`;
  if (!isObject(m)) return `${at}: not an object`;
  if (typeof m.id !== "string" || !m.id) return `${at}: no id`;
  if (typeof m.label !== "string" || !m.label.trim()) return `${at}: no name`;
  if (!isObject(m.model) || !Array.isArray(m.model.parts)) return `${at} (${m.label}): no declaration with parts`;
  const life = m.life;
  if (!isObject(life) || !DAY.test(life.in_service ?? "")) return `${at} (${m.label}): no day of entering service`;
  for (const list of ["readings", "acts", "work", "fuel"]) {
    if (!Array.isArray(life[list] ?? [])) return `${at} (${m.label}): ${list} is not a list`;
    for (const row of life[list] ?? []) {
      if (!isObject(row) || !DAY.test(row.date ?? "")) return `${at} (${m.label}): a row of ${list} has no day`;
      for (const key of ["km", "hours", "litres"]) {
        if (row[key] != null && !isBand(row[key])) return `${at} (${m.label}): a row of ${list} has a ${key} that is not a band`;
      }
    }
  }
  if (!isObject(life.usage) || !isBand(life.usage.annual_km?.band)) return `${at} (${m.label}): no use with a yearly distance`;
  for (const b of m.busy ?? []) {
    if (!isObject(b) || !DAY.test(b.from ?? "") || !DAY.test(b.to ?? "") || b.to < b.from) return `${at} (${m.label}): a busy season has no ordered pair of days`;
  }
  return null;
}

/** A fleet from text: `{ ok: true, fleet }` or `{ ok: false, reason }`. */
export function parseFleet(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: `not JSON (${e.message})` };
  }
  if (!isObject(json) || json.format !== FLEET_FORMAT || !Array.isArray(json.machines)) {
    return { ok: false, reason: `not a fleet file; needs format "${FLEET_FORMAT}" and a list of machines` };
  }
  const ids = new Set();
  for (const [i, m] of json.machines.entries()) {
    const problem = machineProblem(m, i);
    if (problem) return { ok: false, reason: problem };
    if (ids.has(m.id)) return { ok: false, reason: `two machines share the id ${m.id}` };
    ids.add(m.id);
  }
  return { ok: true, fleet: { format: FLEET_FORMAT, machines: json.machines.map((m) => ({ ...m, busy: m.busy ?? [] })) } };
}

/** The stored fleet: `{ fleet, note }`. A missing key is an empty fleet; a bad one says why. */
export function readFleet(storage) {
  let raw = null;
  try {
    raw = storage?.getItem(FLEET_KEY) ?? null;
  } catch {
    return { fleet: emptyFleet(), note: "This browser does not let the page read its storage, so nothing is kept between visits." };
  }
  if (!raw) return { fleet: emptyFleet(), note: null };
  const parsed = parseFleet(raw);
  if (!parsed.ok) return { fleet: emptyFleet(), note: `The fleet kept in this browser could not be read: ${parsed.reason}. It was left as it is.` };
  return { fleet: parsed.fleet, note: null };
}

/** Keep the fleet. Returns `null`, or the sentence saying why it was not kept. */
export function writeFleet(storage, fleet) {
  try {
    storage.setItem(FLEET_KEY, JSON.stringify(fleet));
    return null;
  } catch (e) {
    return `The fleet was not kept in this browser (${e?.message ?? e}). Save it to a file.`;
  }
}

/** The fleet with one machine replaced, or added when its id is new. */
export function withMachine(fleet, machine) {
  const has = fleet.machines.some((m) => m.id === machine.id);
  return { ...fleet, machines: has ? fleet.machines.map((m) => (m.id === machine.id ? machine : m)) : [...fleet.machines, machine] };
}

export const withoutMachine = (fleet, id) => ({ ...fleet, machines: fleet.machines.filter((m) => m.id !== id) });

/**
 * A machine with stretches of work added: `{ machine, added, replaced }`.
 *
 * ⚠️ A stretch already in the record (same source, same day) is replaced and not added again.
 */
export function withWork(machine, stretches) {
  let work = [...(machine.life.work ?? [])];
  let added = 0;
  let replaced = 0;
  for (const s of stretches) {
    const at = work.findIndex((w) => sameStretch(w, s));
    if (at >= 0) {
      work = work.map((w, i) => (i === at ? s : w));
      replaced += 1;
    } else {
      work.push(s);
      added += 1;
    }
  }
  work.sort((a, b) => a.date.localeCompare(b.date));
  return { machine: { ...machine, life: { ...machine.life, work } }, added, replaced };
}

/**
 * A figure as the keeper types it, read as a band: `"120"` is exactly 120, and `"38-42"` or
 * `"38 to 42"` is that range. Returns `null` for anything else, and for a negative figure.
 *
 * ⚠️ A single figure is taken as exact because it is a reading of a dial or a receipt. A keeper
 * who is not sure types the range.
 */
export function bandFrom(text) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:(?:-|–|to)\s*(\d+(?:[.,]\d+)?))?\s*$/.exec(String(text ?? ""));
  if (!m) return null;
  const lo = Number(m[1].replace(",", "."));
  const hi = m[2] === undefined ? lo : Number(m[2].replace(",", "."));
  return Number.isFinite(lo) && Number.isFinite(hi) && hi >= lo ? { lo, hi } : null;
}
