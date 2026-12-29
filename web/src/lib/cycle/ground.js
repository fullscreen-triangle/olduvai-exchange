/**
 * A cycle at the surface, carried down into the ground.
 *
 * # ⭐ What is known, and what follows from it
 *
 * Satellites give the surface: its day's cycle through the passes, and the year's cycle of
 * that. Soil maps give what the ground is made of at each depth. Heat moves through soil by
 * conduction, and a cycle at the surface arrives below it **smaller and later**, by an
 * amount fixed by how well the soil conducts and stores heat and by how long the cycle is:
 *
 *     swing at depth z   = swing at the surface × exp(−z / d)
 *     delay at depth z   = (z / d) × period / 2π
 *     d (damping depth)  = √(κ × period / π),   κ = conductivity / heat capacity
 *
 * A day's cycle is gone within half a metre; a year's reaches several metres, weeks late. So
 * the two cycles that are nested in time are also **layered in depth**: the top decimetres
 * live by the day, the metre below by the season.
 *
 * # What is assumed, each named
 *
 * - **Conduction only.** No water carrying heat downward, no evaporation inside the soil.
 *   After rain this understates how fast the ground cools.
 * - **Conductivity by Johansen's rule** (1975): from bulk density, the share of quartz and
 *   how full of water the pores are. ⚠️ The maps give no mineralogy, so **quartz is taken to
 *   be the sand share**. That is an entry, and the largest in the rule.
 * - **Heat capacity** of the solids 2.0 MJ/m³/K and of water 4.18 MJ/m³/K (de Vries).
 * - **Layers.** Where the soil changes with depth, the swing and the delay are carried
 *   through each stratum in turn (the exponent z/d becomes a sum over strata). Reflection
 *   at the boundaries is left out.
 *
 * ⚠️ So everything here is `computed`. Nothing in it was measured below the surface, and the
 * surface itself is the *skin* a satellite sees on clear days, which by day runs hotter than
 * the air and than the soil a centimetre down.
 *
 * Every result is given low and high: across how wet the soil may be and across the map's
 * own interval for its density.
 */

const SOLIDS_DENSITY = 2650; // kg/m³, mineral grains
const C_SOLIDS = 2.0e6; // J/m³/K
const C_WATER = 4.18e6; // J/m³/K
const K_QUARTZ = 7.7; // W/m/K
const K_WATER = 0.57;
const DAY_S = 86400;

/**
 * Conductivity, heat capacity and diffusivity of one stratum at one water content.
 *
 * `sand` and `clay` in per cent, `bulk_density` in kg/dm³, `moisture` in m³ of water per m³
 * of soil. Returns `{conductivity (W/m/K), capacity (J/m³/K), kappa (m²/s), porosity,
 * saturation}`.
 */
export function heatOf({ sand, bulk_density, moisture }) {
  const rho = bulk_density * 1000;
  const porosity = Math.max(0.05, 1 - rho / SOLIDS_DENSITY);
  const saturation = Math.max(0.02, Math.min(1, moisture / porosity));
  const quartz = Math.max(0, Math.min(1, sand / 100));
  const solids = K_QUARTZ ** quartz * (quartz > 0.2 ? 2.0 : 3.0) ** (1 - quartz);
  const saturated = solids ** (1 - porosity) * K_WATER ** porosity;
  const dry = (0.135 * rho + 64.7) / (2700 - 0.947 * rho);
  // Kersten's number: how far between dry and saturated, by how full the pores are.
  const coarse = sand > 50;
  const kersten = Math.max(0, Math.min(1, (coarse ? 0.7 : 1) * Math.log10(saturation) + 1));
  const conductivity = (saturated - dry) * kersten + dry;
  const capacity = (1 - porosity) * C_SOLIDS + saturation * porosity * C_WATER;
  return { conductivity, capacity, kappa: conductivity / capacity, porosity, saturation };
}

/** The depth at which a cycle of `periodSeconds` has shrunk to 1/e, in metres. */
export const dampingDepth = (kappa, periodSeconds) => Math.sqrt((kappa * periodSeconds) / Math.PI);

