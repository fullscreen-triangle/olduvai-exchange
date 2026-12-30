import { Field, PlaceFields, Refusal, Values } from "@/components/ext/parts";
import { CALIBRATION } from "@/lib/change/calibration";
import { TOLERANCES } from "@/lib/change/compare";
import { fromUtm, toUtm, zoneOf } from "@/lib/geo/utm";
import { centroid, encloses, formatArea, measure } from "@/lib/regions/helicopter/index.js";
import { ringParam } from "@/lib/regions/ring";
import { load as loadRegions } from "@/lib/regions/store";
import { PROFILE, placeParam } from "@/lib/profile/store";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Two captures of the profile's ground, compared: the desk both the Changes and the Growth page
 * are.
 *
 * # ⭐ One test, two questions
 *
 * `mode="bands"` asks which blocks of the ground differ, in any of the four 10 m bands, by more
 * than the declared differences explain. `mode="growth"` asks the same of greenness, and says
 * of each certified block whether it greened or browned. Both are the change test of
 * `lib/change/decide.js`; the second carries the red and near-infrared intervals through the
 * index. So the inputs are the same, and so is what a certificate means.
 *
 * # What the page shows, in the order it should be read
 *
 * 1. On the left what the answer was asked with, the declared differences included: a change
 *    is only ever "beyond these".
 * 2. On the right the short answer.
 * 3. Below, the two captures as pictures with the certified blocks drawn on them (or, for
 *    greenness, the index of each and a map of certified growth and loss), one block side at a
 *    time; a table by block side; and the certified blocks, the largest first.
 *
 * # Inside a drawn region
 *
 * Opened as `?region=<id>` from the Regions page, the desk reads that region from the browser,
 * centres the window on it, and asks for only the blocks wholly inside it to be tested
 * (`compareCaptures`). Its outline is drawn on every picture. The threshold then counts only
 * those blocks, so a small field is held to its own number of tests.
 *
 * ⚠️ Blocks are drawn only at the side chosen. A change certified at 640 m is usually certified
 * at the sides below it too, and drawing every side at once would draw one change seven times.
 */

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

/** A capture as one line of a list. */
const captureLabel = (c) => `${c.time.slice(0, 10)} · ${c.platform?.replace("sentinel-", "S") ?? "?"} · cloud ${c.cloud_cover ?? "?"}% on the tile`;

/** The two captures a page opens with: the newest clear one, and the clear one nearest `back` days before it. */
function defaults(captures, back) {
  const clear = captures.filter((c) => c.cloud_cover != null && c.cloud_cover < 5);
  if (clear.length < 2) return null;
  const b = clear[clear.length - 1];
  const want = Date.parse(b.time) - back * DAY;
  const a = clear.slice(0, -1).reduce((best, c) => (Math.abs(Date.parse(c.time) - want) < Math.abs(Date.parse(best.time) - want) ? c : best));
  return { a: a.id, b: b.id };
}

/**
 * What a certified block is called. ⚠️ With the gain taken from the window, a block certified
 * "down" may well have greened, only less than the window did; calling it loss would say the
 * vegetation died back where it grew.
 */
const wordsFor = (gain) => (gain === "window" ? { up: "greener than the window", down: "less green than the window" } : { up: "growth", down: "loss" });

