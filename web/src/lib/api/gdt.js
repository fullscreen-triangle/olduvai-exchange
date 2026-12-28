/**
 * The terrain extension as a reader: its command `gdt`, started for one place.
 *
 * # ⭐ Started as a program, not rewritten
 *
 * `geodcat-ap-plus-terrain` is its own repository with its own engine. The exchange uses it
 * the way that engine is meant to be used from outside: a terrain script in, the document
 * `terrain-run/0` out (`gdt run --json`). The reading of the raster, the cover at the floor,
 * the pyramid and the drainage are all the extension's. What is the exchange's is the script
 * (`lib/gdt/record.js:scriptFor`), fetching the public file the script names, and keeping
 * the answer.
 *
 * # ⚠️ What leaves the server
 *
 * Two files are fetched from the public bucket of the Copernicus elevation model: the tile of
 * one degree that holds the place, and its filling mask. The request names the tile and
 * nothing else: no account, no profile, and not the place within the tile.
 *
 * # ⭐ What is kept
 *
 * The tile (some 40 MB) and the mask stay in the directory of kept readings
 * (`OLDUVAI_SOURCE_CACHE`), under `terrain/`. The record of a place is kept beside the other
 * readings, under the commit of the engine that gave it: a new engine reads the place again.
 * ⚠️ Both are caches. Deleting them loses time and nothing else.
 *
 * # ⚠️ The file is untrusted input, and the engine treats it so
 *
 * It is decoded by the extension's reader in safe Rust, inside a process of its own that is
 * stopped after two minutes. The script is written by this file from two numbers and the
 * names of the tile; nothing a visitor types reaches it.
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { WINDOWS, compact, refusalOf, scriptFor, tileOf } from "../gdt/record.js";

/** What the installed engine was built from (`scripts/build-terrain-engine.sh`). */
export const ENGINE_BUILD = Object.freeze({
  repository: "gitlab.bitspark.com/chombo/geodcat-ap-plus-terrain",
  path: "crates/gdt-cli (the command `gdt`)",
  commit: "a7fe677d59db9b303a234873503dc1956ef7e05d",
  command: "sh scripts/build-terrain-engine.sh",
  compiler: "rustc 1.99.1",
  installed: "/usr/local/bin/gdt on the exchange server",
  sha256: "dc027bc2fb7012ed5d6238000ec64773e09387112324b39a4219b473a6877178",
});

const DIR =
  process.env.OLDUVAI_SOURCE_CACHE ?? path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"), "olduvai-sources");
const TILES = path.join(DIR, "terrain");
const RUN_MS = 120_000;
const FETCH_MS = 180_000;
const AGENT = "terrain-reader/0";

// ── the engine ───────────────────────────────────────────────────────────────────────────

function start(bin, args, { timeoutMs = RUN_MS } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch (e) {
      resolve({ ok: false, missing: e?.code === "ENOENT", reason: String(e?.message ?? e) });
      return;
    }
    const out = [];
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => {
      if (err.length < 2000) err += chunk;
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, missing: e?.code === "ENOENT", reason: String(e?.message ?? e) });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (signal) resolve({ ok: false, reason: "the engine was stopped after two minutes" });
      else resolve({ ok: true, code, stdout: Buffer.concat(out).toString("utf8"), stderr: err.trim() });
    });
  });
}

let found = null;

/**
 * The installed engine: `{ok, bin, version, sha256, recorded}` or `{ok: false}`.
 *
 * `GDT_BIN` names it; otherwise it is `/usr/local/bin/gdt`, then whatever `gdt` the search
 * path gives. `recorded` says whether the file is the build `ENGINE_BUILD` records. ⚠️ On a
 * developer's machine it is not, and the page says so beside the answer.
 */
export function engine() {
  found ??= (async () => {
    const candidates = [process.env.GDT_BIN, "/usr/local/bin/gdt", "gdt"].filter(Boolean);
    for (const bin of candidates) {
      const asked = await start(bin, ["--version"], { timeoutMs: 10_000 });
      if (!asked.ok || asked.code !== 0) continue;
      let sha256 = null;
      try {
        sha256 = createHash("sha256").update(await readFile(bin)).digest("hex");
      } catch {
        // Found on the search path: the file itself was not read.
      }
      return { ok: true, bin, version: asked.stdout.trim().replace(/^gdt\s+/, ""), sha256, recorded: sha256 === ENGINE_BUILD.sha256 };
    }
    return { ok: false };
  })().then((e) => {
    // An engine that is not there may be installed later; one that is there stays.
    if (!e.ok) found = null;
    return e;
  });
  return found;
}

// ── the files ────────────────────────────────────────────────────────────────────────────

const fetching = new Map();

