/**
 * The privacy notice names every outside service the code asks.
 *
 * `legal.js` holds the list the privacy page prints. A provider added to the code and not to
 * that list would be a service receiving people's data that the notice does not mention, and
 * nothing but a reader comparing the two would notice. This reads the source for the hosts it
 * names and fails on one the list does not have.
 *
 * ⚠️ It finds hosts written as `https://…` literals. A host assembled at run time, or reached
 * by a program the server starts (`folly`, the finance tool), is not found this way; those
 * rows are in the list by hand and `hosts` is empty for them.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

import { LEGAL_UPDATED, OPERATOR, PROCESSORS, isEmail, webAddress } from "./legal.js";

const SRC = fileURLToPath(new URL("..", import.meta.url));

/** Hosts that appear in the source and are never asked for a person's data. */
const NOT_A_REQUEST = new Set([
  "www.w3.org", // XML and SVG namespaces
  "w3id.org", // vocabulary identifiers in RDF
  "purl.org",
  "www.opengis.net",
  "doi.org", // a link a reader may follow to a paper
  "aistudio.google.com", // named in a message about where a key comes from
  "example.com",
  "exchange.groupbench.com",
  "xmlns.com", // the FOAF namespace, in the catalogue's Turtle
  "creativecommons.org", // licence identifiers of catalogued datasets
  "cdla.io",
  "open-meteo.com", // landing pages of catalogued datasets, which a reader may follow
  "www.isric.org",
  "www.gbif.org",
  "lila.science",
  "registry.opendata.aws",
  // ⚠️ Where one catalogued dataset (the camera traps) is read from. It is in the catalogue
  // and has no reader (`lib/registry/catalogue.js`), so nothing asks this host. The day a
  // reader is written for it, its host leaves this list and goes in the privacy notice, as
  // GBIF's did when `lib/api/gbif.js` was written.
  "storage.googleapis.com",
]);

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (/\.jsx?$/.test(name) && !/\.test\./.test(name)) out.push(path);
  }
  return out;
}

test("every outside host in the source is in the privacy notice's list", () => {
  const listed = new Set(PROCESSORS.flatMap((p) => p.hosts));
  const missing = new Map();
  for (const path of files(SRC)) {
    if (path.endsWith("legal.js")) continue;
    const text = readFileSync(path, "utf8");
    for (const [, host] of text.matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/g)) {
      if (NOT_A_REQUEST.has(host) || listed.has(host)) continue;
      if (/^(127\.|localhost)/.test(host)) continue;
      missing.set(host, path.slice(SRC.length));
    }
  }
  assert.deepEqual([...missing], [], "a host the code names that the privacy notice does not");
});

test("every row says what is sent and who sends it", () => {
  for (const p of PROCESSORS) {
    assert.ok(p.name && p.purpose && p.sent, `incomplete row: ${p.name}`);
    assert.match(p.by, /^(server|browser|server and browser)$/, p.name);
  }
});

test("an operator that is not configured is empty strings, and nothing is invented", () => {
  // In a test run nothing is configured. The pages test each for emptiness, so `undefined`
  // or a placeholder name here would print on a legal page.
  for (const key of ["name", "contact", "place", "url", "notice"]) assert.equal(OPERATOR[key], "");
});

test("an operator's address is linked only when it is an https address", () => {
  assert.equal(webAddress("https://example.com/legal"), "https://example.com/legal");
  for (const bad of ["", "example.com", "http://example.com", "javascript:alert(1)", "mailto:a@example.com"]) {
    assert.equal(webAddress(bad), "", bad);
  }
});

test("a contact is linked only when it is an email address", () => {
  assert.equal(isEmail("desk@example.org"), true);
  assert.equal(isEmail("call the office"), false);
  assert.equal(isEmail(""), false);
});

test("the date of the last change is written out", () => {
  assert.match(LEGAL_UPDATED, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
});
