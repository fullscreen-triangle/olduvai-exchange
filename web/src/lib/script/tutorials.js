/**
 * The five tutorial levels, rewritten so that each one runs — and runs truthfully.
 *
 * # ⭐ The same ladder, with different rungs
 *
 * The donor's five levels (`sighthound/moriarty/src/tutorials/*.cynes`) climb from loading a
 * file to "phase-locked positioning". The pedagogy is sound: load something, describe it, look
 * at what surrounds it, follow it over time, then meet the hard ideas. That ladder is kept.
 *
 * | level | donor | here |
 * |---|---|---|
 * | 1 | load a GeoJSON file and display its points | load your position from the ledger; type in a track and draw it |
 * | 2 | compute S-entropy at each position | compute the same three quantities as what they are: features of a track |
 * | 3 | virtual satellite positioning | what is really overhead, what the weather feed says, and why neither is a fix |
 * | 4 | dynamic tracking with a Kalman-like filter | follow a track segment by segment and find where it stalled |
 * | 5 | phase-locked coherence between devices | the ideas this sandbox declines, each with its reason and its replacement |
 *
 * # ⚠️ Why none of the donor scripts is carried as written
 *
 * Not one of them could be run. They are written in a looser dialect than the donor's own
 * compiler accepts (`for each point in trajectory:`, `tracker initialize state=(…)`); no code in
 * the donor reads the five files at all — its sandbox page embeds a different set of scripts,
 * and draws its satellites and its accuracy figure from `Math.random`; and every level opens by
 * loading a file the reader does not have.
 * *Replacement:* each level below is in the grammar `cynes/parser.js` actually parses, carries
 * its own data as an inline `track`, and is executed end to end by `tutorials.test.mjs`.
 *
 * ⚠️ **A level whose donor version rested on a fabricated capability shows the decline; it does
 * not hide the verb.** Level 3 still says `triangulate`, and level 5 still says
 * `resolve position from` and `validate circular closure`. The step that comes back is the
 * lesson. Deleting those lines would teach that the language simply lacks them, which is less
 * true and less useful than why.
 *
 * # ⚠️ The tracks below are examples, and say so
 *
 * They are typed into the script — a few points in metres east and north of nowhere in
 * particular. They contain **no coordinates**, for the reason `notes/42` §3.4 gives against
 * shipping preset locations: a latitude in the bundle is a position nobody observed. The one
 * real place in any of these scripts is the reader's own, and it comes from the ledger.
 */

const LEVEL_1 = `# Level 1 — Load and display
#
# Two things are loaded here, from two different places.

# 1. Your position, as the engine folded it from your recorded observations.
#    If nothing has been observed yet this comes back "not known" — and stays
#    that way. The sandbox has no default location to fall back on.
load position from ledger
position show

# How good is it? This compares the estimate's own stated uncertainty with a
# target, and it can fail.
accuracy check target = 50 m

# A value can be read out and used. Quantities carry their unit.
output position.sigma
if position.sigma < 100 m do
  log "good enough to centre a weather cell on"
else
  log "wider than a field — treat anything drawn around it with care"
end

# 2. A track, typed in right here: time in seconds, then metres east and north.
#    It is an example, not a recording.
track lane {
   0:   0,  0
  10:  40,  2
  20:  82,  3
  30: 121,  9
  40: 150, 34
}
track show
output track.count
output track.length
`;

const LEVEL_2 = `# Level 2 — Features of a track
#
# The donor calls these three numbers S-entropy and says they describe the
# air. They describe the track: how uneven its speed was, how fast it went,
# and how much it turned. That is what they are computed as here.

# A steady haul along a straight road…
track trunk {
   0:    0,  0
  10:  210,  2
  20:  425,  3
  30:  640,  6
  40:  850,  8
  50: 1065, 11
}

# …and a stop-start run through a town.
track town {
   0:   0,   0
  10:  60,   5
  20:  64,   6
  30:  70,  40
  40: 130,  44
  50: 131,  45
  60: 136, 110
}

# Regions of the feature cube, over (variability, pace, turning). These
# boundaries are yours: authored here, not measured anywhere.
partition driving {
  steady    in 0:0.2,  0:1, 0:0.1,
  stopstart in 0.2:1,  0:1, 0.1:1
}

# "entropy" is the donor's word; the result is named for what it is.
entropy of trunk into haul
entropy of town into errand
emit haul
emit errand

# The two differ most in how uneven their speed was.
output errand.variability - haul.variability
if errand.turning > haul.turning do
  log "the town run turned more, as you would expect"
end
`;

