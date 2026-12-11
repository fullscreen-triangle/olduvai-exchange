/**
 * Units at the boundary between the engine and a person.
 *
 * # ⭐ The engine speaks SI; a farmer does not
 *
 * Every slot of the weather engine carries a QUDT unit (`unit:K`, `unit:PA`, `unit:UNITLESS` for a
 * fraction) and takes and returns values in it. A profile is written by someone who thinks in
 * °C, hPa, % and km/h. Converting at one place — here — means a threshold typed as `32 °C` and the
 * band the engine returns are compared in the same unit, and the only conversions in the codebase
 * are the ones below.
 *
 * ⚠️ Every conversion here is affine and increasing, so a band converts by converting its ends:
 * `[lo, hi]` in K is `[lo − 273.15, hi − 273.15]` in °C, and no conversion swaps the ends. A unit
 * whose conversion decreased (none does today) would have to swap them, and `toDisplay` would be
 * the place to do it.
 */

/** Display units a profile may use, and the SI unit each converts to. */
export const DISPLAY = Object.freeze({
  "°C": { si: "unit:K", to: (x) => x + 273.15, from: (x) => x - 273.15 },
  K: { si: "unit:K", to: (x) => x, from: (x) => x },
  hPa: { si: "unit:PA", to: (x) => x * 100, from: (x) => x / 100 },
  Pa: { si: "unit:PA", to: (x) => x, from: (x) => x },
  "%": { si: "unit:UNITLESS", to: (x) => x / 100, from: (x) => x * 100 },
  "m/s": { si: "unit:M-PER-SEC", to: (x) => x, from: (x) => x },
  "km/h": { si: "unit:M-PER-SEC", to: (x) => x / 3.6, from: (x) => x * 3.6 },
  mm: { si: "unit:MilliM", to: (x) => x, from: (x) => x },
  m: { si: "unit:M", to: (x) => x, from: (x) => x },
  "W/m²": { si: "unit:W-PER-M2", to: (x) => x, from: (x) => x },
});

/** A value in a display unit, in SI. Throws on an unknown unit rather than passing it through. */
export function toSI(x, unit) {
  const d = DISPLAY[unit];
  if (!d) throw new Error(`no conversion from \`${unit}\``);
  return d.to(x);
}

/** A value in SI, in the display unit. */
export function fromSI(x, unit) {
  const d = DISPLAY[unit];
  if (!d) throw new Error(`no conversion to \`${unit}\``);
  return d.from(x);
}

/** A band `{lo, hi}` in SI, in the display unit, ends kept in order. */
export function bandToDisplay(band, unit) {
  return { lo: fromSI(band.lo, unit), hi: fromSI(band.hi, unit), unit };
}

const NAMES = {
  "unit:K": "K",
  "unit:PA": "Pa",
  "unit:M": "m",
  "unit:DEG": "°",
  "unit:DAY": "d",
  "unit:UNITLESS": "",
  "unit:NUM": "",
  "unit:M-PER-SEC": "m/s",
  "unit:M-PER-SEC2": "m/s²",
  "unit:PA-SEC": "Pa·s",
  "unit:W-PER-M2": "W/m²",
  "unit:J-PER-K": "J/K",
  "unit:J-PER-KiloGM": "J/kg",
  "unit:KiloGM-PER-M2": "kg/m²",
  "unit:KiloGM-PER-M3": "kg/m³",
  "unit:KiloGM-PER-KiloGM": "kg/kg",
  "unit:K-PER-M": "K/m",
  "unit:NanoM": "nm",
  "unit:SEC": "s",
  "unit:MilliM": "mm",
};

/** A QUDT unit as a short symbol. Ported from the extension's `ui/src/app/units.ts`. */
export function symbol(unit) {
  if (!unit) return "";
  return (
    NAMES[unit] ??
    unit.replace(/^unit:/, "").replace(/-PER-/g, "/").replace(/KiloGM/g, "kg").replace(/-/g, "·")
  );
}

/** A number for reading: up to `digits` significant digits, no trailing zeros. */
export function num(x, digits = 6) {
  if (x === null || x === undefined || Number.isNaN(x)) return "—";
  if (!Number.isFinite(x)) return x > 0 ? "∞" : "−∞";
  if (x === 0) return "0";
  const a = Math.abs(x);
  if (a >= 1e6 || a < 1e-4) return x.toExponential(Math.max(1, digits - 2));
  return String(Number(x.toPrecision(digits)));
}

/** A band for reading: `12.3–14.1 °C`, or one number when the ends agree at that precision. */
export function bandText(lo, hi, unit = "", digits = 4) {
  const a = num(lo, digits);
  const b = num(hi, digits);
  const u = unit ? ` ${unit}` : "";
  return a === b ? `${a}${u}` : `${a}–${b}${u}`;
}
