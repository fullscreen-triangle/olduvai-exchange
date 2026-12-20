# 54 — Items are reported by profile, in the extensions' interface

> *"items should be reported by profile … copy the ui from the geodcat-ap-plus-consumer and
> the dcat-ap-plus-weather extensions … you need to generate the ui that generates information
> per profile … add some react-three-fiber … to visualise weather layers, traffic layers or
> satellites and terrain"*

Three things changed, and each depends on the one before it. A profile is now kept and
selected, and the pages that describe a place report for it. The exchange's interface is the
one the two extensions use. A profile has a scene, where its items are layers over its ground.

---

## 1. Items are reported by profile

### 1.1 What was wrong

Note 48 made a profile a schema: a place, a season in stages, and what a crop needs of the
weather in each. Only the Crop weather page used it, and only while that page was open.
Every other page was drawn around the participant's folded position. A grower in one town
who wrote a profile for a field in another got a weather report for the field, and a terrain,
a sky and a traffic page for the town.

### 1.2 What a profile is now

- **Kept.** `web/src/lib/profile/store.js` is a book of profiles with one selected, in the
  browser's `localStorage`. `useProfiles.js` is the hook every page shares.
- **Chosen in the bar.** The selector at the top of every dashboard page is the profile the
  pages report for.
- **Written on its own page.** `/dashboard/profile` took the first two steps of the old Crop
  weather page: a sentence read for a crop and a place, the place chosen from the geocoder's
  candidates, the template edited. A profile can also be a **place only** (a depot, a market,
  a route end), which requires nothing of the weather.

⚠️ The book is in the browser and nowhere else. Note 48 records that the exchange's server
sees neither the place nor the crop of a weather profile, and keeping profiles on the server
would end that. A profile therefore does not follow an account to another device. The
Profiles page downloads one as JSON and opens one from a file.

⚠️ `/dashboard/profile` was a gated page, "your entry, address and per-field provenance",
waiting on participant identity. Accounts answered that (note 51) and the entry is the Account
page. The address now holds what the word has meant here since note 48.

### 1.3 Which pages are items, and what they are asked

`web/src/lib/profile/items.js` lists them. An item has a question, a method, the profile's
values it reads, and the layer of the scene it is drawn in.

| Family | Item | Asked of | For the profile's place |
|---|---|---|---|
| Weather | Requirements | Open-Meteo's ensemble and the weather engine, in the browser | as note 48 |
| Weather | Conditions | `/api/feeds/weather?at=` | the provider's grid cells round it |
| Ground | Terrain | `/api/feeds/terrain?at=` | elevation samples round it |
| Sky | Satellites | `/api/observe/satellites?at=` | what is above it now |
| Roads | Traffic | `/api/feeds/traffic?at=` | incidents in a box round it |
| Markets | Economics, Advisories | not connected | a refusal, as before |

Two families are **not** about the profile and are listed apart: **You** (Position, GPS,
Flights: observations of where the participant is) and **Exchange** (the exchange's own
record). A page added to the manifest and filed in no family is listed under Exchange, so it
is never unreachable (`listedFamilies`).

### 1.4 ⚠️ A declared place is not an observed position

The weather feed's header refused a coordinate from the query string, for a stated reason: a
grid drawn round a place nobody observed looked exactly like one drawn round a measured
position. That objection is answered, not overridden.

- `lib/api/locate.js` takes `at=lat,lon` only from a caller that allows it (the three feeds).
  A route from the holding still starts where the participant is.
- The answer says so: `centre.declared: true`, and no sigma. The page prints a `declared
  place` badge, and "the profile's place, declared" beside the coordinates.
- Nothing a profile says enters the position log.
- ⚠️ The account is confirmed with the server in that branch. The folded-position branch
  confirms it by asking for the position; the declared branch asks the server nothing else,
  so without the check a made-up cookie would have spent the exchange's provider keys.

### 1.5 The sky over a declared place is a route of its own

`GET /v1/observe/satellites` answers *what does this source say about where I am*, and folds
a region into the participant's log on its first call. A profile's place may be in another
country. So the engine has `GET /v1/sky?lat=&lon=`
(`crates/olduvai-server/src/routes.rs:sky`): the same pass list and sky geometry for an
observer at the place given, and nothing folded. It has no default place. A missing or
unreadable coordinate is `422`, never the sky over somewhere else.

---

## 2. The interface is the extensions'

### 2.1 What was copied

| From | What |
|---|---|
| the weather explorer, `geodcat-ap-plus-weather/ui/src/app` | the bar; the list of families with their tools; the tool page: heading and badges, question, method, inputs on the left and the answer on the right; a quantity as a band with its width; a refusal as `label`, `blocker`, `needs` |
| GeoDCAT Studio, `geodcat-ap-plus-consumer/studio/src` | the workspace chosen in the bar (here, the profile); tabs under a heading; panels, tables, tags, buttons |
| both | the system's own type. ⚠️ Their palette was copied too and taken out again: §2.4 |

It replaces a fixed bar and two edge rails. The colours are the exchange's own (§2.4).

### 2.2 How

- **The palette is variables** in `web/src/styles/globals.css`. Tailwind's colour names
  (`dark`, `surface`, `light`, `primary`) read those variables, and so do the extensions'
  classes, so the two kinds of component share one set of colours.
- **The classes are in `web/src/styles/ext.css`, each with an `x-` in front.** The originals
  are called `.grid`, `.body` and `.top`. Loaded beside Tailwind, `.grid` would have restyled
  the forty components that use that utility.
- **The shell is `components/DashboardLayout.js`**: the bar with the profile selector, the
  list on the left, the page. Below 900 px the list is behind a Menu button.
