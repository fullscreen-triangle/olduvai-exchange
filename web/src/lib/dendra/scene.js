/**
 * A weather profile, written as a Dendra scene.
 *
 * # ⭐ What part of a profile a scene can carry
 *
 * A weather profile (see `lib/gdw/profile.js`) has two halves. One is **where and when**: a
 * holding, a sowing date, the stages of a season. The other is **what matters**: thresholds on
 * quantities the weather extension's tools derive. Dendra has a production for the first half
 * and none for the second — its declarations are `anchor`, `field`, `observer`, `walk`,
 * `render`, `observe`, `region`, `measure`, `include` and `import` (dendra-grammer.md §3), and
 * not one of them states a threshold.
 *
 * So the scene carries the spatial half as declarations, and the requirements travel as `#`
 * comments: readable by a person who opens the scene, ignored by every Dendra host. ⚠️ That is a
 * choice not to extend the language from this repository. The spec says *"the syntax is the
 * author's"*; a `require` keyword invented here would be the first word of Dendra written
 * somewhere other than its spec, and it would lex as an error in the buhera-west playground.
 *
 * # The scene
 *
 * ```
 * anchor   farm = (lat, lon) zoom 14            # the holding: the observed final state
 * field    ground = partition farm              # Pass 0a over the holding
 * field    sky    = atmosphere ground           # Pass 0b — the field the weather report reads
 * field    crop   = vegetation ground           # the crop the profile is for
 * observer grower = body height 1.7m at spawn ground
 * render passes [terrain, atmosphere, weather]
 * observe grower: position, altitude
 * ```
 *
 * Every line uses only productions §3 defines, and `scene.test.mjs` lexes the output with the
 * ported lexer and requires zero diagnostics. ⚠️ The lexer is the only Dendra stage that exists
 * (see `lib/script/dendra/index.js`), so "valid" here means *lexes cleanly and follows §3's
 * productions by construction* — not "checked", because there is no checker yet.
 *
 * ⚠️ **Decimal places of the anchor.** Coordinates are written to five places (~1 m). A profile
 * stores what the participant or the geocoder gave, and printing fifteen digits would state a
 * precision nobody measured; five keeps the holding exact at the scale of a field.
 *
 * ⚠️ **The zoom is the anchor's, not a display choice.** Dendra's `anchor … zoom` names the tile
 * level the anchor's DEM is read at (§4: *"lat, lng, zoom → fetched DEM"*). 14 is the level
 * `lib/api/mapboxTerrain.js` reads a holding at, for the reason its `DEFAULT_ZOOM` gives.
 */

/** The zoom a holding's anchor is written at; see the module note. */
export const SCENE_ZOOM = 14;

/** A comment line: no newline may escape it, or the rest of the label would be lexed as code. */
function comment(text) {
  return `# ${String(text ?? "").replace(/[\r\n]+/g, " ").trimEnd()}`;
}

/** A number as the Dendra lexer reads one: digits, an optional fraction, no exponent. */
function coord(x) {
  if (!Number.isFinite(x)) throw new Error(`profileScene: coordinate ${x} is not a finite number`);
  // `toFixed` never produces an exponent for |x| < 1e21, which is what the lexer needs (it has no
  // exponent; see lib/script/dendra/lexer.js).
  return x.toFixed(5);
}

function describeThreshold(r) {
  const t = r.threshold ?? {};
  const unit = t.unit ?? r.display?.unit ?? "";
  const lo = Number.isFinite(t.lo) ? t.lo : null;
  const hi = Number.isFinite(t.hi) ? t.hi : null;
  const op = r.op ?? "";
  if (lo !== null && hi !== null && lo !== hi) return `${op} [${lo}, ${hi}] ${unit}`.trim();
  const v = lo ?? hi;
  return v === null ? op : `${op} ${v} ${unit}`.trim();
}

/**
 * The `.dra` text of a weather profile.
 *
 * Throws when the profile has no finite place — a scene without an anchor is not a scene, and
 * a default coordinate is the fabrication `lib/script/executor.js` forbids.
 */
export function profileScene(profile) {
  const place = profile?.place;
  if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
    throw new Error("profileScene: the profile has no place to anchor the scene at");
  }

  const lines = [];
  lines.push(comment(`${profile.title ?? profile.id ?? "weather profile"} — a Dendra scene of a weather profile`));
  if (profile.id) lines.push(comment(`profile ${profile.id}`));
  lines.push(comment(`written by olduvai-exchange lib/dendra/scene.js; requirements are comments, not Dendra`));
  lines.push("");

  const where = [place.name, Number.isFinite(place.elevation_m) ? `${Math.round(place.elevation_m)} m a.s.l.` : null]
    .filter(Boolean)
    .join(", ");
  lines.push(`anchor   farm   = (${coord(place.latitude)}, ${coord(place.longitude)}) zoom ${SCENE_ZOOM}`);
  if (where) lines.push(comment(where));
  lines.push(`field    ground = partition farm`);
  lines.push(`field    sky    = atmosphere ground`);
  lines.push(`field    crop   = vegetation ground`);
  if (profile.crop?.label || profile.crop?.key) lines.push(comment(`crop: ${profile.crop.label ?? profile.crop.key}`));
  lines.push("");
  lines.push(`observer grower = body height 1.7m at spawn ground`);
  lines.push("");

  const stages = Array.isArray(profile.stages) ? profile.stages : [];
  if (profile.season?.sowing || stages.length) {
    lines.push(comment(`season${profile.season?.sowing ? `, sown ${profile.season.sowing}` : ""}`));
    for (const s of stages) {
      lines.push(comment(`  stage ${s.key}: ${s.label ?? s.key}, days ${s.start_day}–${s.end_day} after sowing`));
    }
    lines.push("");
  }

  const reqs = Array.isArray(profile.requirements) ? profile.requirements : [];
  if (reqs.length) {
    lines.push(comment("requirements (read by the weather report, not by Dendra)"));
    for (const r of reqs) {
      const at = r.stage ? ` during ${r.stage}` : "";
      lines.push(comment(`  ${r.id}: ${r.label ?? r.slot} — ${r.tool}.${r.slot} ${describeThreshold(r)}${at}`));
    }
    lines.push("");
  }

  lines.push(`render passes [terrain, atmosphere, weather]`);
  lines.push(`observe grower: position, altitude`);
  return lines.join("\n") + "\n";
}