const fmt = (v, d = 3) => (v == null || !Number.isFinite(v) ? "–" : v.toFixed(d));
const decodeBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export default function ChangeDesk({ mode }) {
  const router = useRouter();
  const growthMode = mode === "growth";
  const place = PROFILE.place;
  const today = useMemo(() => iso(Date.now()), []);
  const from = useMemo(() => iso(Date.now() - 420 * DAY), []);

  const [list, setList] = useState({ status: "loading" });
  const [pick, setPick] = useState({ a: "", b: "" });
  const [tau, setTau] = useState("calibrated");
  const [share, setShare] = useState("0.05");
  const [gain, setGain] = useState(growthMode ? "unit" : "window");
  const [run, setRun] = useState({ status: "idle" });
  const [side, setSide] = useState(8);
  const asked = useRef(false);
  // A drawn region the comparison is limited to: `{feature}`, `{missing: id}`, or `null`.
  const [area, setArea] = useState(null);
  const centreOf = (a) => {
    if (!a?.feature) return place;
    const [lon, lat] = centroid(a.feature.geometry);
    return { latitude: lat, longitude: lon };
  };
  const regionQuery = (a) => (a?.feature ? { region: ringParam(a.feature.geometry.coordinates[0]) } : {});

  const compare = useCallback(
    (p = pick, t = tau, g = gain) => {
      if (!p.a || !p.b) return;
      const tauValue = t === "share" ? share : t;
      setRun({ status: "loading" });
      const q = new URLSearchParams({ at: placeParam(centreOf(area)), a: p.a, b: p.b, from, to: today, mode: growthMode ? "growth" : "bands", tau: tauValue, gain: g, ...regionQuery(area) });
      router.replace({ pathname: router.pathname, query: { a: p.a, b: p.b, tau: tauValue, gain: g, ...(area?.feature ? { region: area.feature.id } : {}) } }, undefined, { shallow: true, scroll: false });
      fetch(`/api/change/compare?${q}`)
        .then(async (r) => r.json())
        .then((body) => setRun(body.ok ? { status: "ready", data: body.data } : { status: "blocked", body }))
        .catch(() => setRun({ status: "offline" }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pick, tau, gain, share, place, from, today, growthMode, router, area]
  );

  // The list of captures, once; then the comparison the page opens with.
  useEffect(() => {
    if (!router.isReady) return;
    let cancelled = false;
    const rid = typeof router.query.region === "string" ? router.query.region : null;
    let chosen = null;
    if (rid) {
      const f = loadRegions().features.find((x) => x.id === rid && encloses(x));
      chosen = f ? { feature: f } : { missing: rid };
      setArea(chosen);
    }
    fetch(`/api/change/captures?${new URLSearchParams({ at: placeParam(centreOf(chosen)), from, to: today })}`)
      .then(async (r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (!body.ok) return setList({ status: "blocked", body });
        setList({ status: "ready", data: body.data });
        const ids = new Set(body.data.captures.map((c) => c.id));
        const q = router.query;
        const start = q.a && q.b && ids.has(q.a) && ids.has(q.b) ? { a: q.a, b: q.b } : defaults(body.data.captures, growthMode ? 60 : 365);
        if (!start) return;
        const t = typeof q.tau === "string" ? (q.tau in TOLERANCES ? q.tau : "share") : "calibrated";
        if (t === "share") setShare(q.tau);
        const g = q.gain === "unit" || q.gain === "window" ? q.gain : growthMode ? "unit" : "window";
        setPick(start);
        setTau(t);
        setGain(g);
        if (!asked.current) {
          asked.current = true;
          const tauValue = t === "share" ? q.tau : t;
          const query = new URLSearchParams({ at: placeParam(centreOf(chosen)), a: start.a, b: start.b, from, to: today, mode: growthMode ? "growth" : "bands", tau: tauValue, gain: g, ...regionQuery(chosen) });
          setRun({ status: "loading" });
          fetch(`/api/change/compare?${query}`)
            .then(async (r) => r.json())
            .then((b2) => !cancelled && setRun(b2.ok ? { status: "ready", data: b2.data } : { status: "blocked", body: b2 }))
            .catch(() => !cancelled && setRun({ status: "offline" }));
        }
      })
      .catch(() => !cancelled && setList({ status: "offline" }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  const captures = list.status === "ready" ? list.data.captures : [];
  const data = run.status === "ready" ? run.data : null;
  const result = data?.result ?? null;

  return (
    <>
      <div className="x-grid">
        <section className="x-inputs" aria-label="Inputs">
          <h2 className="x-h2">Inputs</h2>
          <Field name="profile" doc="what this item is reported for">
            <span>{PROFILE.title}</span>
          </Field>
          <PlaceFields place={place} />
          {area?.feature && (
            <Field name="region" doc="only the blocks wholly inside it are tested, and only they count in the threshold">
              <span>
                {area.feature.properties.label} · {formatArea(measure(area.feature).area_m2)}{" "}
                <a href={router.pathname} style={{ color: "var(--accent)", marginLeft: "0.4rem" }}>
                  test the whole window
                </a>
              </span>
            </Field>
          )}
          {area?.missing && <p className="x-muted">The region asked for is not kept in this browser, so the whole window around the place is tested.</p>}
          {list.status === "loading" && <p className="x-muted">Listing captures…</p>}
          {list.status === "offline" && <p className="x-muted">The application server could not be asked for the list of captures.</p>}
          {list.status === "blocked" && <p className="x-muted">{list.body?.reason === "unauthenticated" ? "Sign in to list the captures: the list spends the server's standing with a public catalogue." : list.body?.note ?? "The list of captures could not be had."}</p>}
          {list.status === "ready" && (
            <>
              <Field name="before" doc={`the earlier capture; ${captures.length} listed on tile ${list.data.tile} since ${list.data.from}`}>
                <select className="x-in" value={pick.a} onChange={(e) => setPick({ ...pick, a: e.target.value })} aria-label="the earlier capture" style={{ width: "100%" }}>
                  {captures.map((c) => (
                    <option key={c.id} value={c.id}>
                      {captureLabel(c)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field name="after" doc="the later capture">
                <select className="x-in" value={pick.b} onChange={(e) => setPick({ ...pick, b: e.target.value })} aria-label="the later capture" style={{ width: "100%" }}>
                  {captures.map((c) => (
                    <option key={c.id} value={c.id}>
                      {captureLabel(c)}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          <Field name="tolerance τ" doc="how far the gain may differ from block to block when nothing changed">
            <select className="x-in" value={tau} onChange={(e) => setTau(e.target.value)} aria-label="tolerance">
              {Object.entries(TOLERANCES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
              <option value="share">one share for every band and side</option>
            </select>
            {tau === "share" && <input className="x-in" style={{ width: "6rem", marginLeft: "0.4rem" }} value={share} onChange={(e) => setShare(e.target.value)} aria-label="tolerance share" />}
          </Field>
          <Field name="gain" doc={growthMode ? "unit: a window that greened as a whole is growth; window: only growth beyond the window's own" : "window: the median of block ratios; unit: the surface reflectance is taken at its word"}>
            <span className="x-seg">
              {["window", "unit"].map((g) => (
                <button key={g} type="button" className={`x-btn ${gain === g ? "on" : ""}`} onClick={() => setGain(g)}>
                  {g}
                </button>
              ))}
            </span>
          </Field>
          <div style={{ marginTop: "0.8rem" }}>
            <button type="button" className="x-btn x-primary" disabled={!pick.a || !pick.b || run.status === "loading"} onClick={() => compare()}>
              Compare
            </button>
          </div>
          <Declared growthMode={growthMode} tau={tau} gain={gain} />
        </section>

        <section className="x-result" aria-label="Answer" aria-live="polite">
          <h2 className="x-h2">Answer</h2>
          {run.status === "idle" && list.status === "ready" && <p className="x-muted">Choose two captures and compare them.</p>}
          {run.status === "loading" && <p className="x-muted">Reading the two captures and comparing them…</p>}
          {run.status === "offline" && <Refusal label="not reachable" blocker="engine" needs="the application server to answer." />}
          {run.status === "blocked" && (
            <Refusal
              label={run.body?.reason === "unauthenticated" ? "signed out" : "no comparison"}
              blocker={run.body?.blockedBy ?? run.body?.reason ?? "unknown"}
              needs={run.body?.reason === "unauthenticated" ? "a signed-in account: the comparison reads files from a public store on the server's standing." : run.body?.note ?? run.body?.detail ?? "an answer, which the comparison did not give."}
            />
          )}
          {data && <Values rows={growthMode ? growthRows(data) : bandRows(data)} />}
          {data?.result?.region && (
            <p className="x-muted" style={{ fontSize: "0.85rem" }}>
              Inside the region: {data.result.region.pixels.toLocaleString("en")} pixels of 10 m; whole blocks{" "}
              {data.result.region.blocks
                .filter((b) => b.inside > 0)
                .map((b) => `${b.inside.toLocaleString("en")} of ${b.size * 10} m`)
                .join(", ")}
              . Blocks crossing its edge are not tested.
            </p>
          )}
        </section>
      </div>

      {data && (
        <div style={{ marginTop: "1.4rem" }}>
          <SidePicker levels={result.levels} side={side} setSide={setSide} growthMode={growthMode} />
          {growthMode ? <GrowthFigure data={data} side={side} /> : <BandsFigure data={data} side={side} />}
          {growthMode ? <GrowthTable result={result} gain={data.settings.gain} /> : <BandsTable result={result} />}
          <BlockList data={data} growthMode={growthMode} />
        </div>
      )}
    </>
  );
}

/** What is declared as allowed: the differences a change has to go beyond. */
function Declared({ growthMode, tau, gain }) {
  const pairs = CALIBRATION.calibration?.length ?? 0;
  const left = CALIBRATION.excluded?.length ?? 0;
  const across = (CALIBRATION.transfer ?? []).find((t) => t.calibrated_on === "2025" && t.tested_on === "2026" && t.gain === gain);
  const cal = CALIBRATION.made
    ? `the largest any block needed over ${pairs} pairs four to six days apart in the dry seasons of 2025 and 2026${left ? ` (${left} left out, for a fire and for the river)` : ""}.${
        across ? ` ⚠️ Calibrated on 2025 alone, it kept ${across.at_most_eps} of ${across.pairs} pairs of 2026 within one block: a season not yet seen may need more.` : ""
      }`
    : "not calibrated yet";
  return (
    <div style={{ marginTop: "0.9rem", borderTop: "1px solid var(--line)", paddingTop: "0.6rem" }}>
      <dl className="x-facts">
        <dt>Declared</dt>
        <dd>a shift of up to one pixel (10 m); the gain, {gain === "unit" ? "held at one" : "the median of block ratios over the window"}, give or take τ; the noise each capture shows</dd>
        <dt>τ</dt>
        <dd>{tau === "calibrated" ? cal : tau === "libya-4" ? "kage's, calibrated on a desert in 2022; this ground is a savanna" : tau === "none" ? "zero: any gain difference between blocks is a change" : "one share for every band and block side"}</dd>
        <dt>Read</dt>
        <dd>pixels the scene calls vegetation, not vegetated or water; cloud, shadow, cirrus and unclassified are not read</dd>
        <dt>Promise</dt>
        <dd>
          while the declared differences hold, at most one block{growthMode ? "" : " in any band"} is expected to be certified by noise alone, over every block side together
        </dd>
        <dt>Provenance</dt>
        <dd>
          asserted <span className="x-muted">— context, not evidence: Copernicus Sentinel-2 surface reflectance, for the profile&apos;s declared place</span>
        </dd>
      </dl>
    </div>
  );
}

const when = (c) => `${c.time.slice(0, 16).replace("T", " ")} UTC, ${Math.round((c.read_share ?? 0) * 100)}% of the window read`;

function bandRows(d) {
  const r = d.result;
  const sides = r.levels.filter((L) => L.certified > 0).map((L) => `${L.metres} m`);
  return [
    { slot: "before", doc: d.before.id, text: when(d.before) },
    { slot: "after", doc: d.after.id, text: when(d.after) },
    { slot: "changed", doc: "a block certified in any band, at any side", yes: r.blocks_total > 0 },
    { slot: "certified blocks", doc: "over every block side", text: `${r.blocks_total.toLocaleString("en")}${sides.length ? `, at ${sides.join(", ")}` : ""}` },
    { slot: "threshold k", doc: "a block is certified beyond k·σ outside its interval", text: `${r.k} (ε = ${r.eps} over ${r.n_tests.toLocaleString("en")} tests)` },
    { slot: "window gain, red", doc: "after over before, the median of block ratios", text: fmt(r.levels[0].bands.red.gain, 3) },
  ];
}

function growthRows(d) {
  const r = d.result;
  const w = wordsFor(d.settings.gain);
  const g = r.levels.reduce((a, L) => a + L.growth, 0);
  const l = r.levels.reduce((a, L) => a + L.loss, 0);
  return [
    { slot: "before", doc: d.before.id, text: when(d.before) },
    { slot: "after", doc: d.after.id, text: when(d.after) },
    { slot: "greenness of the window", doc: "the median index of each capture; reported, it certifies nothing", text: `${fmt(r.window.before)} → ${fmt(r.window.after)}` },
    { slot: `${w.up}, certified`, doc: "blocks greener than the declared differences allow, over every side", text: g.toLocaleString("en") },
    { slot: `${w.down}, certified`, doc: "blocks browner than they allow", text: l.toLocaleString("en") },
    { slot: "threshold k", doc: "two bands, two tests a block", text: `${r.k} (ε = ${r.eps} over ${r.n_tests.toLocaleString("en")} tests)` },
  ];
}

function SidePicker({ levels, side, setSide, growthMode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", marginBottom: "0.6rem" }}>
      <span className="x-muted x-small">block side drawn</span>
      <span className="x-seg" role="group" aria-label="block side drawn">
        {levels.map((L) => (
          <button key={L.size} type="button" className={`x-btn ${side === L.size ? "on" : ""}`} onClick={() => setSide(L.size)} title={`${L.tested.toLocaleString("en")} blocks tested`}>
            {L.metres} m · {growthMode ? `${L.growth}+${L.loss}` : L.certified}
          </button>
        ))}
      </span>
    </div>
  );
}

const CANVAS_PX = 386; // drawn at one canvas pixel a 10 m pixel
const HATCH = "repeating-linear-gradient(45deg, var(--paper) 0 4px, var(--line) 4px 5px)";

/** A picture at 20 m (RGBA bytes) drawn at 10 m a canvas pixel, with blocks outlined. */
/** A drawn region's outline in the window's 10 m pixels, or `null`. */
function outlineOf(data) {
  if (!data.region) return null;
  const zone = zoneOf(data.window.epsg);
  const [ox, oy] = data.window.origin;
  return data.region.ring.map(([lon, lat]) => {
    const u = toUtm(lat, lon, zone);
    return [(u.easting - ox) / data.pixel_m - data.window.x0, (oy - u.northing) / data.pixel_m - data.window.y0];
  });
}

/** The outline drawn dashed over a dark ring, so it reads on any ground. */
function strokeOutline(ctx, pts) {
  if (!pts) return;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0,0,0,0.8)";
  ctx.stroke();
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#f2c14e";
  ctx.stroke();
  ctx.setLineDash([]);
}

function Picture({ picture, title, blocks, onHover, outline = null }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const s = picture.side;
    const img = new ImageData(new Uint8ClampedArray(decodeBytes(picture.rgba)), s, s);
    const tmp = document.createElement("canvas");
    tmp.width = s;
    tmp.height = s;
    tmp.getContext("2d").putImageData(img, 0, 0);
    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, CANVAS_PX, CANVAS_PX);
    for (const b of blocks) {
      const x = 1 + b.col * b.size;
      const y = 1 + b.row * b.size;
      // A dark ring under a light line: the outline reads on bright sand and on dark leaves.
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.strokeRect(x, y, b.size, b.size);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeRect(x, y, b.size, b.size);
    }
    strokeOutline(ctx, outline);
  }, [picture, blocks, outline]);
  return (
    <figure style={{ margin: 0 }}>
      <canvas
        ref={ref}
        width={CANVAS_PX}
        height={CANVAS_PX}
        style={{ width: "100%", maxWidth: "420px", aspectRatio: "1", background: HATCH, border: "1px solid var(--line)", borderRadius: 4, imageRendering: "pixelated" }}
        onMouseMove={(e) => onHover?.(pointer(e))}
        onMouseLeave={() => onHover?.(null)}
        role="img"
        aria-label={title}
      />
      <figcaption className="x-small x-muted">{title}</figcaption>
    </figure>
  );
}

/** Where the pointer is, in 10 m pixels of the window. */
function pointer(e) {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * CANVAS_PX, y: ((e.clientY - r.top) / r.height) * CANVAS_PX };
}

const blockAt = (p, size) => (p ? { row: Math.floor((p.y - 1) / size), col: Math.floor((p.x - 1) / size) } : null);

function BandsFigure({ data, side }) {
  const [hover, setHover] = useState(null);
  const blocks = useMemo(() => data.result.blocks.filter((b) => b.size === side), [data, side]);
  const at = blockAt(hover, side);
  const hit = at && blocks.find((b) => b.row === at.row && b.col === at.col);
  const shown = blocks.length;
  const total = data.result.levels.find((L) => L.size === side)?.certified ?? 0;
  const outline = useMemo(() => outlineOf(data), [data]);
  return (
    <section aria-label="The two captures">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1rem", maxWidth: "880px" }}>
        <Picture picture={data.before.picture} title={`before · ${data.before.time.slice(0, 10)}`} blocks={blocks} onHover={setHover} outline={outline} />
        <Picture picture={data.after.picture} title={`after · ${data.after.time.slice(0, 10)}`} blocks={blocks} onHover={setHover} outline={outline} />
      </div>
      <p className="x-small x-muted" style={{ minHeight: "1.4em" }}>
        {hit
          ? `${side * 10} m block, row ${hit.row + 1}, column ${hit.col + 1}: certified in ${hit.bands.join(", ")}; in ${hit.band} the after-capture reads ${fmt(hit.after, 4)}, outside ${fmt(hit.lo, 4)}–${fmt(hit.hi, 4)} by ${hit.z} σ`
          : `True colour, one stretch for both (white at a reflectance of 0.25). Outlined: the ${total.toLocaleString("en")} blocks certified at ${side * 10} m${shown < total ? ` (the ${shown} largest drawn)` : ""}. Hatched: not read.`}
      </p>
    </section>
  );
}

/** The greenness index: one green from near the page's black (bare) to light (dense leaves). */
const LOW = [35, 43, 32];
const HIGH = [191, 230, 166];
const INDEX_RANGE = [-0.1, 0.8];
const GROWTH = "#7cc48a";
const LOSS = "#b5651d";
const QUIET = "#4a4a52";

function IndexMap({ values, title, onHover, outline = null }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const s = values.side;
    const bytes = decodeBytes(values.values);
    const v = new Int16Array(bytes.buffer, bytes.byteOffset, s * s);
    const img = new ImageData(s, s);
    for (let i = 0; i < s * s; i += 1) {
      if (v[i] === -32768) continue;
      const t = Math.min(1, Math.max(0, (v[i] / 10000 - INDEX_RANGE[0]) / (INDEX_RANGE[1] - INDEX_RANGE[0])));
      for (let c = 0; c < 3; c += 1) img.data[i * 4 + c] = Math.round(LOW[c] + (HIGH[c] - LOW[c]) * t);
      img.data[i * 4 + 3] = 255;
    }
    const tmp = document.createElement("canvas");
    tmp.width = s;
    tmp.height = s;
    tmp.getContext("2d").putImageData(img, 0, 0);
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, CANVAS_PX, CANVAS_PX);
    strokeOutline(ctx, outline);
  }, [values, outline]);
  return (
    <figure style={{ margin: 0 }}>
      <canvas ref={ref} width={CANVAS_PX} height={CANVAS_PX} style={{ width: "100%", maxWidth: "320px", aspectRatio: "1", background: HATCH, border: "1px solid var(--line)", borderRadius: 4 }} onMouseMove={(e) => onHover?.(pointer(e))} onMouseLeave={() => onHover?.(null)} role="img" aria-label={title} />
      <figcaption className="x-small x-muted">{title}</figcaption>
    </figure>
  );
}

function CodeMap({ level, title, onHover, outline = null }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const codes = decodeBytes(level.codes);
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    const s = level.size;
    for (let i = 0; i < codes.length; i += 1) {
      if (!codes[i]) continue;
      ctx.fillStyle = codes[i] === 2 ? GROWTH : codes[i] === 3 ? LOSS : QUIET;
      const x = 1 + (i % level.w) * s;
      const y = 1 + Math.floor(i / level.w) * s;
      // A gap of the page's colour between blocks, so neighbours stay two blocks.
      const gapPx = s >= 4 ? 1 : 0;
      ctx.fillRect(x, y, s - gapPx, s - gapPx);
    }
    strokeOutline(ctx, outline);
  }, [level, outline]);
  return (
    <figure style={{ margin: 0 }}>
      <canvas ref={ref} width={CANVAS_PX} height={CANVAS_PX} style={{ width: "100%", maxWidth: "320px", aspectRatio: "1", background: HATCH, border: "1px solid var(--line)", borderRadius: 4 }} onMouseMove={(e) => onHover?.(pointer(e))} onMouseLeave={() => onHover?.(null)} role="img" aria-label={title} />
      <figcaption className="x-small x-muted">{title}</figcaption>
    </figure>
  );
}

function GrowthFigure({ data, side }) {
  const [hover, setHover] = useState(null);
  const w = wordsFor(data.settings.gain);
  const level = data.result.levels.find((L) => L.size === side);
  const at = blockAt(hover, side);
  const hit = at && data.result.blocks.find((b) => b.size === side && b.row === at.row && b.col === at.col);
  const outline = useMemo(() => outlineOf(data), [data]);
  const code = at && at.row >= 0 && at.col >= 0 && at.row < level.h && at.col < level.w ? decodeBytes(level.codes)[at.row * level.w + at.col] : null;
  return (
    <section aria-label="Greenness of the two captures">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", maxWidth: "1020px" }}>
        <IndexMap values={data.before.greenness} title={`greenness before · ${data.before.time.slice(0, 10)}`} onHover={setHover} outline={outline} />
        <IndexMap values={data.after.greenness} title={`greenness after · ${data.after.time.slice(0, 10)}`} onHover={setHover} outline={outline} />
        <CodeMap level={level} title={`certified at ${side * 10} m`} onHover={setHover} outline={outline} />
      </div>
      <div className="x-legend" aria-label="legend">
        <span>
          <i style={{ background: `linear-gradient(90deg, rgb(${LOW}), rgb(${HIGH}))`, width: "3rem" }} />
          index {INDEX_RANGE[0]} to {INDEX_RANGE[1]}
        </span>
        <span>
          <i style={{ background: GROWTH }} />
          {w.up}, certified
        </span>
        <span>
          <i style={{ background: LOSS }} />
          {w.down}, certified
        </span>
        <span>
          <i style={{ background: QUIET }} />
          tested, within what the declared differences allow
        </span>
        <span>
          <i style={{ background: HATCH }} />
          not read or not tested
        </span>
      </div>
      <p className="x-small x-muted" style={{ minHeight: "1.4em" }}>
        {hit
          ? `${side * 10} m block, row ${hit.row + 1}, column ${hit.col + 1}: ${hit.kind === "growth" ? w.up : w.down}; the index went from ${fmt(hit.before)} to ${fmt(hit.after)}, and the declared differences allow ${fmt(hit.lo)}–${fmt(hit.hi)}`
          : code === 1
            ? `${side * 10} m block, row ${at.row + 1}, column ${at.col + 1}: tested; the index stayed within what the declared differences allow`
            : code === 0
              ? `${side * 10} m block, row ${at.row + 1}, column ${at.col + 1}: not tested (a pixel in it is not read)`
              : "Point at a block for what was certified there."}
      </p>
    </section>
  );
}

function BandsTable({ result }) {
  return (
    <section style={{ marginTop: "1.2rem" }} aria-label="By block side">
      <h2 className="x-h2">By block side</h2>
      <div className="x-scroll">
        <table className="x-table" style={{ maxWidth: "880px" }}>
          <thead>
            <tr>
              <th className="x-num">side</th>
              <th className="x-num">tested</th>
              <th className="x-num">certified</th>
              <th className="x-num">Δ min, blue</th>
              <th className="x-num">green</th>
              <th className="x-num">red</th>
              <th className="x-num">near-infrared</th>
            </tr>
          </thead>
          <tbody>
            {result.levels.map((L) => (
              <tr key={L.size}>
                <td className="x-num">{L.metres} m</td>
                <td className="x-num">{L.tested.toLocaleString("en")}</td>
                <td className="x-num">{L.certified.toLocaleString("en")}</td>
                {["blue", "green", "red", "nir"].map((b) => (
                  <td key={b} className="x-num" title={`${b}: shift ${fmt(L.bands[b].registration, 4)}, tolerance ${fmt(L.bands[b].tolerance, 4)}, noise ${fmt(L.bands[b].noise, 4)}`}>
                    {fmt(L.bands[b].delta_min, 4)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="x-small x-muted" style={{ maxWidth: "52rem" }}>
        Δ min is the smallest change in a block&apos;s reflectance that is certified at least half the time: the width the shift and the tolerance give the interval, plus k·σ. Median over the blocks tested.
        It is a lower bound, for a change that keeps to one block. Point at a value for its three parts.
      </p>
    </section>
  );
}

function GrowthTable({ result, gain }) {
  return (
    <section style={{ marginTop: "1.2rem" }} aria-label="By block side">
      <h2 className="x-h2">By block side</h2>
      <div className="x-scroll">
        <table className="x-table" style={{ maxWidth: "720px" }}>
          <thead>
            <tr>
              <th className="x-num">side</th>
              <th className="x-num">tested</th>
              <th className="x-num">{wordsFor(gain).up}</th>
              <th className="x-num">{wordsFor(gain).down}</th>
              <th className="x-num">allowed width</th>
            </tr>
          </thead>
          <tbody>
            {result.levels.map((L) => (
              <tr key={L.size}>
                <td className="x-num">{L.metres} m</td>
                <td className="x-num">{L.tested.toLocaleString("en")}</td>
                <td className="x-num">{L.growth.toLocaleString("en")}</td>
                <td className="x-num">{L.loss.toLocaleString("en")}</td>
                <td className="x-num">{fmt(L.width)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="x-small x-muted" style={{ maxWidth: "52rem" }}>
        The allowed width is how far a block&apos;s index may move with nothing on the ground changed, the median over blocks tested: a change in greenness smaller than it cannot be certified at that side.
      </p>
    </section>
  );
}

/** The certified blocks, the largest first, each with where it is. */
function BlockList({ data, growthMode }) {
  const top = data.result.blocks.slice(0, 12);
  if (!top.length) return <p className="x-muted" style={{ marginTop: "1rem" }}>No block was certified at any side.</p>;
  const zone = zoneOf(data.window.epsg);
  const [oe, on] = data.window.origin;
  const where = (b) => {
    const e = oe + (data.window.x0 + 1 + (b.col + 0.5) * b.size) * data.pixel_m;
    const n = on - (data.window.y0 + 1 + (b.row + 0.5) * b.size) * data.pixel_m;
    const p = fromUtm(e, n, zone);
    return `${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`;
  };
  return (
    <section style={{ marginTop: "1.2rem" }} aria-label="Certified blocks">
      <h2 className="x-h2">Certified blocks, the largest first</h2>
      <div className="x-scroll">
        <table className="x-table" style={{ maxWidth: "980px" }}>
          <thead>
            <tr>
              <th className="x-num">side</th>
              <th>centre</th>
              {growthMode ? <th>what</th> : <th>bands</th>}
              <th className="x-num">{growthMode ? "index before" : "after"}</th>
              <th className="x-num">{growthMode ? "index after" : "allowed"}</th>
              <th className="x-num">{growthMode ? "allowed" : "beyond, in σ"}</th>
            </tr>
          </thead>
          <tbody>
            {top.map((b) => (
              <tr key={`${b.size}-${b.row}-${b.col}`}>
                <td className="x-num">{b.size * 10} m</td>
                <td>{where(b)}</td>
                {growthMode ? <td>{b.kind === "growth" ? wordsFor(data.settings.gain).up : wordsFor(data.settings.gain).down}</td> : <td>{b.bands.join(", ")}</td>}
                <td className="x-num">{growthMode ? fmt(b.before) : fmt(b.after, 4)}</td>
                <td className="x-num">{growthMode ? fmt(b.after) : `${fmt(b.lo, 4)}–${fmt(b.hi, 4)}`}</td>
                <td className="x-num">{growthMode ? `${fmt(b.lo)}–${fmt(b.hi)}` : b.z}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.result.blocks_total > top.length && <p className="x-small x-muted">{data.result.blocks_total.toLocaleString("en")} certified in all; the {top.length} largest listed.</p>}
    </section>
  );
}

