# 61 — Changes and growth: two captures of the ground, compared

Two pages compare two Sentinel-2 captures of the profile's ground. **Changes** asks which
blocks of the ground differ by more than the satellite, the air and the sun explain.
**Growth** asks the same of greenness and says whether each certified block greened or
browned. Both run one test, kage's, written in JavaScript in `web/src/lib/change/`.

Everything here was run for 25.0197 degrees south, 31.4969 degrees east on 30 Dec 2026.

## 1. What a change is

Two captures of one ground always differ. The satellite is not over exactly the same pixel,
the air and the sun are not the same, and the sensor adds noise. A **change** is a difference
that none of those *declared* differences explains.

For each block of the ground, at sides of 10 m to 640 m, the earlier capture says what the
later one may read if nothing changed:

    [lo, hi] = [g(1 − τ), g(1 + τ)] · [m⁻, m⁺]

- [m⁻, m⁺] is the least and greatest block mean of the earlier capture over every shift of
  up to one pixel.
- g is the gain between the captures: the lower median of block ratios over the window, or
  one.
- τ is the declared tolerance on the gain.

A block is certified when the later capture lies farther than k·σ outside that interval.
Here σ is the noise of the difference. The threshold k comes from a union bound over every
test made. So while the declared differences hold, at most ε = 1 block is expected to be
certified by noise alone over a whole comparison.

The window is 386 pixels of 10 m on a side, centred on the place in the tile's own grid. That
is one pixel of margin around six blocks of 64. The terrain's cells are not used, because
they are in degrees and the test needs blocks laid on one pixel grid. Changes tests 786,384
blocks over four bands (k = 4.84); Growth tests 393,192 band-blocks (k = 4.71).

### Greenness from the same intervals

Growth runs the test on the red and near-infrared bands, so each band has its interval and
its noise. The vegetation index is linear-fractional, so over a box where its denominator
stays positive its least and greatest values are at corners. The later capture's index is
held to the corners of the box [red ± kσ] × [near-infrared ± kσ]. Above the box is certified
growth, below it certified loss. Two bands are two tests a block, so the union bound is
unchanged.

The gain matters more here:

- **Held at one:** a window that greened as a whole after rain is growth everywhere.
- **Taken from the window:** only growth beyond the window's own counts. The page then names
  the two kinds "greener than the window" and "less green than the window", because a block
  of the second kind may still have greened.

## 2. The same test as kage's

`fixtures/kage.json` holds a small image pair with a planted change and some unread pixels,
together with what kage's own code (`kage.change.decide`, kage commit 5ef59de) said of it in
three settings. `change.test.mjs` runs the JavaScript on the same numbers. It requires the
same intervals to within 1e-9 and the same tested and certified blocks, and it gets them.
`fixtures/make_kage_fixture.py` makes the fixture again from a kage checkout.

## 3. Reading a capture

- **Four bands and the classification, by byte range.** For each capture the reader fetches
  the four 10 m bands and the 20 m classification, from the same storage and catalogue as
  the Predictions page. A comparison is kept for good; the windows are dropped once used.
- **Classes read.** A pixel is read when the classification calls it vegetation, not
  vegetated, or water. *Unclassified* is left out. kage's desert test found that its largest
  false changes were clouds the classification had missed, and *unclassified* is where the
  classifier did not decide.
- **The zero point is checked.** The catalogue's flag says whether the stored numbers already
  have their offset removed. kage found that flag wrong on a desert tile in 2022; here it is
  followed and then checked against the data. With the offset removed, the darkest 1% of
  clear blue numbers lies under 1,000; with it left in, none does. A capture whose numbers
  contradict its flag is not compared.
- **Same tile, a fifth clear.** Both captures must be on one tile of the grid, and at least
  20% of the window must be a clear view.

## 4. The tolerance, calibrated on this ground

`web/scripts/change-calibrate.mjs` uses kage's fixed rule (C6.2). It takes pairs four to six
days apart in May to September with under 1% cloud on the tile, and runs each at τ = 0. Per
band and block side, it declares the largest τ any block of any pair needed.

**kage's desert tolerance does not hold here.** On the pair of 15 and 20 August 2026 it
certified 39 blocks where at most one was allowed. They lay in red and near-infrared, in
clumps of trees along drainage lines and the river. In those bands trees and open ground
change their brightness by different amounts between two captures, which one gain for the
window cannot hold. A desert never shows this.

**Two pairs were left out, each for a change that can be pointed at:**

| Pair | What was seen |
|---|---|
| 16 → 21 Jul 2025 | A fire: the ground west of the track burnt, about a third of the window, and the track held as a firebreak. |
| 7 → 12 May 2026 | The river: the blocks that needed a large τ form one band along the Sabie's channel and nowhere else. |

A pair is never left out for needing a large τ alone. If it were, the rule would give
whatever one wanted.

**One season's tolerance does not hold the next.** Each season was calibrated alone and
tested on the six pairs of the other:

