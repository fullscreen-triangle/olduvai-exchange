import { useMemo, useState } from "react";

import { BandsByCategory, XY } from "@/components/charts/cartesian";
import { Calendar, Heatmap } from "@/components/charts/matrix";
import { Hodograph, Rose } from "@/components/charts/polar";
import { SkewT, Tephigram } from "@/components/charts/thermo";
import { Contents, Group, Heading, Panel, Spectacular, useTable } from "@/components/science/section";
import { HEAT, SEQUENTIAL, WETNESS } from "@/lib/charts/scale";
import { SPEED_CLASSES, windRose } from "@/lib/science/surface";

/**
 * The air above the place and at its surface: a column of the air on the two diagrams a
 * sounding is read on, the winds up the column, the column through three days, the figures
 * the weather engine works out for the whole column, and at the surface the wind's
 * directions, the sun's radiation and the shape of the day.
 *
 * ⚠️ Every value here is a weather model's, not a balloon's and not a station's.
 */

const SPEED_COLORS = { "0.5–2": "#3f5f8a", "2–4": "#4c9a6a", "4–6": "#d9a441", "6–8": "#c2703f", "8–11": "#d0584a", "11+": "#ececee" };
const INDEX_NAMES = { precipitable_water: "water in the column (kg/m²)", freezing_level_height: "freezing level above the surface (m)", cape: "energy a rising parcel gains (J/kg)", lifted_index: "lifted index (K)" };

export default function Atmosphere({ tables }) {
  const sounding = useTable(tables, "sounding");
  const indices = useTable(tables, "indices");
  const hours = useTable(tables, "hours");
  const air = useTable(tables, "airNow");
  const tools = useTable(tables, "tools");

  return (
    <>
      <Contents items={[["column", "A column of air"], ["through", "The column through time"], ["figures", "Figures of the column"], ["wind", "Wind at the surface"], ["sun", "Sun and the day"], ["derived", "Derived quantities"]]} />
      <Heading id="column" lede="The air at pressure levels from the surface up, as a weather model carries it for the cell that holds the place. Levels the model prints below its own ground are left out.">
        A column of air
      </Heading>
      <Group table="sounding" state={sounding} tables={tables}>
        {(t) => <Column rows={t.rows} ctx={t.ctx} />}
      </Group>

      <Heading id="figures" lede="The weather engine's sounding tools, asked of the model's column: each answer is a band, or the engine's own sentence of refusal. The model's own figure, where it publishes one, is drawn beside it; the model does not say how it lifts its parcel, so the two need not agree.">
        Figures of the whole column
      </Heading>
      <Group table="indices" state={indices} tables={tables}>
        {(t) => (
          <>
            {Object.entries(INDEX_NAMES).map(([index, name]) => {
              const mine = t.rows.filter((r) => r.index === index);
              return (
                <Panel key={index} title={name} kind="band through time" n={[57, 56]} note="The band is the engine's; the dashed line is the weather model's own figure for the same hour.">
                  <XY id={`index-${index}`} rows={mine} layers={[{ type: "band", x: "hour", low: "low", high: "high", color: "#c2703f", opacity: 0.5 }, { type: "points", x: "hour", y: "high", color: "#c2703f", r: 2.4 }, { type: "line", x: "hour", y: "diagnosed", color: "#8a8a94", width: 1.2 }]} xLabel="hours from the first" yLabel={mine[0]?.unit ?? ""} />
                </Panel>
              );
            })}
          </>
        )}
      </Group>

      <Heading id="wind" lede="Hourly values at the surface for the last 92 days and the next 7, from a weather model.">
        Wind at the surface
      </Heading>
      <Group table="hours" state={hours} tables={tables}>
        {(t) => <Surface rows={t.rows} />}
      </Group>

      <Heading id="derived" lede="What the weather engine derives from an ensemble forecast's bands for the first hour, each quantity on its own scale; and which of its 45 tools can be asked with the bands held.">
        Derived quantities
      </Heading>
      <Group table="airNow" state={air} tables={tables}>
        {(t) => (
          <Panel title="Every quantity of the air, first hour" kind="bands" n={[159, 53, 54, 55, 62, 63, 64]} wide note="A bar from the lower to the upper end of each band, each row on the axis of its own unit, so read along a row. Forecast bands in white, derived in rust, stated in grey. Click a band for the tool, its method and its inputs.">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 22rem), 1fr))", gap: "0.2rem 1rem" }}>
              {t.rows.filter((r) => r.status === "band").map((r) => (
                <BandsByCategory key={r.record} id={`air-${r.quantity}`} rows={[r]} category="named" low="low" high="high" series="basis" showKey={false} xLabel="" colors={{ reading: "#ececee", derived: "#c2703f", stated: "#8a8a94" }} left={190} rowHeight={22} w={520} />
              ))}
            </div>
          </Panel>
        )}
      </Group>
      <Group table="tools" state={tools} tables={tables}>
        {(t) => (
          <Panel title="What leads to what in the weather engine" kind="layered graph" n={[167, 171, 180]} wide note="Each edge is an input a tool takes for an output it gives. Tools that wait for an input (a sounding's profile, a second observation) are in the bars beside the graph.">
            <Spectacular figure="toolGraph" rows={t.rows} title="The weather engine's tools" />
          </Panel>
        )}
      </Group>
    </>
  );
}

