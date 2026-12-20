/**
 * Machines, run against the **vendored engine**: the same `public/phm/phm_wasm_bg.wasm` the page
 * loads, initialised under Node with `initSync`.
 *
 * ⚠️ The records are written by hand so every band is known. The one thing not written by hand
 * is the engine: a standing here is the engine's, as on the page.
 *
 * Run: `node --test web/src/lib/machines/`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as glue from "../../../public/phm/phm_wasm.js";
import { wrap } from "../phm/engine.js";
import { KINDS, declarationFrom } from "./templates.js";
import { stretchFromSession, stretchesFromContainer, utcDay } from "./work.js";
import { FLEET_FORMAT, bandFrom, emptyFleet, newMachine, parseFleet, readFleet, withMachine, withWork, writeFleet } from "./store.js";
import { REPORT_FORMAT, bandText, buildReport, clashes, dayText, lineage, rows, shareText, tally } from "./report.js";
import { readGraphs } from "../witness/adapters/index.js";
import { MAX_INBOX_CHARS, clearInbox, handRecording, readInbox } from "./handoff.js";

glue.initSync({ module: readFileSync(fileURLToPath(new URL("../../../public/phm/phm_wasm_bg.wasm", import.meta.url))) });
const engine = wrap(glue);

const T0 = Date.UTC(2026, 5, 3, 6, 0, 0) / 1000; // 3 June 2026, 06:00 UTC

/** A session of ten-second windows: `moving` of them cover ground, the rest cannot be told from standing. */
function session({ id = "s1", windows = 360, moving = 300, metres = [90, 110], status = "solved" } = {}) {
  const increments = Array.from({ length: windows }, (_, i) => ({
    t0: T0 + i * 10,
    t1: T0 + (i + 1) * 10,
    value: i < moving ? metres : [0, 4],
    status,
  }));
  return { id, start: T0, end: T0 + windows * 10, recordings: ["r1"], increments };
}

const container = (sessions) => ({
  engine: { name: "geodcat-ap-plus-consumer", version: "0.1.0" },
  recordings: [{ id: "r1", sensors: [{ id: "r1:gnss" }, { id: "r1:wheel" }] }],
  sessions,
});

function tractor() {
  return newMachine({ id: "m1", kind: "tractor", label: "Blue tractor", day: "2026-01-10", yearly: { hours: [600, 900] } });
}

test("the engine says what it is", () => {
  const about = engine.describe();
  assert.equal(about.package, "philharmonic-wasm");
  assert.deepEqual(about.counts, ["distance", "hours", "time"]);
});

test("every template is a declaration the engine reads without a problem", () => {
  for (const kind of KINDS) {
    const byKm = kind.meters.includes("km");
    const m = newMachine({ id: kind.id, kind: kind.id, label: kind.label, day: "2026-01-10", yearly: byKm ? { km: [20000, 30000] } : { hours: [600, 900] } });
    const out = engine.machine(m.model, m.life, "2026-06-01");
    assert.equal(out.refused, undefined, kind.id);
    assert.deepEqual(out.problems, [], kind.id);
    assert.equal(out.standing.length, kind.parts.length);
    assert.ok(declarationFrom(kind.id, { id: "x", name: "x" }).parts.every((p) => p.basis === "assumed"));
  }
});

test("a machine needs the keeper's yearly figure, and is not given one", () => {
  assert.throws(() => newMachine({ id: "m", kind: "tractor", label: "T", day: "2026-01-10" }), /hours it runs in a year/);
  assert.throws(() => newMachine({ id: "m", kind: "lorry", label: "L", day: "2026-01-10", yearly: { hours: [1, 2] } }), /distance it covers in a year/);
});

test("a recording becomes a stretch: distance from corroborated to carried, hours from moving to recording", () => {
  const s = session();
  const read = stretchFromSession(container([s]), s, { name: "haul.gpx" });
  assert.equal(read.ok, true);
  // 300 moving windows of 90 to 110 m; 60 windows of 0 to 4 m.
  assert.deepEqual(read.work.km, { lo: 27, hi: 33.24 });
  // 3000 s moving, 3600 s recorded.
  assert.deepEqual(read.work.hours, { lo: 0.833, hi: 1 });
  assert.equal(read.work.date, "2026-06-03");
  assert.equal(read.work.basis, "observed");
  assert.deepEqual(read.work.sensors, ["r1:gnss", "r1:wheel"]);
  assert.equal(read.work.source, "Tracks: haul.gpx, session s1");
});

test("a recording nobody corroborated gives hours and no distance", () => {
  const s = session({ status: "undecided" });
  const read = stretchFromSession(container([s]), s);
  assert.equal(read.ok, true);
  assert.equal(read.work.km, undefined);
  assert.deepEqual(read.work.hours, { lo: 0.833, hi: 1 });
  assert.match(read.says[0], /no window was corroborated/);
});

test("a file that is not a track analysis is refused by name", () => {
  const { stretches, refused } = stretchesFromContainer({ sessions: [] }, { name: "notes.json" });
  assert.equal(stretches.length, 0);
  assert.match(refused[0], /^notes\.json: not a track analysis/);
  assert.equal(utcDay(T0), "2026-06-03");
});

