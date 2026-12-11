/**
 * An hourly forecast as bands: the spread of an ensemble.
 *
 * # ⭐ Where the band comes from
 *
 * The weather engine takes every input as a band, and the question is what band a forecast
 * honestly carries. `lib/silk/weather.js` answers it for ranking with a widening rule; this module
 * answers it from the provider's own data. Open-Meteo's ensemble API returns every **member** of an
 * ensemble forecast — 31 for NCEP's GEFS at a point in Botswana, measured 2026-12-11 — and the band
 * for an hour is the envelope of the members: the lowest and the highest value any member gives,
 * widened by half the step the provider reports in.
 *
 * ⚠️ No number here was chosen to make a band look right. The width is what the members disagree
 * by, and the quantum is the provider's rounding.
 *
 * # ⚠️ What the band is not
 *
 * It is the **spread of the forecast**, not a bound on the weather. The weather can fall outside
 * every member, and an ensemble whose members agree can agree on the wrong value. So a verdict built
 * on these bands is a verdict about the forecast — *"every member keeps the temperature above 0 °C
 * at flowering"* — and the report says so in those words.
 *
 * ⚠️ The members are one model run, so for the decision tools of the engine they are **one sensor**
 * (the extension's rule: "a model run is one sensor"). Thirty-one members do not make thirty-one
 * witnesses; `source.sensors` carries one identifier for the run.
 *
 * # ⭐ The coordinates go to the provider and nowhere else
 *
 * This runs in the browser. The farm's latitude and longitude are sent to Open-Meteo, which needs
 * them to answer, and not to this exchange's server, which does not.
 */

/** Ensemble models the page offers. Member counts are not listed: they are counted from the answer. */
export const MODELS = Object.freeze({
  gfs_seamless: { label: "NCEP GEFS", days: 16 },
  icon_seamless: { label: "DWD ICON-EPS", days: 7 },
  ecmwf_ifs025: { label: "ECMWF IFS ensemble", days: 15 },
});

/**
 * The forecast variables, the engine slot each fills, the unit the provider reports in, and the
 * conversion to the slot's SI unit.
 *
 * ⚠️ `quantum` is the step the values come in, read off the response (temperatures and winds to
 * 0.1, humidity to whole percent, pressure and precipitation to 0.1). Half of it widens each end:
 * a reported 21.3 °C stands for anything that rounds to it.
 */
export const VARIABLES = Object.freeze({
  temperature: {
    param: "temperature_2m",
    unit: "°C",
    quantum: 0.1,
    toSI: (x) => x + 273.15,
  },
  relative_humidity: {
    param: "relative_humidity_2m",
    unit: "%",
    quantum: 1,
    toSI: (x) => x / 100,
    // ⭐ The provider's humidity is on [0, 100], so a reported 100 means at most 100: widening it to
    // 100.5 would assert a supersaturation the provider never reported.
    limits: [0, 100],
  },
  wind_speed: {
    param: "wind_speed_10m",
    unit: "m/s",
    quantum: 0.1,
    toSI: (x) => x,
    limits: [0, Infinity],
  },
  pressure: {
    param: "surface_pressure",
    unit: "hPa",
    quantum: 0.1,
    toSI: (x) => x * 100,
  },
  precipitation: {
    param: "precipitation",
    unit: "mm",
    quantum: 0.1,
    toSI: (x) => x,
    limits: [0, Infinity],
  },
});

const TIMEOUT_MS = 12000;

/** The request URL, built in one place so the page can show exactly what was asked. */
export function ensembleUrl({ latitude, longitude, model = "gfs_seamless", days }) {
  const m = MODELS[model];
  if (!m) throw new Error(`no ensemble model \`${model}\``);
  const params = Object.values(VARIABLES).map((v) => v.param).join(",");
  return (
    `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${latitude.toFixed(4)}` +
    `&longitude=${longitude.toFixed(4)}&hourly=${params}&models=${model}` +
    `&forecast_days=${Math.min(days ?? m.days, m.days)}&wind_speed_unit=ms&timezone=auto`
  );
}