export function Column({ rows, ctx }) {
  const times = useMemo(() => [...new Set(rows.map((r) => r.time))], [rows]);
  const shown = useMemo(() => times.filter((_, i) => i % 6 === 0), [times]);
  const [picked, setPicked] = useState(null);
  const time = shown.includes(picked) ? picked : shown.find((t) => /T12:00/.test(t)) ?? shown[0];
  const made = useMemo(() => {
    const levels = rows.filter((r) => r.time === time).sort((a, b) => b.pressure - a.pressure);
    const air = levels.filter((l) => !l.below_ground);
    const hod = air.filter((l) => l.pressure >= 200).map((l) => ({ u: l.u, v: l.v, label: `${l.pressure}` }));
    const section = rows.filter((r) => !r.below_ground && r.pressure >= 200);
    const order = [...new Set(section.map((r) => r.pressure))].sort((a, b) => a - b).map(String);
    const cells = (field) => section.map((r) => ({ x: r.time.slice(5, 13).replace("T", " "), y: String(r.pressure), value: r[field], records: [r.record] }));
    const profile = ctx.profiles?.hours.find((h) => h.time === time) ?? null;
    return { levels, air, hod, order, cells, ground: profile?.surface?.pressure_hpa ?? null };
  }, [rows, time, ctx]);
  return (
    <>
      <div className="x-actions" role="group" aria-label="hour" style={{ gridColumn: "1 / -1", margin: 0 }}>
        <span className="x-muted x-small">the column at</span>
        <span className="x-seg">
          {shown.map((t) => (
            <button key={t} type="button" className={`x-btn ${t === time ? "on" : ""}`} onClick={() => setPicked(t)} aria-pressed={t === time}>
              {t.slice(5, 16).replace("T", " ")}
            </button>
          ))}
        </span>
      </div>
      <Panel title="Skew-T log-P" kind="skew-T" n={[43, 42]} note="Temperature (red) and dew point (blue) up the column. Pressure falls upward on a log scale and the isotherms lean to the right. The dashed line across is the model's pressure at the ground.">
        <SkewT id="skewt" levels={made.air} ground={made.ground} />
      </Panel>
      <Panel title="Tephigram" kind="tephigram" n={[44]} note="The same column on axes of temperature and potential temperature, turned 45°: isotherms and dry adiabats are straight and at right angles.">
        <Tephigram id="tephi" levels={made.air} ground={made.ground} />
      </Panel>
      <Panel title="Wind up the column" kind="hodograph" n={[45]} note="The wind at each pressure level as a point: east to the right, north up, the rings its speed. The line joins the levels from the lowest up, to 200 hPa; where it turns, the wind turns with height.">
        <Hodograph levels={made.hod} />
      </Panel>
      <Panel title="Temperature and dew point against height" kind="profile" n={[42, 56]} note="The same column with height up the page. Where the two lines close up, the air is near saturation.">
        <XY id="profile" rows={made.air.filter((l) => l.height <= 16000)} layers={[{ type: "line", x: "temperature", y: "height", by: "height", color: "#d0584a", width: 1.8 }, { type: "line", x: "dew_point", y: "height", by: "height", color: "#6f9bd1", width: 1.8 }]} xLabel="°C" yLabel="height (m)" h={340} />
      </Panel>
      <Panel title="How fast the air cools upward" kind="profile" n={[56]} note="Kelvin per kilometre to the next level up. About 9.8 is a dry adiabat: air cooling that fast is neutral to a dry parcel; a negative value is an inversion, the air warming upward.">
        <XY id="lapse" rows={made.air.filter((l) => l.lapse != null && l.height <= 16000)} layers={[{ type: "line", x: "lapse", y: "height", by: "height", color: "#d9a441", width: 1.8 }, { type: "points", x: "lapse", y: "height", color: "#d9a441", r: 2.4 }]} xLabel="cooling upward (K per km)" yLabel="height (m)" rules={[{ x: 9.8, label: "dry adiabat" }, { x: 0, label: "inversion below" }]} h={340} />
      </Panel>
      <Panel title="Potential temperature against height" kind="profile" n={[56]} note="The temperature the air would have if brought to 1000 hPa. Where it rises steeply with height the air is stable.">
        <XY id="theta" rows={made.air.filter((l) => l.height <= 16000)} layers={[{ type: "line", x: "potential_temperature", y: "height", by: "height", color: "#8a6fc7", width: 1.8 }]} xLabel="potential temperature (K)" yLabel="height (m)" h={340} />
      </Panel>

      <div id="through" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>The column through three days</h2>
      </div>
      <Panel title="Humidity, time by height" kind="time–height section" n={[50, 55]} wide note="An hour per column, a pressure level per row with the ground at the bottom, coloured by relative humidity. Moist layers show as bands that come and go.">
        <Heatmap id="section-humidity" cells={made.cells("humidity")} ys={made.order} ramp={WETNESS} domain={[0, 100]} label="relative humidity (%)" cell={12.4} rowHeight={11} left={48} xEvery={6} yEvery={2} w={1000} />
      </Panel>
      <Panel title="Wind speed, time by height" kind="time–height section" n={[50]} wide note="The same grid, coloured by wind speed: the jet aloft is at the top.">
        <Heatmap id="section-wind" cells={made.cells("wind_speed")} ys={made.order} ramp={SEQUENTIAL} label="wind speed (m/s)" cell={12.4} rowHeight={11} left={48} xEvery={6} yEvery={2} w={1000} />
      </Panel>
      <Panel title="Temperature, time by height" kind="time–height section" n={[50, 52]} wide note="The same grid, coloured by temperature.">
        <Heatmap id="section-temperature" cells={made.cells("temperature")} ys={made.order} ramp={HEAT} label="temperature (°C)" cell={12.4} rowHeight={11} left={48} xEvery={6} yEvery={2} w={1000} />
      </Panel>
    </>
  );
}

