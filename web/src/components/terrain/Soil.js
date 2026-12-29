import { useEffect, useMemo, useState } from "react";

import { placeParam } from "@/lib/profile/store";
import { LEVEL } from "@/lib/s2/cells";
import { SIGMAS, textureOf, unpackFloats } from "@/lib/soil/soil";

/**
 * What lies below the surface of the profile's ground, as two soil maps give it.
 *
 * # ⭐ Terrain is the ground as a body, not only its shape
 *
 * The elevation model says how high each cell stands. What a cell can grow, hold and drain
 * is decided under it: how much sand and clay, how acid, how much carbon, how deep to rock.
 * So the Terrain page carries both: the cells at their heights, and the soil in and under
 * them.
 *
 * - `soilLayers` turns the 30 m maps, summed into the terrain's cells, into layers the cell
 *   drawing can be coloured by (`TerrainCells`).
 * - `SoilBelow` sets out the column at the place down to two metres, the place's own cell,
 *   and what was not read and why.
 *
 * # ⚠️ Predicted, and said so everywhere
 *
 * Neither map is a measurement of this ground (`lib/soil/soil.js`). Every number here is
 * shown with the map's own interval, and the page says once, plainly, that no sample was
 * taken in these cells.
 */

const POLL_MS = 20000;
const POLL_TIMES = 12;

async function getJson(url) {
  const r = await fetch(url);
  const body = await r.json();
  if (!body.ok) throw new Error(body.note ?? body.reason ?? `the server answered ${r.status}`);
  return body.data;
}

/** The soil of a place: `{cells, column}`, each `{status: "loading" | "ready" | "none", data?, why?}`. */
export function useSoil(place) {
  const at = placeParam(place);
  const [cells, setCells] = useState({ status: "loading" });
  const [column, setColumn] = useState({ status: "loading" });

  useEffect(() => {
    let gone = false;
    setCells({ status: "loading" });
    getJson(`/api/sources/isdasoil?at=${at}`)
      .then((data) => !gone && setCells({ status: "ready", data }))
      .catch((e) => !gone && setCells({ status: "none", why: String(e.message ?? e) }));
    return () => {
      gone = true;
    };
  }, [at]);

  useEffect(() => {
    let gone = false;
    let timer = null;
    let asked = 0;
    setColumn({ status: "loading" });
    const ask = () => {
      asked += 1;
      getJson(`/api/sources/soilgrids?at=${at}`)
        .then((data) => {
          if (gone) return;
          setColumn({ status: "ready", data });
          // The service is slow: the server reads the column in parts and says how many are still out.
          if (data.pending > 0 && asked < POLL_TIMES) timer = setTimeout(ask, POLL_MS);
        })
        .catch((e) => !gone && setColumn({ status: "none", why: String(e.message ?? e) }));
    };
    ask();
    return () => {
      gone = true;
      if (timer) clearTimeout(timer);
    };
  }, [at]);

  return { cells, column };
}

const SOIL_STOPS = [
  [245, 232, 200],
  [214, 176, 112],
  [150, 98, 50],
  [78, 44, 20],
];

function ramp(share) {
  const x = Math.max(0, Math.min(1, share)) * (SOIL_STOPS.length - 1);
  const i = Math.min(SOIL_STOPS.length - 2, Math.floor(x));
  const f = x - i;
  return `rgb(${SOIL_STOPS[i].map((c, k) => Math.round(c + f * (SOIL_STOPS[i + 1][k] - c))).join(", ")})`;
}

const fmt = (v, digits) => (v == null || Number.isNaN(v) ? "—" : v.toFixed(digits));
const unitText = (unit) => (unit ? ` ${unit === "g/cc" ? "g/cm³" : unit}` : "");

