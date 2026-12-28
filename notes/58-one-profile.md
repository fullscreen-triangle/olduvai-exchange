# 58 — One profile

The exchange has one profile. It is Skukuza, in Kruger National Park, and every item, every
reason and every extension assembled at run time is for it.

## 1. What was wrong

Note 54 kept a book of profiles in each browser and reported every item for the selected one.
The form that wrote a profile opened with the sentence "Weather for maize production near
Gaborone". Note 57 then built the reasons for Skukuza, and added Skukuza as a button on the
Profiles page.

A participant who had written the default profile was therefore shown Gaborone on the weather,
terrain, satellites and traffic pages, and Skukuza only after pressing the button. The tools
were working toward two places.

## 2. What changed

| Before | Now |
|---|---|
| A book of profiles in `localStorage`, one selected | One profile, `PROFILE` in `web/src/lib/profile/store.js` |
| A profile written from a sentence, a geocoder and a crop template | Nothing is written: the profile is the exchange's |
| A profile chosen in the bar | The bar names the profile and links to its page |
| `/dashboard/profile` wrote, kept and removed profiles | It sets the one profile out |
| A page with no profile refused and asked for one | No page waits for a profile |

The place is in `web/src/lib/reason/example.js`. The profile is a place alone: it requires
nothing of the weather.

The Profile page has three tabs.

- **Profile**: the place, the items reported for it by family, and the records catalogued for
  it with whether the exchange reads each yet.
- **Scene**: the profile's ground with its layers.
- **RDF**: the profile in the Resource Description Framework (RDF), as a `prof:Profile`.

The book's arithmetic and the hook that read it are removed from `web/src/lib/profile/`:
`added`, `removed`, `selecting`, `parseBook` and the rest. A book an earlier build kept under the
key `olduvai.profiles.v1` is no longer read, and is left in the browser.

The pages under You are unchanged. They report where the participant is, which a declared
place cannot stand in for.

## 3. What this leaves open

- **Requirements decides nothing.** The item checks a forecast against what a profile requires
  of the weather. The one profile requires nothing, so its report says so. Its Scene, RDF and
  "Every tool" tabs still answer. The check is kept in the code; whether the item stays, or
  Skukuza is given requirements through a reason, is not decided.
- **Economics and Advisories read a crop.** The profile has none. Both were already not
  connected.
- **The crop templates are not reachable from a page.** `buildProfile` and the editor remain in
  the code, used by the Requirements check and its tests.
- **A second place.** Changing the place is one constant. Reporting for two places at once is
  what this note removed.

## 4. What was checked

- `web/src/lib/profile/profile.test.mjs`: there is one profile, it is frozen, the book's
  functions are gone, and every catalogued record covers the profile's place.
- The web tests pass, 794 of them.
- On the staging build, in Chrome, at desktop and phone width, with a Gaborone book from the
  earlier build planted in the browser. Twelve pages were opened.
  - No page named Gaborone, and the bar named Skukuza with no list to choose from.
  - Conditions, Terrain, Satellites and Traffic each said they were centred on 25.0197° S,
    31.4969° E, and every feed was asked for that place and no other.
  - The Profile page listed 8 items and 5 records, and its scene drew.
  - No page overflowed at 390 px, and the background stayed near-black.
