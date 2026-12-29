import { Canvas } from "@react-three/fiber";
import { useMemo, useState } from "react";

import { num } from "@/components/ext/answers";
import { Controls, Label, Pin, Redraw, useTheme } from "@/components/scene/kit";
import Boxes from "@/components/terrain/Boxes";
import { floorMetres, sceneOf, summaryOf } from "@/lib/gdt/record";
import { STATUS_COLORS, aspectOf, describe, drawingOf, hex } from "@/lib/gdt/scene";

/**
 * The terrain extension's record of the profile's ground, drawn by the extension's rules.
 *
 * # ⭐ What a reader is looking at
 *
 * One box for one cell of the elevation model. A box is solid up to the lowest height the
 * reading leaves and translucent from there to the highest: the translucent part is what is
 * not known. Nothing is drawn between cells. The rules are `lib/gdt/scene.js`, ported from the
 * extension's own interface; this component only turns its boxes into a picture and puts the
 * profile's pin on the cell the place falls in.
 *
 * # ⚠️ Heights are not to scale, and the caption says by how much
 *
 * The extension draws the tallest box at three tenths of the grid's side, whatever the relief
 * is. Around Skukuza that is some sixteen times the true scale. The factor is computed from
 * the cell's size on the ground and printed under the drawing, so the picture is not read as
 * the slope of the land.
 *
 * Props: `terrain`, the compact record (`lib/gdt/record.js:compact`); `place`, the profile's.
 */

/** Scene units the wider side of the grid is drawn across. */
const SIDE = 10;

/** Heights on a dark page: dim for low, light for high. One hue, as the extension uses. */
const RAMP = ["#1b4f93", "#1b64be", "#257de0", "#519ced", "#84b9f3", "#d3e6fb"].map(hex);

const MODES = [
  ["band", "height"],
  ["status", "status"],
  ["drainage", "drainage"],
];

const NO_LAYERS = Object.freeze([]);
// More layers than this are offered in a list, not as buttons.
const MANY = 5;

const GROUND_WORD = { index: "measured", icon: "computed or filled in", symbol: "declared" };

const UNREAD = hex("#5a5a5a");

/** A layer's colour as the three numbers a box takes: `#rrggbb` or `rgb(r, g, b)`. */
function rgbOf(css) {
  const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(css);
  return m ? [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255] : hex(css);
}

/**
 * `layers` lets something read on the same cells be drawn on them: a satellite capture, a
 * prediction, the cells a prediction missed. A layer is `{id, label, level, colorOf(cell),
 * sayOf(cell), legend: [{color, text}]}`; `colorOf` gives a CSS colour or `null` for a cell
 * the layer has nothing for, which is drawn grey. The boxes keep the terrain's heights: a
 * layer changes what a box is coloured by and nothing else.
 */
