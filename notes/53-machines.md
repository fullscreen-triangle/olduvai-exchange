# 53 — Machines: Philharmonic inside the exchange

> *"take a careful look at the olduvai-exchange, and you will realise how much useful, this tool
> is in addition to the other tools there"*
>
> *"for heavy vehicles, this would be the perfect way to track machines for servicing"*

Philharmonic, a workspace of the verum repository, catalogues a vehicle by the life it has, and says
what each wearing part needs. This note records why the exchange needs that, what was built, and
what each piece rests on. The rule from note 39 holds: **a rejection names its replacement in the
same paragraph.**

---

## 1. What the exchange was missing

Every rail describes something around the work.

| Rail | What it holds |
|---|---|
| Position, Terrain, Weather, Crop weather | the ground and the sky over a holding |
| Tracks, Transport | a journey that was made, and one that could be |
| Foreman, Finance, Ledger | what was done in a season, and what it cost |
| Witness | whether a claim agrees with what several extensions wrote |

None of them holds the machine that does the work. The tractor that ploughs, the lorry that hauls
and the pump that irrigates appear nowhere, and three places already point at the gap:

- Note 45 §6 lists the haulage speed bracket as an authored number whose replacement is *"the
  participant's own vehicle"*. The exchange had no entry for a vehicle to take it from.
- Note 45 §7: *"A recorded haul over a lane is observed variance on that lane. Nothing yet
  carries one into the other."* A recorded haul is also observed wear on the lorry that made it.
- The Monitoring rail is gated on `sealed-sensors` (note 19), and no sealed sensor exists. An
  hour meter is the first instrument on a holding that counts by itself and that its keeper does
  not set.

⭐ The cost this closes is a specific one. A service missed in March is a breakdown in the second
week of harvest, and a consignment that was sold forward (note 16 §2.4) is then late. The season
record says the crop exists. Nothing said the machine that brings it in would run.

## 2. What is built

| Item | Where | Page |
|---|---|---|
| Philharmonic's core, as compiled (wasm-pack, commit `584ce41`) | `web/public/phm/`, loader `web/src/lib/phm/engine.js` | — |
| Machine kinds and their template parts | `lib/machines/templates.js` | Machines → Declaration |
| A recording read as a stretch of work | `lib/machines/work.js` | Machines, from Tracks |
| The fleet, kept in the browser and in a file | `lib/machines/store.js` | Machines → side bar |
| The report, its rows, its lineage, season clashes | `lib/machines/report.js` | Machines → Service |
| The workbench: three columns and a panel | `components/machines/` | `/dashboard/machines` |
| Tracks hands a container over | `lib/machines/handoff.js`, `TrackWorkbench.js` | Tracks → "Take it with you" |
| Witness reads a machine report | `lib/witness/adapters/phm.js` | Witness |

Tests: `node --test web/src/lib/machines/machines.test.mjs`. They start the **vendored** wasm
under Node, so the engine they test is the file the page loads, and `lib/vendored.test.mjs` checks
its SHA-256 against `ENGINE_BUILD`.

### 2.1 What had to change in Philharmonic first

Philharmonic counted a part's life in kilometres and months. A tractor is serviced by the
**running hour**, works standing still, and often has no odometer. So its core gained, in the
commits `8d54c59` and `584ce41` of `verum`:

- a third count: `life_hours` on a part, `Axis::Hours` on a wear factor, `annual_hours` on a use;
- **recorded work**: a meter's value on a day is its last reading plus the work recorded after
  that reading. A machine with no working dial is counted from its record alone;
- a **closure check** between two readings of one meter (§4);
- `philharmonic-wasm`, the same core with JSON in and JSON out.

⚠️ Those commits are on the local branch `philharmonic-exchange` of `verum` and are not pushed.
`ENGINE_BUILD` names a commit a reader cannot yet fetch.

## 3. A recorded journey is a stretch of work

The Tracks page analyses a recording and holds a *container*: ten-second windows, each with the
band of distance covered and a status saying whether two disjoint sensor sets agreed on it.
`work.js` reads two amounts from it.