/** A file of the tile, fetched once: `{ok}` or `{ok: false, reason, absent}`. */
function held({ file, url }) {
  const target = path.join(TILES, file);
  if (!fetching.has(target)) {
    fetching.set(
      target,
      (async () => {
        try {
          if ((await stat(target)).size > 0) return { ok: true };
        } catch {
          // Not held yet.
        }
        const part = `${target}.${process.pid}.part`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), FETCH_MS);
        try {
          await mkdir(TILES, { recursive: true });
          const r = await fetch(url, { headers: { "user-agent": AGENT }, signal: controller.signal });
          // The bucket answers 404, or 403 without a listing, for a tile that does not exist:
          // one degree with no land in it has none.
          if (r.status === 404 || r.status === 403) return { ok: false, absent: true, reason: `HTTP ${r.status}` };
          if (!r.ok || !r.body) return { ok: false, reason: `HTTP ${r.status}` };
          await pipeline(Readable.fromWeb(r.body), createWriteStream(part));
          await rename(part, target);
          return { ok: true };
        } catch (e) {
          await rm(part, { force: true }).catch(() => {});
          return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
        } finally {
          clearTimeout(timer);
        }
      })().finally(() => fetching.delete(target))
    );
  }
  return fetching.get(target);
}

// ── the kept record ──────────────────────────────────────────────────────────────────────

const memory = new Map();
const reading = new Map();

const where = (latitude, longitude) => `${latitude.toFixed(4)}_${longitude.toFixed(4)}`;

async function kept(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    const value = JSON.parse(await readFile(path.join(DIR, `${key}.json`), "utf8")).value;
    memory.set(key, value);
    return value;
  } catch {
    return null;
  }
}

async function keep(key, value) {
  memory.set(key, value);
  try {
    await mkdir(DIR, { recursive: true });
    await writeFile(path.join(DIR, `${key}.json`), JSON.stringify({ at: Date.now(), value }));
  } catch {
    // A disk that cannot be written costs the next request its time, and nothing else.
  }
}

/** Run one script against the held files. `{ok, run}` or `{ok: false, reason}`. */
async function run(bin, script) {
  const file = path.join(TILES, `run-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.cynes`);
  try {
    await writeFile(file, script);
    const asked = await start(bin, ["run", "--json", "--folder", TILES, file]);
    if (!asked.ok) return { ok: false, reason: asked.reason };
    try {
      return { ok: true, run: JSON.parse(asked.stdout) };
    } catch {
      return { ok: false, reason: asked.stderr || `the engine ended with ${asked.code} and no document` };
    }
  } finally {
    await rm(file, { force: true }).catch(() => {});
  }
}

/**
 * The terrain record of a place.
 *
 * `{ok: true, terrain, script, tile, engine, kept}`, or `{ok: false, blockedBy, reason}` with
 * `blockedBy` one of `engine-not-installed` (no `gdt` on this machine), `upstream-unreachable`
 * (the bucket did not answer), `no-tile` (no file holds the place) and `engine-refused` (the
 * extension refused the script; `reason` is its own sentence).
 *
 * ⚠️ A window has to lie inside one file, so a place near the edge of its tile gets a smaller
 * one: the sides of `WINDOWS` are tried in turn, and the refusal of the last is passed on.
 */
export function readTerrain(place) {
  const tile = tileOf(place);
  const key = `copernicus-glo30-${where(place.latitude, place.longitude)}-${ENGINE_BUILD.commit.slice(0, 12)}`;
  if (!reading.has(key)) {
    reading.set(
      key,
      (async () => {
        const had = await kept(key);
        if (had) return { ok: true, ...had, kept: true };

        const tool = await engine();
        if (!tool.ok) return { ok: false, blockedBy: "engine-not-installed", reason: "no `gdt` was found on this machine" };

        for (const part of [tile.heights, tile.filling]) {
          const got = await held(part);
          if (!got.ok) {
            return got.absent
              ? { ok: false, blockedBy: "no-tile", reason: `the bucket holds no file ${part.file}` }
              : { ok: false, blockedBy: "upstream-unreachable", reason: got.reason };
          }
        }

        let refused = null;
        for (const size of WINDOWS) {
          const script = scriptFor(place, tile, size);
          const asked = await run(tool.bin, script);
          if (!asked.ok) return { ok: false, blockedBy: "engine-refused", reason: asked.reason };
          refused = refusalOf(asked.run);
          if (refused) continue;
          let terrain;
          try {
            terrain = compact(asked.run);
          } catch (e) {
            return { ok: false, blockedBy: "engine-refused", reason: String(e.message ?? e) };
          }
          const value = {
            terrain,
            script,
            tile: { label: tile.label, heights: tile.heights, filling: tile.filling },
            engine: { version: tool.version, commit: tool.recorded ? ENGINE_BUILD.commit : null, sha256: tool.sha256, recorded: tool.recorded },
            read_at: new Date().toISOString(),
          };
          await keep(key, value);
          return { ok: true, ...value, kept: false };
        }
        return { ok: false, blockedBy: "engine-refused", reason: refused.says };
      })().finally(() => reading.delete(key))
    );
  }
  return reading.get(key);
}