- **A page is `components/RailPage.js`** with the pieces in `components/ext/parts.js`. A
  blocked page prints its gate as a refusal where the answer would be.
- **The short answer of an item is in `components/ext/answers.js`.** ⚠️ A feed returns many
  readings. What is printed is their lowest and highest, and what they range over ("across 25
  cells"). It is a spread across space, not an uncertainty about one value, and it is never a
  mean: a mean of twenty-five grid cells is a number no provider reported for any place.

### 2.3 What was not restyled

- ⚠️ **The finance workbench keeps its own editor-like interface.** It sits in the
  page's column with the list closed.
- **Components drawn in Tailwind classes were not rewritten.** The editor of a profile, the
  track workbench, the witness board and the sandbox took the new type through the
  variables. Their layout is their own.
- **The satellite photograph under the terrain samples** stays a photograph.

### 2.4 ⚠️ The colours were changed, and put back

This work first took the extensions' colours with their layout: a pale page or a dark one by
the reader's system, and a blue accent in place of the rust. That was a reading of "copy the
ui" that went further than what was asked. The owner asked why the colour had changed and
had the black restored: *"i want the old colour black but you can change the font and
everything else."*

So since 20 December 2026 the exchange is near-black at every system setting, with the seven
colours it had before (`#0a0a0b` page, `#141416` panel, `#c2703f` accent, and the rest), and
nothing follows `prefers-color-scheme`. The layout and the system type stay. The maps, the
charts and the two workbenches are dark by default again.

⚠️ The lesson is about scope: a request to copy an interface is a request about arrangement
until its owner says it is about colour.

---

## 3. A profile's scene

`components/scene/ProfileScene.js`, on react-three-fiber, behind the **Scene** tab of every
item. `lib/scene/geometry.js` is its arithmetic and is tested without a renderer.

| Layer | What is drawn | From |
|---|---|---|
| Terrain | a surface from a height raster, with holes where samples are missing | `lib/dendra/terrain.js`: tiles where a map token is set, else the keyless 9×9 samples |
| Weather | per grid cell: a tile coloured by temperature, a column for rain, an arrow for wind | the Conditions item's feed |
| Traffic | the box the provider was asked about, and each incident along its own line | the Traffic item's feed |
| Satellites | a dome of directions over the place, one mark per satellite | `/v1/sky` |

The item's own page hands over what it already fetched. Any other layer is asked for when it
is switched on.

### 3.1 ⚠️ What each drawing is, and is not

- **Nothing is drawn between weather cells.** A cell is a tile of its own ground extent with
  a gap round it, as `WeatherGrid` draws it. Only the terrain is a surface, because a height
  raster's neighbouring samples are adjacent ground.
- **A thinned terrain skips samples and averages none.** The caption says how many were
  skipped ("every 5th sample").
- **A rain column and a wind arrow are lengths on the screen**, not heights or distances on
  the ground. The caption gives the column's scale.
- **The arrow points where the air is going.** The provider gives where it comes from.
- **The dome is a direction, not a distance.** A satellite's range is on its page.
- **Heights are to scale unless the reader asks otherwise.** The Terrain page refuses
  vertical exaggeration. In three dimensions a flat district at 1× is a sheet, so 5× and 20×
  are offered, the scene starts at 1×, and the caption prints the factor whenever it is not 1.

### 3.2 What the feeds gained for it

- **Wind direction** in the weather feed (`wind_from_deg`). The feed had speed only.
- **An incident's line** in the traffic feed (`path`). The geometry was deliberately not
  requested while nothing drew it. It is thinned on the server to sixteen points.

### 3.3 Dependencies

`three` and `@react-three/fiber`. ⚠️ `three` is at `^0.163.0` because the model viewer on the
landing page requires that range; `0.160` installed locally and failed `npm ci` on the server.
The camera control is three's own `OrbitControls`.

---

## 4. What was checked

On a production build on the server, at the staging ports, signed in to a scratch account,
with two profiles in the browser (maize at Gaborone; Nürnberg as a place only):

| Check | Result |
|---|---|
| 18 page states at 1280 px and 18 at 390 px in the pale palette since removed (§2.4), 5 of each in a dark one | nothing past the screen, no console error |
| Conditions, Terrain, Satellites for Gaborone | answered, each with `declared place` |
| Traffic for Nürnberg | 82 incidents, drawn in the scene |
| Requirements for the maize profile | 2,304 statements from 384 hours |
| Requirements for a place only | refused: nothing is required |
| An item with no profile | refused: needs a profile |
| The scene with all four layers on, district scale | drawn, at both widths |
| Lint and the production build | clean |
| The engine's tests, with the new route's | 94 pass |
| Web tests of this work (`lib/profile`, `lib/scene`) | 16 pass |

⚠️ **Not checked:**

- **A real phone, and a real graphics card.** The scene was drawn by a software renderer in a
  headless desktop browser.
- **Rain.** No cell reported any on the day, so no column has been seen.
- **The keyless terrain** in the scene. The server has a map token, so the tile source
  answered every time.
- **Writing a profile through the form** in the browser pass. The two profiles were put in
  the browser's storage directly; the form's parts are the old Crop weather page's.
- **Every page in the restored colours.** After §2.4 a handful were looked at again on the
  staging copy, not all forty-six.

## 5. Open

- ⬜ **Profiles are per browser.** Keeping them with the account is possible and is a
  decision about what the server may know (§1.2).
- ⬜ **A profile has one place.** A haulier's profile is a route, and Traffic for a route is
  not a box round one end of it.
- ⬜ **Economics and Advisories are still not connected.**
- ⬜ **The weather layer is the provider's current conditions.** The forecast hours of the
  Requirements item are not in the scene.
- ⬜ **The assistant's sources** (`lib/ai/sources.js`) still read the folded position, not the
  selected profile.