**Distance** runs from the lower end of what was corroborated to the upper end of everything
carried. `track.js` keeps those two sums apart and so does this: the journey was at least the
first and at most the second. When a window has no band at all there is **no distance**, because
a sum with an unmeasured term is unmeasured.

**Hours** run from the time in windows whose band excludes zero, up to the whole length of the
recording. A machine that certainly moved was certainly running. An engine also idles, and
nothing in a recording rules out one that idled through every pause.

⚠️ No speed is chosen to call a window "stopped". Note 45 §2.2 gives the reason for Tracks and it
is the same here. The figure would be authored, and it would be the same for a receiver good to
3 m and one good to 30 m.

⚠️ The hours say nothing about the engine before the recording began or after it ended. That work
is not in the record, and the hour meter shows it at the next reading (§4).

What is handed from Tracks is the container as the engine wrote it, through `sessionStorage`
(note 49 §4). The Machines page keeps the two bands and the sensors' names. It does not keep the
coordinates.

## 4. The counts are held against each other

Between two readings of an hour meter there are up to three ways of knowing how long the machine
ran:

1. the **meter**'s advance;
2. the **record**: the work recorded between the two days;
3. the **fuel**: litres bought, divided by the litres burnt in an hour.

Philharmonic's `closure` returns each as a band and says whether every pair overlaps. Where two
part, it writes one sentence naming them:

> hour meter: between 2026-06-01 and 2026-06-08 the meter gives 80 h and the record gives 18 to
> 21 h; needs the missing work entered or the hour meter checked

The check is note 16 §2.2 applied to a machine: go round the loop, and if it does not close, the
routes disagree.

⭐ The check is also what makes the record worth more than a logbook. A meter wound back, a
machine hired out unrecorded and fuel that went somewhere else each show as a pair of bands that
part.

⚠️ **No β is authored.** `foreman::UNKNOWN_PRECISION_BETA = 0.20` is a no-alert band somebody
chose. Here two legs disagree when their bands are **disjoint** and at no other time, and the
widths are the legs' own: the range the keeper typed, the band the track engine returned.

⚠️ **Fuel bought is not fuel burnt.** The tank held something at each end, between nothing and
its capacity. So the fuel leg is widened by one tank each way, and it is **refused** until the
tank size and the hourly burn are declared. The refusal is a sentence in the Problems panel.

⚠️ **Coherence is not truth**, as the foreman view says of its own cycles. A typed reading, a
typed job and a typed fill that agree are three statements by one person. `adapters/phm.js`
carries each of them to Witness as `stated`: shown, never counted.

## 5. Standing, and what the page will not say

A part is `due` only when every value in its band says so, `not_due` only when none does, and
`inspect` in between. There is no "probably due", for the reason note 48 §2 gives for
"probably met".

Three things widen a band, and the page names each:

- **A template life.** `templates.js` carries wide defaults for five kinds of machine, every one
  `assumed`. ⚠️ They are not makers' figures. No citation is attached, because none was used to
  choose them. Typing the figure from the operator's manual makes that part `declared`. Note 48
  §2.1 set the same rule for crop thresholds.
- **A share not stated.** A part that wears faster in dust needs the share of work done in dust.
  Left empty, the share is anywhere from never to always.
- **A ranged entry.** "6-8" hours is carried as that range.

⚠️ **The yearly figure is asked for and not defaulted.** It decides the day a part falls due. A
default would be a date nobody stood behind, so a machine cannot be added without the keeper's
own estimate, as a range. The engine drops it as soon as two readings a month apart, or a month
of recorded work, give a rate.

### 5.1 Seasons

The keeper names the weeks a machine cannot be spared. A part whose due window touches such a
season is listed with the day to service it by. ⚠️ The window is the engine's, from the earliest
day the part can fall due to the latest. A season touching any day of it is a clash. The rule
errs towards servicing early, which is the cheap direction.

## 6. What was not carried, and what replaces it

- **Philharmonic's server, accounts, sellers and leads.** That is a product for manufacturers and
  dealers, with its own deployment. *Replaced by:* the core only, in the tab.
