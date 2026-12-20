/**
 * Every adapter behind one call: hand it the files a participant dropped, get back one graph per
 * file (or per K1 request and answer pair), each with its statements or the sentence saying why
 * it could not be read.
 *
 * ⭐ **Detection is by fields, never by file name.** A file called `kage.json` that holds a
 * tsuchi report is a tsuchi report. A file no adapter recognises is refused by name with what
 * each adapter expected — it is never offered to the "closest" one, because a near-miss shape
 * read anyway yields bands of the wrong quantity.
 *
 * ⚠️ K1 answers are held back until every file is parsed, then paired with the request whose
 * records they answer. An answer with no request is refused (see `gdw.js` for why), and a
 * request with no answer is listed as waiting for one — a question is not a finding.
 *
 * ⚠️ Records alone do not pick the request. The finance lane asks `jurisdiction` and `window`
 * about the **same** records, so both requests name every record a `window` answer carries, and
 * pairing on records alone gave the answer to whichever request was dropped first: a refuted
 * window read as a region decision. A request says which slots its tool `gives` and an answer's
 * `values` are those slots, so the request whose `gives` holds every slot the answer filled is
 * the one it answers ([`requestFor`]).
 */

import { ShapeError } from "../statements.js";
import { isGdcContainer, isGdcSubmission, readGdc } from "./gdc.js";
import { isGdwReport, isK1Answer, isK1Request, readGdwK1, readGdwReport } from "./gdw.js";
import { isFinanceRequest, readFinanceK1 } from "./finance.js";
import { isKageAlign, isKageReport, readKage } from "./kage.js";
import { isTsuchiReport, readTsuchi } from "./tsuchi.js";
import { isPhmReport, readPhm } from "./phm.js";

const EXPECTED =
  "kage inspect/align JSON, tsuchi inspect JSON, a geodcat-ap-plus-consumer container.json or submission.json, a crop-weather report, a machine report from the Machines page, or a K1 request with its answer (geodcat-ap-plus-weather, dcat-ap-plus-finance)";

function readSingle(json, name) {
  if (isKageReport(json) || isKageAlign(json)) return readKage(json, name);
  if (isTsuchiReport(json)) return readTsuchi(json, name);
  if (isGdcContainer(json) || isGdcSubmission(json)) return readGdc(json, name);
  if (isGdwReport(json)) return readGdwReport(json, name);
  if (isPhmReport(json)) return readPhm(json, name);
  throw new ShapeError(`${name}: not a shape any adapter reads; expected ${EXPECTED}`);
}

/**
 * The request an answer answers, among those not yet paired.
 *
 * A candidate names at least one of the answer's records. Among candidates, one whose `gives`
 * holds every slot the answer filled is taken first. ⚠️ An answer made only of refusals filled
 * no slot, so nothing tells two candidates apart and it takes the first, in the order the
 * files were given; whichever it takes, a refusal is carried as a sentence with no band and
 * decides nothing. A request that declares no `gives` is a candidate of the second kind.
 */
export function requestFor(answer, requests, used = new Set()) {
  const ids = new Set(answer.answers.map((x) => x.record));
  const slots = new Set(answer.answers.flatMap((x) => Object.keys(x.values ?? {})));
  const candidates = requests.filter((r) => !used.has(r) && r.json.records.some((rec) => ids.has(rec.record)));
  const fits = (r) => Array.isArray(r.json.gives) && [...slots].every((s) => r.json.gives.includes(s));
  return (slots.size > 0 ? candidates.find(fits) : null) ?? candidates[0] ?? null;
}

/**
 * Read files into graphs.
 *
 * `files` is `[{name, text}]` or `[{name, json}]`. Returns `[{name, kind, holder, statements,
 * notes, error}]`; `error` is a sentence when the file could not be read, and then
 * `statements` is empty. Statement ids are unique across the result.
 */
export function readGraphs(files) {
  const graphs = [];
  const requests = [];
  const answers = [];

  for (const f of files) {
    let json = f.json;
    if (json === undefined) {
      try {
        json = JSON.parse(f.text);
      } catch (e) {
        graphs.push({ name: f.name, kind: null, holder: null, statements: [], notes: [], error: `${f.name}: not JSON (${e.message})` });
        continue;
      }
    }
    if (isK1Request(json)) {
      requests.push({ name: f.name, json });
      continue;
    }
    if (isK1Answer(json)) {
      answers.push({ name: f.name, json });
      continue;
    }
    try {
      graphs.push({ name: f.name, ...readSingle(json, f.name), error: null });
    } catch (e) {
      graphs.push({ name: f.name, kind: null, holder: null, statements: [], notes: [], error: e instanceof ShapeError ? e.message : `${f.name}: ${e.message}` });
    }
  }

  const used = new Set();
  for (const a of answers) {
    const req = requestFor(a.json, requests, used);
    if (!req) {
      graphs.push({
        name: a.name,
        kind: "K1 answer",
        holder: null,
        statements: [],
        notes: [],
        error: `${a.name}: a K1 answer names its records but not their questions (where, when, which evidence) — drop the request it answers beside it`,
      });
      continue;
    }
    used.add(req);
    const name = `${req.name} + ${a.name}`;
    try {
      const got = isFinanceRequest(req.json) ? readFinanceK1(req.json, a.json, name) : readGdwK1(req.json, a.json, name);
      graphs.push({ name, ...got, error: null });
    } catch (e) {
      graphs.push({ name, kind: null, holder: null, statements: [], notes: [], error: e.message });
    }
  }
  for (const r of requests) {
    if (used.has(r)) continue;
    graphs.push({
      name: r.name,
      kind: `K1 request (${r.json.tool})`,
      holder: null,
      statements: [],
      notes: [],
      error: `${r.name}: a request asks; its answer decides — drop the answer beside it`,
    });
  }

  // Ids unique across every graph, in reading order.
  let n = 0;
  return graphs.map((g) => {
    const statements = g.statements.map((s) => Object.freeze({ ...s, id: `s${++n}` }));
    return { ...g, statements };
  });
}

/** Every statement of every readable graph. */
export const allStatements = (graphs) => graphs.flatMap((g) => g.statements);