| Calibrated on | Tested on | Gain | Pairs within ε | Blocks certified |
|---|---|---|---|---|
| 2025 | 2026 | window | 1 of 6 | 1,642 |
| 2025 | 2026 | unit | 0 of 6 | 1,651 |
| 2026 | 2025 | window | 6 of 6 | 3 |
| 2026 | 2025 | unit | 6 of 6 | 1 |
| kage's desert | all 12 | window | 6 of 12 | 248 |
| kage's desert | all 12 | unit | 0 of 12 | 1,993 |

The late dry season of 2026 needed more than any pair of 2025. So the tolerance the pages use
is the largest need over both seasons' twelve pairs. Its promise holds for pairs like those;
the first row says how far that is from a promise for a season not yet seen. The page prints
that row beside the tolerance.

Calibrated τ for red, gain from the window:

| Side | 10 m | 20 m | 40 m | 80 m | 160 m | 320 m | 640 m |
|---|---|---|---|---|---|---|---|
| τ | 0.84 | 0.26 | 0.20 | 0.18 | 0.15 | 0.12 | 0.06 |

At 10 m a few single pixels changed in quiet pairs, probably vehicles or animals, so a
single pixel is certified only for a very large change.

**Tried and not kept: a gain per surface class.** Blocks were grouped by their greenness in
the earlier capture, with a lower median of ratios per group. In a run from a scratch script,
that lowered the late-2026 needs by about 40% at 40 to 160 m and did not lower
2025's, so the two seasons still disagreed.

## 5. What the pages found, with the calibrated τ

| Pair | Page | Answer |
|---|---|---|
| 16 → 21 Jul 2025 (the fire) | Changes | 31,850 blocks certified, all four bands; 12 of 36 at 640 m |
| 16 → 21 Jul 2025 | Growth, gain one | nothing certified; the window's index went 0.256 → 0.245 |
| 24 Oct 2025 → 19 Oct 2026 | Changes | 1,025 blocks; 17 of 36 at 640 m. Not inspected. |
| 23 Nov 2025 → 7 Jan 2026 (the rains) | Growth, gain one | index 0.28 → 0.65; growth at every block of 20 m and up except the river's sand; 36 of 36 at 640 m |
| 19 Oct → 8 Dec 2026 | Growth, gain one | index 0.33 → 0.28; nothing certified |

**A burn of dry grass is a change of brightness, not of greenness.** It darkens red and
near-infrared together, so the index hardly moves. Changes finds the burn; Growth correctly
does not.

**Growth sees large changes only.** Two bands' tolerances add up through the index, so it
may move 0.14 at 640 m and 0.29 at 80 m with nothing certified. The browning of late 2026
(0.05 in the median) is inside that.

A comparison takes 5 to 17 s the first time, almost all of it reading files.

## 6. What is left open

- **A tolerance that holds out of season.** The six pairs of 2026 bound 2025's six; nothing
  shows they bound 2027's. A longer record of quiet pairs is the remedy, and it raises τ.
- **Trees and open ground.** The largest needs were in clumps of trees in the late dry season.
  A gain that may depend on the surface is the declaration that would hold them. The one
  tried did not settle it.
- **Clouds the classification misses** are certified, correctly, as changes. kage found them
  to be the largest failure on a desert. Here no pair has been looked at for them.
- **Illumination.** kage's slope term is not applied. The sun moves little in five days, which
  is what the tolerance was calibrated over, and much more over a year.

## 7. What was checked

- 876 tests of the web application pass; 12 are new. The cross-check against kage's own code
  is one of them.
- ESLint passes on every new file, and Next's compiler compiles the new pages.
- When this note was first written the pages had not been run in a browser. The disk was too
  full for a build, and the routes need a signed-in account on `olduvai-server`. Every number
  above was computed by the same library and reader, called from a script.
- **Since run on the staging copy** (30 Dec 2026, commit `bedc248`, Chrome, signed in, at
  1360 and 390 pixels wide). Both pages listed 99 captures of tile 36JUT, chose a pair,
  compared it and drew their pictures and tables, with no failing request and no sideways
  overflow. A first comparison took 4 to 8 s.

| Page | Pair it opened on | Answer |
|---|---|---|
| Changes | 7 Jan → 28 Dec 2026 | 4,717 blocks certified over 786,384 tests (k = 4.84); 23 of 36 at 640 m |
| Growth, gain one | 31 Oct → 28 Dec 2026 | index 0.306 → 0.358; 7 blocks of growth, at 320 m and 640 m; no loss |

- The Predictions page now links its newest capture and the one used before it to both pages
  (`?a=…&b=…`). The registry (`web/src/lib/registry/extensions.js`) enters the test as kage's
  tools `change` and `growth`. No reason names them yet.
- **That link's first pair shows the open item on clouds.** For 23 → 28 Dec 2026, five days
  apart, Changes certified 2,278 blocks where one is allowed. The earlier capture had 64%
  cloud on the tile. The certified blocks lie along the window's west edge and around two
  dark patches of the earlier capture; the later one shows open ground there. That reads as
  haze and shadow the classification passed as clear, not as a change of the ground. It was
  judged from the picture only.
- Not checked: a real phone, and the pairs of the tables in section 5 through the page. They
  are older than the 420 days the page lists.
