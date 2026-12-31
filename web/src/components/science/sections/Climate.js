import { useMemo } from "react";

import { GroupedBars, XY } from "@/components/charts/cartesian";
import { BoxPlot, Densities, Ridges, Violin } from "@/components/charts/distribution";
import { Calendar, Heatmap } from "@/components/charts/matrix";
import { Parallel, ScatterMatrix } from "@/components/charts/structure";
import { Contents, Group, Heading, Panel, useTable } from "@/components/science/section";
import { DIVERGING, HEAT, SEQUENTIAL, WETNESS } from "@/lib/charts/scale";
import { wavelet } from "@/lib/charts/shape";
import { cellsBy, correlationCells } from "@/lib/science/derive";
import { MONTH_DOMAIN } from "@/lib/science/tables";

/**
 * The weather of the place through the years: temperature, rain and what the air could
 * take up, as series, as the year's shape, as spreads by month, as calendars and as the
 * relations between the day's numbers.
 *
 * Everything here is a reanalysis: a weather model pulled toward observations, read for the
 * cell the place falls in. No station at the place is read.
 */

const WET = { none: "#5a5a63", "under 1 mm": "#d9a441", "1 mm or more": "#6f9bd1" };
const PERIODS = [8, 16, 32, 64, 128, 256, 365, 512, 730, 1460];

export default function Climate({ tables }) {
  const weather = useTable(tables, "weather");
  const correlations = useTable(tables, "correlations");
  const spectrum = useTable(tables, "spectrum");

  return (
    <>
      <Contents items={[["temperature", "Temperature"], ["rain", "Rain"], ["relations", "Relations"], ["cycles", "Cycles"]]} />
      <Heading id="temperature" lede="Daily values of a weather archive since 1991, for the model's cell that holds the place.">
        Temperature
      </Heading>
      <Group table="weather" state={weather} tables={tables}>
        {(t) => <Weather rows={t.rows} />}
      </Group>

      <Heading id="relations" lede="How the day's numbers move together. A correlation is a number about two columns, not a cause.">
        Relations between the day&apos;s numbers
      </Heading>
      <Group table="correlations" state={correlations} tables={tables} facts={false}>
        {(t) => {
          const { names, cells } = correlationCells(t.rows);
          return (
            <Panel title="Correlation of each pair" kind="heat map" n={[208, 209]} note="Pearson's correlation over every day both were read; blue is opposite, red is together.">
              <Heatmap id="corr" cells={cells} xs={names} ys={names} ramp={DIVERGING} domain={[-1, 1]} print label="correlation" cell={62} left={150} />
            </Panel>
          );
        }}
      </Group>

      <Heading id="cycles" lede="How much of a series' swing lies at each period: over the whole record, and moment by moment.">
        Cycles
      </Heading>
      <Group table="spectrum" state={spectrum} tables={tables}>
        {(t) => (
          <Panel title="Variance at each number of cycles a year" kind="lines" n={[213]} wide note="Fourier terms of four daily series with no gaps. The year shows at one cycle a year, and its harmonics at two and three.">
            <XY id="spectrum" rows={t.rows.filter((r) => r.per_year <= 6)} layers={[{ type: "line", x: "per_year", y: "share", series: "series", width: 1.6 }]} xLabel="cycles a year" yLabel="share of the variance" w={1000} h={300} zero />
          </Panel>
        )}
      </Group>
    </>
  );
}