/**
 * Fetch an ensemble forecast. Returns `{ok: true, forecast}` or `{ok: false, reason}`; never throws,
 * the contract every fetch in `lib/api/` keeps.
 */
export async function fetchEnsemble(args, fetchImpl = globalThis.fetch) {
  const url = ensembleUrl(args);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let body;
  try {
    const r = await fetchImpl(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!r.ok) {
      const text = await r.text().catch(() => "");
      const reason = /"reason"\s*:\s*"([^"]+)"/.exec(text)?.[1];
      return { ok: false, reason: reason ? `HTTP ${r.status}: ${reason}` : `HTTP ${r.status}` };
    }
    body = await r.json();
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
  try {
    return { ok: true, forecast: bandsFromEnsemble(body, { model: args.model ?? "gfs_seamless", url }) };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

/**
 * The members of an ensemble response as hourly bands, in SI.
 *
 * A member is a key `<param>` (the control) or `<param>_memberNN`. An hour where no member has a
 * value is left without that variable — never filled from its neighbours (note 37 §4: the gap is
 * the declaration) — and the report refuses that hour's measures in the engine's words.
 */
export function bandsFromEnsemble(body, { model, url = null } = {}) {
  const hourly = body?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) throw new Error("the response has no hourly block");
  const offset = Number.isFinite(body.utc_offset_seconds) ? body.utc_offset_seconds : 0;
  const zone = offsetText(offset);

  const membersOf = (param) =>
    Object.keys(hourly).filter((k) => k === param || k.startsWith(`${param}_member`));

  const counts = {};
  const columns = {};
  for (const [name, v] of Object.entries(VARIABLES)) {
    const keys = membersOf(v.param);
    counts[name] = keys.length;
    columns[name] = keys.map((k) => hourly[k]);
  }

  const hours = hourly.time.map((t, i) => {
    const inputs = {};
    const members = {};
    for (const [name, v] of Object.entries(VARIABLES)) {
      const values = columns[name].map((c) => c?.[i]).filter((x) => typeof x === "number" && Number.isFinite(x));
      members[name] = values.length;
      if (!values.length) continue;
      let lo = Math.min(...values) - v.quantum / 2;
      let hi = Math.max(...values) + v.quantum / 2;
      if (v.limits) {
        lo = Math.max(lo, v.limits[0]);
        hi = Math.min(hi, v.limits[1]);
      }
      inputs[name] = { lo: v.toSI(lo), hi: v.toSI(hi), display: { lo, hi, unit: v.unit } };
    }
    return { time: `${t}${zone}`, index: i, inputs, members };
  });

  const id = `open-meteo:${model}:${hourly.time[0]}${zone}`;
  return {
    source: {
      provider: "Open-Meteo ensemble API",
      model,
      model_label: MODELS[model]?.label ?? model,
      members: Math.max(...Object.values(counts)),
      members_by_variable: counts,
      // ⭐ The grid point the provider answered for, which is not the farm: the page draws both.
      latitude: body.latitude,
      longitude: body.longitude,
      elevation_m: Number.isFinite(body.elevation) ? body.elevation : null,
      timezone: body.timezone ?? null,
      utc_offset_seconds: offset,
      generated_ms: body.generationtime_ms ?? null,
      url,
      sensors: [id],
      basis: "asserted",
      licence: "CC BY 4.0, Open-Meteo.com",
    },
    hours,
  };
}

function offsetText(seconds) {
  const sign = seconds < 0 ? "-" : "+";
  const a = Math.abs(seconds);
  const h = String(Math.floor(a / 3600)).padStart(2, "0");
  const m = String(Math.floor((a % 3600) / 60)).padStart(2, "0");
  return `${sign}${h}:${m}`;
}