export default function TerrainCells({ terrain, place, layers = NO_LAYERS, initial = null, layersLabel = "also" }) {
  const theme = useTheme();
  const scene = useMemo(() => sceneOf(terrain), [terrain]);
  const summary = useMemo(() => summaryOf(terrain), [terrain]);
  const surface = scene.surfaces[0];
  const [levelAt, setLevelAt] = useState(initial?.level ?? scene.show?.level ?? 0);
  const [mode, setMode] = useState(initial?.mode ?? scene.show?.mode ?? "band");
  const layer = layers.find((l) => l.id === mode) ?? null;
  const choose = (l) => {
    setMode(l.id);
    setLevelAt(l.level);
    setPicked(null);
    setTip(null);
  };
  const [relief, setRelief] = useState(1);
  const [tip, setTip] = useState(null);
  const [picked, setPicked] = useState(null);

  const aspect = useMemo(() => aspectOf(scene), [scene]);
  const level = surface.levels[Math.min(levelAt, surface.levels.length - 1)];
  const drawing = useMemo(
    () => drawingOf(scene, { surface: surface.name, level: Math.min(levelAt, surface.levels.length - 1), mode: layer ? "band" : mode, exaggeration: relief, aspect, ramp: RAMP }),
    [scene, surface, levelAt, mode, layer, relief, aspect]
  );

  const metres = floorMetres(scene.floor);
  const s = SIDE / Math.max(drawing.width, drawing.depth);
  const placed = useMemo(() => {
    const at = (box) => ({
      x: (box.x + box.w / 2 - drawing.width / 2) * s,
      y: ((box.y0 + box.y1) / 2) * s,
      z: (box.z + box.d / 2 - drawing.depth / 2) * s,
      w: box.w * s,
      h: (box.y1 - box.y0) * s,
      d: box.d * s,
      color: box.color,
    });
    const painted = (box) => {
      const css = layer.colorOf(box.cell);
      return { ...at(box), color: css ? rgbOf(css) : UNREAD };
    };
    const own = layer && layer.level === Math.min(levelAt, surface.levels.length - 1);
    return { solid: drawing.solid.map(own ? painted : at), band: drawing.band.map(own ? painted : at), outline: drawing.outline.map(at), marks: own ? [] : drawing.marks.map(at) };
  }, [drawing, s, layer, levelAt, surface]);

  // Where the profile's place falls on the grid, and how high its cell stands in the drawing.
  const pin = useMemo(() => {
    const geo = scene.georeference;
    if (!geo?.geographic || !place) return null;
    const shift = geo.pixel_is_point ? 0.5 : 0;
    const col = (place.longitude - Number(geo.west)) / Number(geo.step_across) + shift;
    const row = (Number(geo.north) - place.latitude) / Number(geo.step_down) + shift;
    if (!(col >= 0 && col <= scene.grid.cols && row >= 0 && row <= scene.grid.rows)) return null;
    const cell = level.cells.find((c) => c.row === Math.floor(row / level.span) && c.col === Math.floor(col / level.span));
    const box = cell && drawing.solid.find((b) => b.cell === level.cells.indexOf(cell));
    const bandBox = cell && drawing.band.find((b) => b.cell === level.cells.indexOf(cell));
    return { x: (col * aspect - drawing.width / 2) * s, y: (bandBox?.y1 ?? box?.y1 ?? 0) * s, z: (row - drawing.depth / 2) * s };
  }, [scene, place, level, drawing, aspect, s]);

  // How much taller than to scale the drawing is: a unit across is one cell's depth on the ground.
  const factor =
    summary.cell_m && metres && drawing.top > drawing.base
      ? (drawing.height * summary.cell_m.down) / ((drawing.top - drawing.base) * metres)
      : null;

  const inMetres = (cell) => {
    if (!cell.interval || !metres) return "";
    const [lo, hi] = [(cell.interval[0] / cell.cells) * metres, (cell.interval[1] / cell.cells) * metres];
    return ` That is ${num(lo)} to ${num(hi)} m${cell.cells > 1 ? " as a mean" : ""}.`;
  };
  const sayGround = (cell) => `${describe(cell, surface.unit)}.${inMetres(cell)}${cell.ground ? ` Its height was ${GROUND_WORD[cell.ground] ?? cell.ground}.` : ""}`;
  const say = (cell) => {
    const more = layer && layer.level === Math.min(levelAt, surface.levels.length - 1) ? layer.sayOf(level.cells.indexOf(cell)) : null;
    return more ? `${more} ${sayGround(cell)}` : sayGround(cell);
  };

  const hover = (list) => (index, event) => {
    const cell = index >= 0 ? level.cells[list[index]?.cell] : null;
    if (!cell || !event) return setTip(null);
    setTip({ text: say(cell), x: event.nativeEvent.offsetX, y: event.nativeEvent.offsetY });
  };
  const pick = (list) => (index) => setPicked(index >= 0 ? list[index]?.cell ?? null : null);
  const pickedCell = picked != null ? level.cells[picked] : null;

  const camera = Math.max(drawing.width, drawing.depth) * s;

  return (
    <div>
      <div className="x-actions">
        <label className="x-toggle">
          cells
          <select className="x-in" value={Math.min(levelAt, surface.levels.length - 1)} onChange={(e) => { setLevelAt(Number(e.target.value)); setPicked(null); setTip(null); }} style={{ width: "auto" }}>
            {surface.levels.map((l, i) => (
              <option key={i} value={i}>
                {l.rows} × {l.cols}{i === 0 ? " as read" : `, each the sum of ${l.span} × ${l.span}`}
              </option>
            ))}
          </select>
        </label>
        <span className="x-seg" role="group" aria-label="What a box is coloured by">
          {MODES.map(([key, label]) => (
            <button key={key} type="button" className={`x-btn ${mode === key ? "on" : ""}`} aria-pressed={mode === key} onClick={() => setMode(key)}>
              {label}
            </button>
          ))}
          {layers.length <= MANY &&
            layers.map((l) => (
              <button key={l.id} type="button" className={`x-btn ${mode === l.id ? "on" : ""}`} aria-pressed={mode === l.id} onClick={() => choose(l)}>
                {l.label}
              </button>
            ))}
        </span>
        {layers.length > MANY && (
          <label className="x-toggle">
            {layersLabel}
            <select
              className="x-in"
              style={{ width: "auto" }}
              value={layer ? layer.id : ""}
              onChange={(e) => {
                const l = layers.find((x) => x.id === e.target.value);
                if (l) choose(l);
                else setMode("band");
              }}
            >
              <option value="">none</option>
              {layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="x-seg" role="group" aria-label="How tall the relief is drawn">
          {[0.5, 1, 2].map((f) => (
            <button key={f} type="button" className={`x-btn ${relief === f ? "on" : ""}`} aria-pressed={relief === f} onClick={() => setRelief(f)}>
              relief {f}×
            </button>
          ))}
        </span>
      </div>

      <div className="x-scene" data-terrain={`${level.rows}x${level.cols}`} onPointerLeave={() => setTip(null)}>
        <Canvas
          frameloop="demand"
          dpr={[1, 2]}
          camera={{ position: [0, camera * 0.95, camera * 1.85], fov: 38, near: 0.1, far: 300 }}
          gl={{ antialias: true, preserveDrawingBuffer: true }}
          aria-label={`Surface ${surface.name}: ${level.rows} rows by ${level.cols} columns. ${drawing.known} cells known, ${drawing.open} with nothing read, ${drawing.contested} in a contest.`}
        >
          <color attach="background" args={[theme.paper]} />
          <ambientLight intensity={0.8} />
          <directionalLight position={[-6, 9, 4]} intensity={1.2} />
          <Controls />
          <Redraw when={[theme, placed, pin, picked]} />
          <Boxes boxes={placed.solid} onHover={hover(drawing.solid)} onPick={pick(drawing.solid)} />
          <Boxes boxes={placed.band} opacity={0.3} onHover={hover(drawing.band)} onPick={pick(drawing.band)} />
          <Boxes boxes={placed.outline} lit={false} opacity={0.6} onHover={hover(drawing.outline)} onPick={pick(drawing.outline)} />
          <Boxes boxes={placed.marks} lit={false} />
          {pin && (
            <group position={[pin.x, pin.y, pin.z]}>
              <Pin theme={theme} />
            </group>
          )}
          <Label text="N" position={[0, 0.25, (-drawing.depth / 2) * s - 0.35]} color={theme.muted} size={0.5} />
        </Canvas>
        {tip && (
          <span className="x-scene-tip" style={{ left: Math.min(tip.x + 14, 9999), top: tip.y + 14 }}>
            {tip.text}
          </span>
        )}
        <span className="x-scene-note">drag to turn · scroll or pinch to zoom · N is north · point at a box for its cell</span>
      </div>

      {layer && (
        <div className="x-legend" data-layer={layer.id}>
          {layer.legend.map((e) => (
            <span key={e.text}><i style={{ background: e.color }} />{e.text}</span>
          ))}
          <span><i style={{ background: "#5a5a5a" }} />nothing for this cell</span>
          {layer.level !== Math.min(levelAt, surface.levels.length - 1) && <span>shown on the {surface.levels[layer.level].rows} × {surface.levels[layer.level].cols} cells only</span>}
        </div>
      )}

      <div className="x-legend">
        {mode === "band" && (
          <span>
            {num(drawing.lowest * (metres ?? 1))}
            <i style={{ width: "5rem", marginLeft: "0.35rem", background: `linear-gradient(90deg, ${RAMP.map((c) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`).join(",")})` }} />
            {num(drawing.top * (metres ?? 1))} {metres ? "m" : surface.unit}: a box is coloured by the lowest height left of its cell
          </span>
        )}
        {mode === "status" &&
          ["read", "derived", "assumed"].map((status) => (
            <span key={status}>
              <i style={{ background: STATUS_COLORS[status] }} />
              {status}
            </span>
          ))}
        {mode === "drainage" && (
          <>
            <span><i style={{ background: "#257de0" }} />drains to one neighbour ({level.cells.filter((c) => c.drain?.verdict === "receiver").length})</span>
            <span><i style={{ background: "#6a4ce2" }} />a pit ({level.cells.filter((c) => c.drain?.verdict === "pit").length})</span>
            <span><i style={{ background: "#9a9a9a" }} />not settled, or on the edge</span>
          </>
        )}
        <span><i style={{ background: "#9a9a9a", opacity: 0.4 }} />translucent: between the lowest and the highest height left</span>
        {drawing.open > 0 && <span><i style={{ border: "1px solid #9a9a9a" }} />outline: nothing read ({drawing.open})</span>}
        {drawing.contested > 0 && <span><i style={{ border: `1px solid ${STATUS_COLORS.contested}` }} />outline: part of a contest ({drawing.contested})</span>}
      </div>

      <p className="x-muted x-small" style={{ marginTop: 0 }}>
        A box is one cell, and nothing is drawn between cells: no slope and no smoothing.{" "}
        {factor ? (
          <strong>Heights are drawn at about {num(factor)}× their true scale.</strong>
        ) : (
          "The relief is drawn at a share of the grid's side, not to scale."
        )}{" "}
        {summary.cell_m && (
          <>
            A cell is {num(summary.cell_m.across)} m across and {num(summary.cell_m.down)} m down, and is drawn that shape.{" "}
          </>
        )}
        {pin ? "The pin is the profile's place." : ""}
      </p>

      {pickedCell && (
        <div className="x-result" style={{ marginTop: "0.6rem" }} aria-live="polite">
          <h3 className="x-h2" style={{ marginTop: 0 }}>{pickedCell.term}</h3>
          <p style={{ margin: 0 }}>{say(pickedCell)}</p>
          <p className="x-muted x-small" style={{ margin: "0.3rem 0 0" }}>
            {pickedCell.cells > 1
              ? "A coarse cell has no reading of its own: its count is the exact sum of the cells inside it."
              : pickedCell.declared
                ? `Before it was read, the script declared it to lie between ${pickedCell.declared[0]} and ${pickedCell.declared[1]} ${surface.unit}.`
                : ""}
          </p>
        </div>
      )}

      {level.cells.length <= 1024 ? (
        <details className="x-details" style={{ marginTop: "0.6rem" }}>
          <summary>The {level.cells.length} cells of this level as a table</summary>
          <div style={{ overflowX: "auto" }}>
            <table className="x-table">
              <thead>
                <tr>
                  <th className="x-num">row</th>
                  <th className="x-num">column</th>
                  <th>term</th>
                  <th className="x-num">counts ({surface.unit})</th>
                  <th>status</th>
                  <th>drains</th>
                </tr>
              </thead>
              <tbody>
                {level.cells.map((cell) => (
                  <tr key={cell.term}>
                    <td className="x-num">{cell.row}</td>
                    <td className="x-num">{cell.col}</td>
                    <td>{cell.term}</td>
                    <td className="x-num">{cell.interval ? `${cell.interval[0]} to ${cell.interval[1]}` : "none"}</td>
                    <td>{cell.status}</td>
                    <td>{cell.drain ? (cell.drain.verdict === "receiver" ? cell.drain.to : cell.drain.verdict) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : (
        <p className="x-muted x-small">The {level.cells.length.toLocaleString("en")} cells of this level are too many for a table here; a coarser level has one.</p>
      )}
    </div>
  );
}