test("a stretch handed over twice is counted once", () => {
  const s = session();
  const { work } = stretchFromSession(container([s]), s, { name: "haul.gpx" });
  const once = withWork(tractor(), [work]);
  assert.deepEqual([once.added, once.replaced], [1, 0]);
  const twice = withWork(once.machine, [work]);
  assert.deepEqual([twice.added, twice.replaced], [0, 1]);
  assert.equal(twice.machine.life.work.length, 1);
});

test("service is counted from the dial and the work recorded after it", () => {
  const m = tractor();
  m.model.parts = m.model.parts.filter((p) => p.key === "grease");
  m.model.parts[0].life_hours = { lo: 40, hi: 40 };
  m.model.parts[0].basis = "declared";
  m.life.readings = [{ date: "2026-06-01", hours: { lo: 100, hi: 100 } }];
  m.life.acts = [{ part: "grease", date: "2026-06-01", hours: { lo: 100, hi: 100 } }];
  m.life.work = [
    { date: "2026-06-02", hours: { lo: 8, hi: 10 }, basis: "observed", source: "Tracks: a", sensors: ["r1:gnss"] },
    { date: "2026-06-03", hours: { lo: 9, hi: 12 }, basis: "observed", source: "Tracks: b", sensors: ["r1:gnss"] },
  ];
  const report = buildReport(engine, m, "2026-06-03");
  assert.equal(report.format, REPORT_FORMAT);
  const [row] = rows(report);
  // 17 to 22 hours of 40.
  assert.equal(row.status, "not_due");
  assert.equal(row.text, "42 to 55%");
  assert.deepEqual(row.concerns, ["act:0", "reading:0", "work:0", "work:1"]);
  assert.equal(row.basis, "declared");
  const said = lineage(report, row).join("\n");
  assert.match(said, /Declared life under reference conditions: 40 h \(declared\)/);
  assert.match(said, /2 recorded stretches of work counted after that reading/);
  assert.match(said, /Falls due at 140 h on the hour meter/);

  // 29 to 42 hours of 40: the band straddles the whole.
  m.life.work.push({ date: "2026-06-04", hours: { lo: 12, hi: 20 }, basis: "observed", source: "Tracks: c", sensors: ["r1:gnss"] });
  assert.equal(rows(buildReport(engine, m, "2026-06-04"))[0].status, "inspect");
  m.life.work.push({ date: "2026-06-05", hours: { lo: 13, hi: 14 }, basis: "observed", source: "Tracks: d", sensors: ["r1:gnss"] });
  const due = buildReport(engine, m, "2026-06-05");
  assert.equal(rows(due)[0].status, "due");
  assert.equal(tally(due).due, 1);
});

test("a template part says assumed until the keeper types the maker's figure", () => {
  const m = tractor();
  m.life.readings = [{ date: "2026-06-01", hours: { lo: 100, hi: 100 } }];
  const report = buildReport(engine, m, "2026-06-01");
  assert.ok(rows(report).filter((r) => r.group === "part").every((r) => r.basis === "assumed"));
});

test("a meter that ran further than the record is a sentence, and a season clash is another", () => {
  const m = tractor();
  m.life.readings = [
    { date: "2026-06-01", hours: { lo: 100, hi: 100 } },
    { date: "2026-06-08", hours: { lo: 180, hi: 180 } },
  ];
  m.life.work = [{ date: "2026-06-03", hours: { lo: 18, hi: 21 }, basis: "observed", source: "Tracks: a", sensors: ["r1:gnss"] }];
  m.busy = [{ label: "Harvest", from: "2026-07-01", to: "2026-12-31" }];
  const report = buildReport(engine, m, "2026-06-08");
  const all = rows(report);
  const closure = all.find((r) => r.group === "closure");
  assert.equal(closure.status, "incoherent");
  assert.equal(closure.text, "meter 80 h · record 18 to 21 h");
  assert.deepEqual(closure.concerns, ["reading:0", "reading:1", "work:0"]);
  assert.match(lineage(report, closure).at(-1), /needs the missing work entered or the hour meter checked$/);
  assert.equal(tally(report).incoherent, 1);
  assert.ok(report.clashes.length > 0);
  assert.match(report.clashes[0].sentence, /inside Harvest \(1 Jul 2026 to 31 Dec 2026\); service it before 1 Jul 2026$/);
  assert.equal(all.filter((r) => r.group === "season").length, report.clashes.length);
});

test("a part already due is not a clash, and a season outside the window is not one either", () => {
  const due = { key: "a", name: "A", standing: "inspect", due_from: "2026-07-10", due_until: "2026-07-20" };
  assert.equal(clashes([due], [{ label: "Planting", from: "2026-08-01", to: "2026-08-30" }]).length, 0);
  assert.equal(clashes([due], [{ label: "Planting", from: "2026-07-20", to: "2026-08-30" }]).length, 1);
  assert.equal(clashes([{ ...due, standing: "due" }], [{ label: "Planting", from: "2026-07-01", to: "2026-08-30" }]).length, 0);
});

