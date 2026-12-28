# 59 — Terrain from the terrain extension

The ground at the profile's place is read by `geodcat-ap-plus-terrain`, cell by cell, and drawn
by that extension's rules. Note 57 listed the extension as declared and not mounted. It is
mounted now.

## 1. What was wrong

The Terrain page asked a weather provider's elevation service for 81 heights, nine by nine, on
a model of 90 m, and drew them as a flat grid. The scene drew the same heights as a surface.
Neither used the terrain extension, although the registry named it.

On 27 Dec 2026 the extension gained a reader for elevation rasters and a view that draws them
(its commits `2d155d7` and `a7fe677`). Before those it held arithmetic and constructed
examples, and read no file.

## 2. What the extension gives for Skukuza

The exchange asks it for a window of 128 by 128 cells around the place, which is at
25.0197 degrees south and 31.4969 degrees east. The cells are those of the Copernicus
elevation model of 30 m, the instance its licence calls "Global 30m". Read on 28 Dec 2026:

| | |
|---|---|
| Cells | 16,384, each 28 m across and 31 m down |
| Ground covered | about 3.6 km by 4.0 km |
| Measured by the radar | 16,384 |
| Edited or filled from another model | 0 |
| Heights | every interval lies between 310.1 m and 374.4 m |
| Inner cells whose drainage the intervals decide | 1 of 15,876 |
| Time to read | 5 s to 9 s the first time; kept afterwards |

A height is the top surface: the ground, or what stands on it. It is kept as whole counts of
one decimetre, as an interval: the file's value give or take 4 m.

## 3. How it is mounted

The extension is started as a program. Nothing of its arithmetic is repeated in this
repository.

1. `scripts/build-terrain-engine.sh` sends the committed tree of the terrain checkout to the
   server, builds its command `gdt` there, and installs it as `/usr/local/bin/gdt`. The commit
   and the digest of the binary are recorded in `web/src/lib/api/gdt.js`.
2. `web/src/lib/gdt/record.js` writes a terrain script for the place. It names the tile of one
   degree that holds the place, and that tile's filling mask.
3. `web/src/lib/api/gdt.js` fetches the two files from the public bucket of the model, once,
   and runs `gdt run --json` on the script. The request to the bucket names the tile and not
   the place.
4. The engine's answer for 16,384 cells is 23 MB of JSON. The page is sent the counts, the
   statuses and the drainage as arrays, about 290 kB. A test holds the two to each other: what
   is drawn from the arrays is what is drawn from the whole answer.
5. The elevation model is a record of the catalogue, `copernicus-glo30`, and is asked for as
   `/api/sources/copernicus-glo30?at=lat,lon`.

A place near the edge of its tile gets a smaller window, of 64 or 32 cells a side, because the
extension reads a window from one file. When no window fits, the page prints the extension's
own refusal.

## 4. How it is drawn

The rules are the extension's. They are ported from the scene rules of its interface to
`web/src/lib/gdt/scene.js` and held to the extension's own tests.

- A cell is a box. Nothing is drawn between cells: no slope and no smoothing.
- A box is solid up to the lowest height its reading leaves. From there to the highest it is
  translucent: that part is what is not known.
- A cell nothing was read of is an outline.
- A coarser level holds exact sums: 32 by 32 cells, then 8 by 8.

The Terrain page draws the boxes with a choice of level, of colouring (height, status,
drainage) and of relief. Pointing at a box names its cell. The page prints the factor by which
heights are drawn taller than true, about 16 at Skukuza. Under the drawing it prints the
script, what the engine said to each statement, the SHA-256 of the file, the commit of the
engine and the notice the licence requires.

The scene's ground, a field wide, is the same cells. A district wide it is still a surface
thinned from map tiles, because a window of the extension covers 4 km and a district is 32 km.

## 5. What it does not draw

The extension was written for terrain records, not for this exchange. Four things a reader may
expect are absent.

- **Watercourses.** The extension says where a cell drains only when the intervals decide
  which neighbour is lowest. With a band of 4 m, neighbouring cells of 30 m around Skukuza
  overlap almost everywhere, so it decides one cell. The Sabie River is in the heights and is
  not marked.
- **The water mask.** The tile comes with a mask of rivers and dams. The extension has no
  reader for it (its gap G7).
- **Roads, buildings, vegetation.** They are not in an elevation model. The extension holds a
  file of OpenStreetMap for one of its experiments and draws nothing from it.
- **Two models compared.** The extension compares two grids over regions that are whole cells
  of both. Only one model is read here.

## 6. What is the exchange's choice

Three things in the script are not the extension's. Each is copied from the extension's own
example of the Hambach mine.

| Choice | Value | Why it matters |
|---|---|---|
| The floor | 1 dm | one count of height |
| The band | 4 m | The product quotes "below 4 m" at a coverage of 90 %. It is entered as quoted. The extension has not decided by how much a quoted band is widened first (its gap G5). The band decides how much drainage is settled |
| The filling mask | 2 is measured, 1 and 3 to 9 are computed | which cells count as observations |

## 7. What is left open

- **A narrower band.** The product also quotes a relative accuracy between neighbouring cells,
  which is tighter than 4 m. The extension has no term for a relative band. With one, drainage
  around Skukuza might be settled. Whether to add such a term is a question for the extension,
  not for the exchange.
- **A reason that uses the ground.** No reason reads `surface_height` yet. The registry entry
  says what the extension gives, so a reason about water or about where animals gather can
  bind it.
- **The engine is on the server, outside the repository.** A new server needs
  `scripts/build-terrain-engine.sh` run once. Without the engine the Terrain page says that it
  is not installed, and the scene falls back to the coarser ground and says so.
- **The nine tools, the columns and the catalogue view** of the extension are not used.

## 8. What was checked

- `node --test` over `web/src`: 811 tests pass. 17 are new: the extension's six tests of its
  drawing rules, and the script, the tile, the compact record and the scene's ground.
- The extension's command, built on the server from commit `a7fe677d59db`, with
  SHA-256 `dc027bc2fb70…77178`.
- The staging build `dfb7008e2292` in Chrome at 1360 by 900 and at 390 by 844, signed in.
  The Terrain page answered with 16,384 cells and drew them. It named the cell under the
  pointer and listed 1,024 cells at the coarser level. The scene of the Terrain page and of
  the Profile page stood on the same cells. No page error, and no overflow at phone width.
- Not checked: a real phone, and a browser signed in on the live site.
