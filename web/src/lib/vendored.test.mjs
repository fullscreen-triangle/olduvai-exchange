/**
 * Every vendored build is the file its `ENGINE_BUILD` names.
 *
 * `web/public/{gdc,gdw,dcs,mbi,phm,spectacular}/` hold packages built in other repositories. Each loader
 * records the commit and the SHA-256 of what was vendored, and until this file only one of the
 * six hashes was checked by anything (the weather engine's `.wasm`, in `gdw/report.test.mjs`).
 * `notes/45` §2.1 said of the track engine that a stale artifact "can be detected by a reader,
 * since nothing detects it mechanically". This is the mechanical check.
 *
 * ⚠️ It reads the bytes on disk, so it also fails when a checkout rewrote a JavaScript glue file
 * to CRLF. `.gitattributes` marks all four directories `-text` to prevent that; a failure here
 * with the right content and the wrong line endings means that rule was lost.
 *
 * ⚠️ A pass says the file is the one that was recorded. It does not say the recorded commit is
 * still the newest one in the donor repository; nothing here can know that.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ENGINE_BUILD as GDC } from "./gdc/engine.js";
import { ENGINE_BUILD as GDW } from "./gdw/engine.js";
import { ENGINE_BUILD as DCS } from "./dcs/engine.js";
import { ENGINE_BUILD as MBI } from "./mbi/engine.js";
import { ENGINE_BUILD as PHM } from "./phm/engine.js";
import { ENGINE_BUILD as SPECTACULAR } from "./spectacular/runtime.js";

const VENDORED = [
  ["gdc", GDC],
  ["gdw", GDW],
  ["dcs", DCS],
  ["mbi", MBI],
  ["phm", PHM],
  ["spectacular", SPECTACULAR],
];

const dirOf = (name) => fileURLToPath(new URL(`../../public/${name}/`, import.meta.url));
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

for (const [name, build] of VENDORED) {
  test(`public/${name}: every recorded file has its recorded SHA-256`, () => {
    const recorded = Object.entries(build.sha256);
    assert.ok(recorded.length > 0, "ENGINE_BUILD records at least one file");
    for (const [file, want] of recorded) {
      assert.equal(sha256(`${dirOf(name)}${file}`), want, `${name}/${file}`);
    }
  });

  test(`public/${name}: no file is served that ENGINE_BUILD does not record`, () => {
    // A file added beside the build without a hash is a file nobody can check.
    const served = readdirSync(dirOf(name)).sort();
    assert.deepEqual(served, Object.keys(build.sha256).sort());
  });

  test(`public/${name}: the commit is a full hash, so it names one tree`, () => {
    assert.match(build.commit, /^[0-9a-f]{40}$/);
  });
}