/** The soil maps as layers for the cell drawing: one for each property and depth that was read. */
export function soilLayers(data) {
  if (!data) return [];
  const layers = [];
  for (const p of data.properties) {
    if (p.why) continue;
    for (const d of p.depths) {
      const value = unpackFloats(d.value);
      const low = unpackFloats(d.low);
      const high = unpackFloats(d.high);
      let lo = Infinity;
      let hi = -Infinity;
      for (const v of value) {
        if (Number.isNaN(v)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (lo === Infinity) continue;
      const span = hi - lo || 1;
      const depth = `${d.top} to ${d.bottom} cm`;
      const u = unitText(p.unit);
      layers.push({
        id: `soil-${p.id}-${d.top}`,
        label: `${p.label}, ${depth}`,
        level: LEVEL,
        legend: [0, 0.5, 1].map((s) => ({ color: ramp(s), text: `${fmt(lo + s * span, p.digits)}${s === 1 ? u : ""}` })),
        colorOf: (c) => (Number.isNaN(value[c]) ? null : ramp((value[c] - lo) / span)),
        sayOf: (c) =>
          Number.isNaN(value[c])
            ? `${p.label}, ${depth}: not read for this cell.`
            : `${p.label}, ${depth}: ${fmt(value[c], p.digits)}${u} (${fmt(low[c], p.digits)} to ${fmt(high[c], p.digits)}), predicted by the map and not measured here.`,
      });
    }
  }
  return layers;
}

const COLUMN_LABEL = {
  phh2o: ["pH (in water)", 1],
  soc: ["Organic carbon", 1],
  nitrogen: ["Nitrogen", 2],
  bdod: ["Bulk density", 2],
  cec: ["Cation exchange capacity", 1],
  cfvo: ["Coarse fragments", 0],
};
const TEXTURE_COLOR = { sand: "#d9c188", silt: "#a89a82", clay: "#8a4f33" };

export function SoilBelow({ soil }) {
  const { cells, column } = soil;
  const col = column.status === "ready" ? column.data : null;
  const cel = cells.status === "ready" ? cells.data : null;

  const strata = useMemo(() => {
    if (!col) return [];
    const by = Object.fromEntries(col.column.map((p) => [p.property, p]));
    const depths = (by.clay ?? by.sand ?? by.phh2o ?? col.column[0])?.depths ?? [];
    return depths.map((d) => {
      const at = (id) => by[id]?.depths.find((x) => x.top === d.top) ?? null;
      const sand = at("sand")?.mid;
      const silt = at("silt")?.mid;
      const clay = at("clay")?.mid;
      return { top: d.top, bottom: d.bottom, sand, silt, clay, texture: sand != null && silt != null && clay != null ? textureOf(sand, silt, clay) : null, at };
    });
  }, [col]);

  const own = useMemo(() => {
    if (!cel || cel.place_cell < 0) return [];
    return cel.properties.map((p) => {
      if (p.why) return p;
      return {
        ...p,
        depths: p.depths.map((d) => ({
          top: d.top,
          bottom: d.bottom,
          value: unpackFloats(d.value)[cel.place_cell],
          low: unpackFloats(d.low)[cel.place_cell],
          high: unpackFloats(d.high)[cel.place_cell],
        })),
      };
    });
  }, [cel]);
  const bedrock = own.find((p) => p.id === "bedrock_depth" && !p.why)?.depths[0];
  const read = own.filter((p) => !p.why);
  const unread = own.filter((p) => p.why);
  const units = col ? Object.fromEntries(col.column.map((p) => [p.property, p.unit])) : {};
  const shown = Object.keys(COLUMN_LABEL).filter((id) => col?.column.some((p) => p.property === id && p.depths.length));

  return (
    <section style={{ marginTop: "1.6rem" }} data-view="soil">
      <h2 className="x-h2">Below the surface</h2>
      <p className="x-method">
        What the ground is made of, in and under the cells above. <strong>None of it was measured here.</strong> Both maps are predictions: a model trained on soil samples
        taken elsewhere, carried to this ground by what satellites and the terrain show of it. Each number comes with the map&apos;s own statement of how far off it may
        be, in brackets. Choose a soil property above the drawing to colour the cells by it.
      </p>

      <h3 className="x-h2" style={{ fontSize: "1rem" }}>The column at the place, to two metres</h3>
      {column.status === "loading" && <p className="x-muted">Asking the soil service for the column…</p>}
      {column.status === "none" && <p className="x-muted">The column could not be read: {column.why}</p>}
      {col && (
        <>
          {col.pending > 0 && (
            <p className="x-muted" aria-live="polite">
              The soil service is slow: {col.parts - col.pending} of {col.parts} parts of the column are in, and the server is reading the rest. This page asks again by itself.
            </p>
          )}
          {col.failed?.length > 0 && <p className="x-muted">A part of the column could not be read ({col.failed[0]}); it is tried again in a few minutes.</p>}
          {strata.length > 0 && (
            <div className="x-scroll">
              <table className="x-table" data-soil="column">
                <thead>
                  <tr>
                    <th>depth</th>
                    <th style={{ minWidth: "9rem" }}>sand · silt · clay</th>
                    <th>texture</th>
                    {shown.map((id) => (
                      <th key={id} className="x-num">
                        {COLUMN_LABEL[id][0]}
                        {units[id] && units[id] !== "-" ? ` (${units[id]})` : ""}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {strata.map((s) => (
                    <tr key={s.top}>
                      <td style={{ whiteSpace: "nowrap" }}>{s.top} to {s.bottom} cm</td>
                      <td>
                        {s.texture ? (
                          <span className="x-strata" role="img" aria-label={`sand ${Math.round(s.sand)}%, silt ${Math.round(s.silt)}%, clay ${Math.round(s.clay)}%`} title={`sand ${Math.round(s.sand)}%, silt ${Math.round(s.silt)}%, clay ${Math.round(s.clay)}%`}>
                            <i style={{ width: `${s.sand}%`, background: TEXTURE_COLOR.sand }} />
                            <i style={{ width: `${s.silt}%`, background: TEXTURE_COLOR.silt }} />
                            <i style={{ width: `${s.clay}%`, background: TEXTURE_COLOR.clay }} />
                          </span>
                        ) : (
                          "—"
                        )}
                        {s.texture && <span className="x-muted x-small"> {Math.round(s.sand)} · {Math.round(s.silt)} · {Math.round(s.clay)}</span>}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{s.texture ?? "—"}</td>
                      {shown.map((id) => {
                        const d = s.at(id);
                        const digits = COLUMN_LABEL[id][1];
                        return (
                          <td key={id} className="x-num">
                            {d ? (
                              <>
                                {fmt(d.mid ?? d.mean, digits)} <span className="x-muted">({fmt(d.low, digits)} to {fmt(d.high, digits)})</span>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {bedrock && (
                    <tr>
                      <td style={{ whiteSpace: "nowrap" }}>bedrock</td>
                      <td colSpan={2 + shown.length}>
                        {bedrock.value >= 199
                          ? `at or below ${fmt(bedrock.value, 0)} cm, which is as deep as the 30 m map looks`
                          : `at about ${fmt(bedrock.value, 0)} cm (${fmt(bedrock.low, 0)} to ${fmt(bedrock.high, 0)})`}
                        , by the 30 m map for the place&apos;s cell
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <p className="x-muted x-small">
            <span className="x-legend" style={{ display: "inline-flex", margin: 0 }}>
              <span><i style={{ background: TEXTURE_COLOR.sand }} />sand</span>
              <span><i style={{ background: TEXTURE_COLOR.silt }} />silt</span>
              <span><i style={{ background: TEXTURE_COLOR.clay }} />clay</span>
            </span>{" "}
            The middle value of the map&apos;s prediction for the 250 m cell the place falls in, with its 5% and 95% values in brackets. Texture is the class the three
            shares fall in. SoilGrids 2.0, ISRIC World Soil Information, CC BY 4.0.
          </p>
        </>
      )}

      <h3 className="x-h2" style={{ fontSize: "1rem", marginTop: "1.2rem" }}>The place&apos;s own cell, from the 30 m maps</h3>
      {cells.status === "loading" && <p className="x-muted">Reading the soil maps for the cells…</p>}
      {cells.status === "none" && <p className="x-muted">The soil maps could not be read: {cells.why}</p>}
      {cel && (
        <>
          <div className="x-scroll">
            <table className="x-table" data-soil="cell">
              <thead>
                <tr>
                  <th>property</th>
                  <th className="x-num">0 to 20 cm</th>
                  <th className="x-num">20 to 50 cm</th>
                  <th>stored as</th>
                </tr>
              </thead>
              <tbody>
                {read.filter((p) => p.id !== "bedrock_depth").map((p) => {
                  const cell = (top) => {
                    const d = p.depths.find((x) => x.top === top);
                    return d ? (
                      <>
                        {fmt(d.value, p.digits)}
                        {unitText(p.unit)} <span className="x-muted">({fmt(d.low, p.digits)} to {fmt(d.high, p.digits)})</span>
                      </>
                    ) : (
                      "—"
                    );
                  };
                  return (
                    <tr key={p.id}>
                      <td>{p.label}</td>
                      <td className="x-num">{cell(0)}</td>
                      <td className="x-num">{cell(20)}</td>
                      <td className="x-mono x-small">{p.rule ?? "the value itself"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="x-muted x-small">
            Each of the {cel.grid.cells.toLocaleString("en")} cells is the mean of the 30 m pixels whose centres fall in it; the brackets are {SIGMAS} of the map&apos;s
            standard deviations either side, not narrowed by the averaging. &ldquo;Stored as&rdquo; is the rule the map&apos;s own record gives for turning its stored
            number back into a value; it is read from the record each time. iSDAsoil, CC BY 4.0 (Hengl and others, Scientific Reports 11, 6130, 2021).
          </p>
          {unread.length > 0 && (
            <div className="x-result" data-soil="unread">
              <h3 className="x-h2" style={{ marginTop: 0, fontSize: "1rem" }}>Not read</h3>
              <ul className="x-small" style={{ paddingLeft: "1.1rem", margin: 0 }}>
                {unread.map((p) => (
                  <li key={p.id}>
                    <strong>{p.label}</strong>: {p.why}.
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