const LEVEL_3 = `# Level 3 — What is overhead
#
# The donor's level 3 creates a thousand "virtual satellites" and triangulates
# against them. Nothing was in orbit at those points. Here is what is.

load position from ledger

# Real satellites, propagated by the server from published orbital elements,
# as seen from your folded position right now.
satellites show

# The weather feed, at the provider's own grid cell. Asserted context: the
# provider says so, and nobody here measured it.
atmosphere at here store sky
output sky.temperature_c
output sky.wind_ms

# And now the donor's step. It parses, it runs, and it declines — read why.
# Knowing where the satellites are is not knowing where you are.
triangulate with 4 satellites

# What you have instead is the estimate you already loaded.
position show
`;

const LEVEL_4 = `# Level 4 — Following a track
#
# The donor's level 4 initialises a tracking filter that no code implements.
# What can be done honestly with a track is to walk it, segment by segment.

track delivery {
   0:   0,  0
  10: 125,  4
  20: 250,  9
  30: 254,  9
  40: 256, 10
  50: 258, 10
  60: 380, 28
  70: 505, 52
  80: 628, 80
}
track show

# Speeds are plain numbers in metres per second: this language has no unit
# for them, so the script has to say so in words.
output "mean speed, m/s: " + track.mean_speed

# Walk the segments. A segment is the stretch between two consecutive points,
# so a track of N points has N - 1 of them, numbered from 0.
slow = 0
for i = 0 to track.count - 2 do
  if speed(i) < track.mean_speed / 2 do
    slow = slow + 1
    output "segment " + i + " crawled at " + speed(i) + " m/s, from t = " + time(i) + " s"
  end
end
output slow

# The whole-track features see the same stall as unevenness.
entropy into shape
output shape.variability

# ⚠️ What this does not say: that the vehicle stopped, or why. Three slow
# segments are three windows in which it moved little. A stop, a queue and a
# receiver that lost the sky all look like this.
`;

const LEVEL_5 = `# Level 5 — What this sandbox declines, and why
#
# Every line in the first half is from the donor's language and its central
# claims. Each one parses and runs. Each one comes back declined, with the
# reason and with what is offered instead. Nothing here is an error.

# "Virtual satellites" are declared, not launched.
satellite constellation GPS count=32 altitude=20200 km

# No instrument reads a molecular mode.
measure vibrational at here store reading

# …so the value that line would have stored does not exist.
emit reading

# These three numbers are real — they are features of the track.
track loop {
   0:  0,  0
  10: 30,  0
  20: 30, 30
  30:  0, 30
  40:  0,  0
}
entropy of loop into state
emit state

# But a place cannot be read back out of them. The donor's proof that it could
# was a table that returned its own input.
resolve position from state
resolve position from S(0.4, 0.5, 0.6)

# No pseudoranges, no fix — whatever number of satellites is asked for.
triangulate with 8 satellites

# A check that cannot fail is not a check.
validate circular closure rmse < 0.5 m

# And there is no surveyed truth to validate against.
validate position against known

# What stands in their place: the estimate folded from what was actually
# observed, with the uncertainty it actually has, and a test that can fail.
load position from ledger
position show
accuracy check target = 10 m
`;

/**
 * The levels, in order.
 *
 * `description` is two sentences: what the level does, and what it is careful about.
 */
export const TUTORIALS = Object.freeze([
  Object.freeze({
    id: "level-1",
    level: 1,
    grammar: "cynes",
    title: "Load and display",
    description:
      "Loads your position from the ledger and draws a small track typed into the script. If nothing has been observed the position stays unknown, and the lines that need it say so instead of using a default.",
    source: LEVEL_1,
  }),
  Object.freeze({
    id: "level-2",
    level: 2,
    grammar: "cynes",
    title: "Features of a track",
    description:
      "Computes how uneven, how fast and how winding two tracks were, and sorts them into regions you declare. These are the donor's S-entropy numbers under their real name: they describe the track and say nothing about the air.",
    source: LEVEL_2,
  }),
  Object.freeze({
    id: "level-3",
    level: 3,
    grammar: "cynes",
    title: "What is overhead",
    description:
      "Lists the satellites really above your horizon and reads the weather feed at your cell. Then it asks for a triangulated fix and shows why that is declined: knowing where satellites are is not knowing where you are.",
    source: LEVEL_3,
  }),
  Object.freeze({
    id: "level-4",
    level: 4,
    grammar: "cynes",
    title: "Following a track",
    description:
      "Walks a track segment by segment with a loop and finds where it slowed to a crawl. It reports slow windows, and is explicit that a slow window is not proof of a stop.",
    source: LEVEL_4,
  }),
  Object.freeze({
    id: "level-5",
    level: 5,
    grammar: "cynes",
    title: "What this sandbox declines, and why",
    description:
      "Runs the donor language's central claims — virtual satellites, position from S-coordinates, circular closure — and shows each one declined with its reason and its replacement. It ends with what stands in their place: the folded estimate and a check that can fail.",
    source: LEVEL_5,
  }),
]);

export function tutorialById(id) {
  return TUTORIALS.find((t) => t.id === id) ?? null;
}