export function Weather({ rows }) {
  const made = useMemo(() => {
    const last = rows[rows.length - 1]?.date.slice(0, 4);
    const recent = rows.filter((r) => r.date >= `${Number(last) - 2}-01-01`);
    const monthly = new Map();
    for (const r of rows) {
      const k = r.date.slice(0, 7);
      if (!monthly.has(k)) monthly.set(k, { record: `month|${k}`, month: r.month, in_year: r.in_year, year: Number(k.slice(0, 4)) + (Number(k.slice(5)) - 0.5) / 12, rain: 0, et0: 0, n: 0, anomaly: 0, an: 0 });
      const m = monthly.get(k);
      if (Number.isFinite(r.rain)) m.rain += r.rain;
      if (Number.isFinite(r.et0)) m.et0 += r.et0;
      if (Number.isFinite(r.anomaly)) {
        m.anomaly += r.anomaly;
        m.an += 1;
      }
      m.n += 1;
    }
    const months = [...monthly.values()].map((m) => ({ ...m, rain: Math.round(m.rain * 10) / 10, et0: Math.round(m.et0 * 10) / 10, anomaly: m.an ? Math.round((m.anomaly / m.an) * 100) / 100 : null }));
    const rainYears = new Map();
    for (const r of rows) {
      if (!Number.isFinite(r.rain)) continue;
      if (!rainYears.has(r.rain_year)) rainYears.set(r.rain_year, { category: r.rain_year, series: "rain", value: 0, days: 0, records: [] });
      const y = rainYears.get(r.rain_year);
      y.value += r.rain;
      y.days += 1;
    }
    const totals = [...rainYears.values()].filter((y) => y.days >= 360).map((y) => ({ ...y, value: Math.round(y.value), records: null }));
    const since = rows.filter((r) => r.rain_year >= `${Number(last) - 9}/`).map((r) => ({ ...r, since: Math.round((Date.parse(r.date) - Date.parse(`${r.rain_year.slice(0, 4)}-07-01`)) / 86400000) }));
    const binned = rows.filter((r) => Number.isFinite(r.tmin) && Number.isFinite(r.tmax)).map((r) => ({ record: r.record, x: String(Math.floor(r.tmin / 2) * 2), y: String(Math.floor(r.tmax / 2) * 2) }));
    const xs = [...new Set(binned.map((b) => b.x))].sort((a, b) => a - b);
    const ys = [...new Set(binned.map((b) => b.y))].sort((a, b) => b - a);
    const whole = rows.every((r) => Number.isFinite(r.temperature));
    let scalogram = null;
    if (whole) {
      const w = wavelet(rows.map((r) => r.temperature), { periods: PERIODS, steps: 110 });
      const cells = [];
      w.power.forEach((line, p) => line.forEach((v, i) => cells.push({ x: rows[w.times[i]].date.slice(0, 7), y: `${PERIODS[p]} d`, value: Math.round(Math.log10(v + 1e-9) * 100) / 100 })));
      scalogram = { cells, ys: [...PERIODS].reverse().map((p) => `${p} d`) };
    }
    return { last, recent, months, totals, since, binned: { cells: cellsBy(binned, "x", "y"), xs, ys }, scalogram };
  }, [rows]);

  return (
    <>
      <Panel title="Each day between its lowest and highest" kind="line with band" n={[41]} wide note="The last three years: the band runs from the day's lowest to its highest temperature, the line is its mean. Drag across to select days.">
        <XY id="temp-band" rows={made.recent} layers={[{ type: "band", x: "year", low: "tmin", high: "tmax", color: "#6f9bd1" }, { type: "line", x: "year", y: "temperature", color: "#ececee" }]} xLabel="year" yLabel="air temperature at 2 m (°C)" w={1000} h={280} />
      </Panel>
      <Panel title="Every year laid over the others" kind="lines" n={[66]} wide note={`Mean temperature against the day of the year, one faint line per year; ${made.last} is drawn in colour, and the white line is the usual value of each calendar day.`}>
        <XY id="temp-years" rows={rows} layers={[{ type: "line", x: "day", y: "temperature", series: "in_year", color: "#5a5a63", width: 0.6, opacity: 0.5 }, { type: "line", x: "day", y: "temperature", rows: rows.filter((r) => r.in_year === made.last), color: "#c2703f", width: 1.6 }, { type: "line", x: "day", y: "usual", rows: rows.filter((r) => r.in_year === "2020"), color: "#ececee", width: 1.6 }]} xLabel="day of the year" yLabel="mean air temperature (°C)" w={1000} h={300} showKey={false} />
      </Panel>
      <Panel title="Temperature by month" kind="box plot" n={[203, 66]} note="Quartiles, median and whiskers of the daily mean, with the days beyond the whiskers as rings. Click a box to select its days.">
        <BoxPlot id="temp-box" rows={rows} group="month" value="temperature" order={MONTH_DOMAIN} yLabel="mean air temperature (°C)" xLabel="month" />
      </Panel>
      <Panel title="The same as violins" kind="violin" n={[204]} note="Each month's spread as a smoothed density, mirrored; the bar is the middle half and the dot the median.">
        <Violin id="temp-violin" rows={rows} group="month" value="temperature" order={MONTH_DOMAIN} yLabel="mean air temperature (°C)" xLabel="month" />
      </Panel>
      <Panel title="Highest temperature of the day, month by month" kind="ridges" n={[201, 66]} note="One smoothed density per month, down the page: how the spread moves through the year.">
        <Ridges id="tmax-ridges" rows={rows} group="month" value="tmax" order={MONTH_DOMAIN} xLabel="highest temperature of the day (°C)" />
      </Panel>
      <Panel title="Departure from the usual, month by month" kind="heat map" n={[65]} note="Each month's mean departure of daily temperature from the usual for its calendar days: blue colder, red warmer.">
        <Heatmap id="anomaly" cells={made.months.map((m) => ({ x: m.month, y: m.in_year, value: m.anomaly, records: null }))} xs={MONTH_DOMAIN} ramp={DIVERGING} domain={[-3, 3]} label="departure (°C)" cell={22} left={50} />
      </Panel>
      <Panel title="Lowest against highest, counted" kind="heat map of counts" n={[200]} note="Days counted in cells of 2 °C by 2 °C. Click a cell to select its days.">
        <Heatmap id="tmin-tmax" cells={made.binned.cells} xs={made.binned.xs} ys={made.binned.ys} ramp={SEQUENTIAL} label="days" xLabel="lowest temperature (°C)" cell={26} left={50} />
      </Panel>
      <Panel title="Temperature, with and without rain" kind="densities" n={[201]} note="Smoothed densities of the daily mean, for days by the rain they had.">
        <Densities rows={rows} group="wet" value="temperature" xLabel="mean air temperature (°C)" colors={WET} />
      </Panel>

      <div id="rain" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>Rain</h2>
        <p className="x-method" style={{ margin: 0, maxWidth: "60rem" }}>
          Rain in a reanalysis is the model&apos;s rain: a storm that missed the model&apos;s cell, or hit only the place, is not in it. The rain year runs from July to June.
        </p>
      </div>
      <Panel title="Rain added up through each rain year" kind="lines" n={[58]} wide note="The last ten rain years, each from 1 July. A steep stretch is a wet spell.">
        <XY id="rain-cumulative" rows={made.since} layers={[{ type: "line", x: "since", y: "rain_since_july", series: "rain_year", width: 1.5 }]} xLabel="days since 1 July" yLabel="rain so far (mm)" w={1000} h={300} keyTitle="rain year" zero />
      </Panel>
      <Panel title="Rain of each rain year" kind="bars" n={[233, 58]} wide note="Totals of the rain years with at least 360 days read.">
        <GroupedBars id="rain-years" cells={made.totals} yLabel="rain (mm)" xLabel="rain year" w={1000} every={2} colors={{ rain: "#6f9bd1" }} />
      </Panel>
      <Panel title="Rain by month and year" kind="heat map" n={[237, 58]} note="The rain of each month. The dry winters run down the middle.">
        <Heatmap id="rain-months" cells={made.months.map((m) => ({ x: m.month, y: m.in_year, value: m.rain, records: null }))} xs={MONTH_DOMAIN} ramp={WETNESS} label="rain in the month (mm)" cell={22} left={50} />
      </Panel>
      <Panel title="Rain and what the air could take up" kind="lines" n={[114, 110]} note="Monthly rain and monthly reference evapotranspiration (what well-watered grass would lose, FAO-56) over the last six years. Their difference is not a water balance: nothing is read of runoff or storage.">
        <XY id="rain-et0" rows={made.months.filter((m) => m.year >= Number(made.last) - 5)} layers={[{ type: "area", x: "year", y: "rain", color: "#6f9bd1", opacity: 0.45 }, { type: "line", x: "year", y: "et0", color: "#d9a441", width: 1.8 }]} xLabel="year" yLabel="mm in the month" zero />
      </Panel>
      <Panel title="Rain of each day" kind="calendar" n={[249, 58]} wide note="The last five years, a square per day, a row of weeks per year.">
        <Calendar id="rain-calendar" days={rows.filter((r) => r.date >= `${Number(made.last) - 4}-01-01`).map((r) => ({ date: r.date, value: r.rain, record: r.record }))} ramp={WETNESS} domain={[0, 40]} label="rain of the day (mm), 40 and over darkest" />
      </Panel>
      <Panel title="A day's numbers on parallel axes" kind="parallel coordinates" n={[198]} wide note="One line per day across six axes, each on its own scale. Drag along an axis to select the days in a range, and see where they run on the others.">
        <Parallel id="parallel" rows={rows} fields={[{ name: "day", label: "day of year" }, { name: "tmin", label: "lowest °C" }, { name: "tmax", label: "highest °C" }, { name: "range", label: "range °C" }, { name: "et0", label: "ET0 mm" }, { name: "rain", label: "rain mm" }]} color="wet" colors={WET} />
      </Panel>
      <Panel title="Every pair of four of the day's numbers" kind="scatter matrix" n={[197, 195]} wide note="The same axes down a column and along a row.">
        <ScatterMatrix id="splom" rows={rows} fields={[{ name: "tmin", label: "lowest °C" }, { name: "tmax", label: "highest °C" }, { name: "et0", label: "ET0 mm" }, { name: "rain", label: "rain mm" }]} color="wet" colors={WET} />
      </Panel>
      {made.scalogram && (
        <Panel title="When the temperature swung at each period" kind="scalogram" n={[214]} wide note="A wavelet transform of the daily mean: time across, period up, colour the strength of the swing (log scale). The year is the bright band; the edges of the record are less sure than the middle.">
          <Heatmap id="scalogram" cells={made.scalogram.cells} ys={made.scalogram.ys} ramp={HEAT} label="log₁₀ of wavelet power" cell={8.3} rowHeight={20} left={60} xEvery={12} w={1000} />
        </Panel>
      )}
    </>
  );
}