export function Surface({ rows }) {
  const made = useMemo(() => {
    const rose = windRose(rows);
    const bearings = [...new Set(rose.rows.map((c) => c.bearing))].sort((a, b) => a - b);
    const byCell = new Map();
    for (const r of rows) {
      if (!r.sector || r.speed_class === "calm") continue;
      const k = `${r.sector}|${r.speed_class}`;
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(r.record);
    }
    const sectors = bearings.map((b) => ({ bearing: b, parts: rose.rows.filter((c) => c.bearing === b && c.hours > 0).map((c) => ({ name: c.speed_class, value: c.hours, records: byCell.get(`${c.sector}|${c.speed_class}`) ?? null })) }));
    const dayHour = (field) => rows.filter((r) => Number.isFinite(r[field])).map((r) => ({ x: r.solar_date.slice(5), y: String(Math.floor(r.solar_hour)).padStart(2, "0"), value: r[field], records: [r.record] }));
    const dates = [...new Set(rows.map((r) => r.solar_date.slice(5)))];
    const hoursOfDay = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
    const days = new Map();
    for (const r of rows) {
      if (!Number.isFinite(r.shortwave)) continue;
      const d = days.get(r.solar_date) ?? { date: r.solar_date, sum: 0, n: 0 };
      d.sum += r.shortwave;
      d.n += 1;
      days.set(r.solar_date, d);
    }
    const recent = rows.slice(-24 * 14).map((r) => ({ ...r, t: (Date.parse(r.time) - Date.parse(rows[rows.length - 1].time)) / 86400000 }));
    const byHour = new Map();
    for (const r of rows) {
      const h = Math.floor(r.solar_hour);
      const b = byHour.get(h) ?? { record: `h${h}`, hour: h, t: 0, w: 0, s: 0, n: 0 };
      if (Number.isFinite(r.temperature) && Number.isFinite(r.wind_speed) && Number.isFinite(r.shortwave)) {
        b.t += r.temperature;
        b.w += r.wind_speed;
        b.s += r.shortwave;
        b.n += 1;
      }
      byHour.set(h, b);
    }
    const usualDay = [...byHour.values()].filter((b) => b.n).map((b) => ({ ...b, temperature: b.t / b.n, wind: b.w / b.n, shortwave: b.s / b.n })).sort((a, b) => a.hour - b.hour);
    return { rose, sectors, dayHour, dates, hoursOfDay, energy: [...days.values()].filter((d) => d.n === 24).map((d) => ({ date: d.date, value: Math.round((d.sum * 3600 * 24) / d.n / 1e5) / 10 })), recent, usualDay };
  }, [rows]);
  return (
    <>
      <Panel title="Where the wind blows from" kind="wind rose" n={[46]} note={`A wedge per sixteenth of the compass, as large as the hours the wind blew from there, split by speed (m/s). ${made.rose.calm} calm hours have no direction and are left out. Click a wedge to select its hours.`}>
        <Rose id="wind-rose" sectors={made.sectors} width={22.5} order={SPEED_CLASSES.filter((c) => c !== "calm")} colors={SPEED_COLORS} label="hours by the direction the wind blew from" unit=" h" />
      </Panel>
      <Panel title="Wind speed, day by hour" kind="heat map" n={[47, 66]} note="A column per day, a row per hour of the local solar day (midnight at the top). The afternoon wind shows as a band.">
        <Heatmap id="wind-day-hour" cells={made.dayHour("wind_speed")} xs={made.dates} ys={made.hoursOfDay} ramp={SEQUENTIAL} label="wind speed at 10 m (m/s)" cell={5.5} rowHeight={9} left={30} xEvery={14} yEvery={3} />
      </Panel>

      <div id="sun" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>Sun and the shape of the day</h2>
      </div>
      <Panel title="Sunlight reaching the ground, day by hour" kind="heat map" n={[59, 66]} wide note="The model's total (direct and diffuse) radiation on level ground, the mean over the hour before. Dark stripes in the day are cloud.">
        <Heatmap id="sun-day-hour" cells={made.dayHour("shortwave")} xs={made.dates} ys={made.hoursOfDay} ramp={HEAT} label="radiation on level ground (W/m²)" cell={9.4} rowHeight={11} left={30} xEvery={7} yEvery={3} w={1000} />
      </Panel>
      <Panel title="Direct and diffuse, the last two weeks and the week ahead" kind="stacked areas" n={[59]} wide note="Diffuse light (from the sky) under direct light (from the sun's disc). A cloudy day is nearly all diffuse.">
        <XY id="sun-recent" rows={made.recent} layers={[{ type: "area", x: "t", y: "shortwave", color: "#d9a441", opacity: 0.55 }, { type: "area", x: "t", y: "diffuse", color: "#6f9bd1", opacity: 0.75 }]} xLabel="days from the last hour read" yLabel="W/m²" zero w={1000} h={260} />
      </Panel>
      <Panel title="Energy from the sun, day by day" kind="calendar" n={[59, 249]} wide note="Each whole day's radiation on level ground, in megajoules per square metre.">
        <Calendar id="sun-calendar" days={made.energy} ramp={HEAT} label="MJ/m² in the day" />
      </Panel>
      <Panel title="Temperature, day by hour" kind="heat map" n={[66]} wide note="The shape of the day through three months: cool before dawn, warm in the afternoon.">
        <Heatmap id="temp-day-hour" cells={made.dayHour("temperature")} xs={made.dates} ys={made.hoursOfDay} ramp={HEAT} label="air temperature at 2 m (°C)" cell={9.4} rowHeight={11} left={30} xEvery={7} yEvery={3} w={1000} />
      </Panel>
      <Panel title="The usual day" kind="lines" n={[66]} note="The mean of each hour of the local solar day over every day read: temperature, and wind speed.">
        <XY id="usual-day" rows={made.usualDay} layers={[{ type: "line", x: "hour", y: "temperature", color: "#d0584a", width: 2 }, { type: "points", x: "hour", y: "temperature", color: "#d0584a", r: 2.6 }]} xLabel="hour of the local solar day" yLabel="mean air temperature (°C)" />
      </Panel>
      <Panel title="The usual day's wind" kind="lines" n={[66, 46]} note="The mean wind speed of each hour of the local solar day.">
        <XY id="usual-wind" rows={made.usualDay} layers={[{ type: "line", x: "hour", y: "wind", color: "#4c9a6a", width: 2 }, { type: "points", x: "hour", y: "wind", color: "#4c9a6a", r: 2.6 }]} xLabel="hour of the local solar day" yLabel="mean wind speed (m/s)" zero />
      </Panel>
    </>
  );
}