- **Philharmonic's desk and its three-dimensional outline.** *Replaced by:* the workbench kit of
  the finance page, so the exchange has one way of laying out a record against its figures. The
  page is hosted `wide`, as Finance is in the interface of note 54, and is filed in the
  Exchange family of `lib/profile/items.js`.
- **A second implementation of the standing in JavaScript.** *Replaced by:* the vendored engine.
  `report.js` repeats one rule of it, which reading and which stretches a count uses, to mark
  rows. It never computes a figure from that rule.
- **A form that marks a typed row `observed`.** *Replaced by:* the Tracks hand-off as the only
  source of observed work, the rule the foreman form states for `weighbridge`.
- **A store on `olduvai-server`.** The fleet is in `localStorage` and in a file the keeper saves.
  *Replaced by:* nothing yet; see §8.

## 7. Authored numbers this added

| Number | Value | Where | What should replace it |
|---|---|---|---|
| Template lives and wear factors | see `templates.js` | Machines → Declaration | The operator's manual, typed by the keeper |
| Hand-off bound | 2,000,000 characters | `lib/machines/handoff.js` | — (the Witness shelf's bound) |

The hour and distance bands of a stretch carry no authored number. The rate fallback of 30 days
is Philharmonic's own, from before this note.

## 8. Checked, and not checked

Checked in Philharmonic: its core (56 tests), its wasm crate (3) and its server (18), and
clippy with `-D warnings` on all three.

Checked here: the 765 web tests, 18 of them new; ESLint on the changed directories; and
`next build`.

Checked in a headless browser against the built application, with no `olduvai-server` running
and the session route answered by the test:

- A machine is refused without the keeper's yearly figure, then added and stood.
- A reading stands the hour-counted parts, and selecting a part marks the reading it rests on.
- A container left by Tracks is offered as work, counted once when handed over twice, and
  forgotten from `sessionStorage` once counted.
- A second reading that outruns the record is named in the Problems panel.
- A service restarts its part, a season flags a due window, a typed life becomes `declared`.
- The fleet survives a reload, the report is saved, and Witness reads it as a machine report.
- The page fits a phone 390 px wide without scrolling sideways.

⚠️ **The Tracks button itself was not clicked.** The walk writes the container into
`sessionStorage` as that button does. A real recording, analysed on Tracks and handed over, has
not been through the page. ⚠️ Nothing was checked on the server.

### 8.1 A page's state belongs in the fragment

`pages/_app.js` keys a page on `router.asPath`, so a page whose **query** changes is unmounted
and mounted again. The workbench first kept its machine, view and selection in the query, as
Finance does. Each selection then reloaded the whole page, and the query written on arrival
could chase its own remount: in three runs of eight the page went blank. The state is now in the
address's fragment, written with `history.replaceState`, which the router does not see.
⚠️ Finance writes its view and selection to the query in the same way and was not changed here.

## 9. Open

- ⬜ **A store on the server.** An account that moves to a new phone finds no machines. It needs
  a route in `olduvai-server` that keeps one document per account, and the participant's consent
  to the record leaving the tab.
- ⬜ **Transport still asks for a speed bracket.** A lorry in the fleet could give it (note 45
  §6). Nothing carries one into the other yet.
- ⬜ **Service is not a cost in Finance.** An act has a day and a part; with its outlay it would
  be a step of a lot, and the embodied cost of a tonne would include the machine that moved it.
- ⬜ **Seasons are typed.** A crop-weather profile already holds a sowing date and stages; the
  harvest window could be handed over.
- ⬜ **The foreman's activities do not name a machine.** `planted`, `sprayed`, `harvested` and
  `dispatched` are each some machine's work. A step that named one would be a fourth leg.
- ⬜ **tsuchi and kage.** A recording of an engine before and after a service is a report Witness
  already reads. Nothing ties one to a service act yet.
- ⬜ **Nothing is pushed or deployed.** The branch `machines` is local, in a worktree under
  the repository's own agent-worktree directory, one commit ahead of `sighthound-carry-over`.