test("text the engine cannot read is refused with its sentence", () => {
  const m = tractor();
  m.life.in_service = "sometime";
  assert.match(buildReport(engine, m, "2026-06-01").refused, /^life: cannot be read/);
  assert.deepEqual(rows({ refused: "x" }), []);
});

test("bands and days print the way a person reads them", () => {
  assert.equal(bandText({ lo: 250, hi: 250 }, "h"), "250 h");
  assert.equal(bandText({ lo: 18, hi: 21.5 }, "h"), "18 to 21.5 h");
  assert.equal(bandText(null), "—");
  assert.equal(shareText({ lo: 0.425, hi: 0.55 }), "42 to 55%");
  assert.equal(dayText("2026-03-04"), "4 Mar 2026");
});

test("a fleet is kept, read back, and refused when it is not one", () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.deepEqual(readFleet(storage), { fleet: emptyFleet(), note: null });
  const fleet = withMachine(emptyFleet(), tractor());
  assert.equal(writeFleet(storage, fleet), null);
  assert.deepEqual(readFleet(storage).fleet, fleet);
  assert.equal(fleet.format, FLEET_FORMAT);

  assert.match(parseFleet("{").reason, /^not JSON/);
  assert.match(parseFleet("{}").reason, /^not a fleet file/);
  const bad = JSON.parse(JSON.stringify(fleet));
  bad.machines[0].life.readings = [{ date: "2026-06-01", hours: { lo: 5, hi: 1 } }];
  assert.match(parseFleet(JSON.stringify(bad)).reason, /a row of readings has a hours that is not a band/);
  const twice = { ...fleet, machines: [fleet.machines[0], fleet.machines[0]] };
  assert.match(parseFleet(JSON.stringify(twice)).reason, /two machines share the id m1/);
  kept.set("olduvai:machines", "[]");
  assert.match(readFleet(storage).note, /could not be read/);
});

test("Witness reads a machine report: the dial is stated, work from a recording is derived and keeps its sensors", () => {
  const m = tractor();
  m.life.readings = [
    { date: "2026-06-01", hours: { lo: 100, hi: 100 } },
    { date: "2026-06-08", hours: { lo: 140, hi: 140 } },
  ];
  m.life.work = [{ date: "2026-06-03", hours: { lo: 38, hi: 42 }, basis: "observed", source: "Tracks: a", sensors: ["r1:gnss"] }];
  m.life.acts = [{ part: "engine_oil", date: "2026-06-08", hours: { lo: 140, hi: 140 } }];
  const [graph] = readGraphs([{ name: "blue-tractor.json", json: buildReport(engine, m, "2026-06-08") }]);
  assert.equal(graph.error, null);
  assert.equal(graph.kind, "machine report");
  assert.equal(graph.holder.extension, "philharmonic");
  const legs = graph.statements.filter((s) => s.text.startsWith("the "));
  assert.deepEqual(legs.map((s) => [s.basis, s.sensors.join(), s.band.lo, s.band.hi, s.band.unit]), [
    ["stated", "m1#meter", 40, 40, "h"],
    ["derived", "r1:gnss", 38, 42, "h"],
  ]);
  // From the end of the first reading's day to the end of the second's.
  assert.equal(legs[0].time.end - legs[0].time.start, 7 * 86400);
  assert.equal(legs[0].subject, "hours run by Blue tractor");
  const act = graph.statements.find((s) => s.facet === "time");
  assert.equal(act.subject, "service of Blue tractor: Engine oil and filter");
  assert.equal(act.basis, "stated");
  assert.equal(new Set(graph.statements.map((s) => s.id)).size, graph.statements.length);
});

test("a recording crosses to the Machines page whole, or not at all", () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  assert.equal(readInbox(storage), null);
  const text = JSON.stringify(container([session()]));
  assert.deepEqual(handRecording(storage, { name: "container.json", text }), { ok: true });
  assert.deepEqual(readInbox(storage), { name: "container.json", text });
  clearInbox(storage);
  assert.equal(readInbox(storage), null);

  assert.match(handRecording(storage, { name: "x", text: "{" }).reason, /not JSON/);
  const big = JSON.stringify({ pad: "x".repeat(MAX_INBOX_CHARS) });
  assert.match(handRecording(storage, { name: "big.json", text: big }).reason, /not trimmed to fit/);
  assert.equal(readInbox(storage), null);
  assert.match(handRecording(null, { name: "x", text: "{}" }).reason, /no storage/);
});

test("a typed figure is a band: one number is exact, two are a range, anything else is nothing", () => {
  assert.deepEqual(bandFrom("120"), { lo: 120, hi: 120 });
  assert.deepEqual(bandFrom(" 38-42 "), { lo: 38, hi: 42 });
  assert.deepEqual(bandFrom("38 to 42,5"), { lo: 38, hi: 42.5 });
  assert.equal(bandFrom("42-38"), null);
  assert.equal(bandFrom("-5"), null);
  assert.equal(bandFrom("about forty"), null);
  assert.equal(bandFrom(""), null);
});