/**
 * The strata of a column with their heat properties.
 *
 * `strata`: `[{top, bottom (cm), sand, clay, bulk_density: {low, mid, high}}]`.
 * `moisture(top, bottom)` gives `{low, high}` water content for a stratum, or `null` when
 * none is read; then the stratum is given from nearly dry to nearly full (`ASSUMED`).
 * Returns each stratum with `kappa`, `day_m` and `year_m` as `{low, mid, high}`.
 */
export const ASSUMED = Object.freeze({ low: 0.08, high: 0.35 });

export function strataHeat(strata, moisture, yearDays) {
  return strata.map((s) => {
    const read = moisture ? moisture(s.top, s.bottom) : null;
    const wet = read ?? ASSUMED;
    // ⚠️ Diffusivity is not highest in the wettest soil. Water makes soil conduct better but
    // also makes it harder to warm, and the ratio peaks at a middling wetness. So the band
    // is taken over steps of wetness between the two ends, not from the ends alone.
    const ends = [];
    for (const density of [s.bulk_density.low, s.bulk_density.mid, s.bulk_density.high]) {
      for (let i = 0; i <= 8; i += 1) ends.push(heatOf({ sand: s.sand, bulk_density: density, moisture: wet.low + ((wet.high - wet.low) * i) / 8 }).kappa);
    }
    const mid = heatOf({ sand: s.sand, bulk_density: s.bulk_density.mid, moisture: (wet.low + wet.high) / 2 });
    const kappa = { low: Math.min(...ends), mid: mid.kappa, high: Math.max(...ends) };
    const depth = (period) => ({ low: dampingDepth(kappa.low, period), mid: dampingDepth(kappa.mid, period), high: dampingDepth(kappa.high, period) });
    return {
      top: s.top,
      bottom: s.bottom,
      sand: s.sand,
      clay: s.clay,
      bulk_density: s.bulk_density.mid,
      moisture: wet,
      moisture_read: !!read,
      conductivity: mid.conductivity,
      capacity: mid.capacity,
      kappa,
      day_m: depth(DAY_S),
      year_m: depth(yearDays * DAY_S),
    };
  });
}

/**
 * How much of a surface cycle is left at a depth, and how late it is.
 *
 * `heat` is `strataHeat`'s; `depthCm` the depth; `which` is `"day_m"` or `"year_m"`; `end` is
 * `"low"`, `"mid"` or `"high"` (of the damping depth). Returns `{share, turns}`: the share of
 * the surface swing that remains, and the delay as a fraction of the period. `null` below
 * the deepest stratum.
 */
export function carried(heat, depthCm, which, end = "mid") {
  let exponent = 0;
  for (const s of heat) {
    if (depthCm <= s.top) break;
    const through = (Math.min(depthCm, s.bottom) - s.top) / 100;
    exponent += through / s[which][end];
    if (depthCm <= s.bottom) return { share: Math.exp(-exponent), turns: exponent / (2 * Math.PI) };
  }
  return null;
}

/**
 * A surface cycle at a list of depths.
 *
 * `surface` is `{swing, peak}` in the period's unit; `period` its length in that unit.
 * Returns per depth `{depth_cm, swing: {low, mid, high}, delay: {low, mid, high}, peak}`;
 * a deeper damping depth (`high`) leaves more swing and less delay.
 */
export function waveBelow(heat, depths, surface, period, which) {
  return depths.flatMap((depth) => {
    const mid = carried(heat, depth, which, "mid");
    if (!mid) return [];
    const shallow = carried(heat, depth, which, "low");
    const deep = carried(heat, depth, which, "high");
    return [
      {
        depth_cm: depth,
        swing: { low: surface.swing * shallow.share, mid: surface.swing * mid.share, high: surface.swing * deep.share },
        share: mid.share,
        delay: { low: deep.turns * period, mid: mid.turns * period, high: shallow.turns * period },
        peak: (((surface.peak + mid.turns * period) % period) + period) % period,
      },
    ];
  });
}
