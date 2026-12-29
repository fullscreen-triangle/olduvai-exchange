/**
 * When the next capture will be taken, from when the earlier ones were.
 *
 * # ⭐ The satellite is the clock
 *
 * Sentinel-2 flies an orbit that repeats exactly: after 143 turns in 10 days a satellite is
 * over the same ground at the same time of day. So the captures of a place by one satellite
 * are ten days apart to within seconds, and the next one is known as soon as the last is.
 * Nothing about the place is measured more precisely than this.
 *
 * It is not assumed, though. The record is asked: `passesOf` groups a place's captures by
 * satellite and time of day (a place on the overlap of two tracks is seen from both, at
 * times some minutes apart), and for each group measures how far every gap between
 * neighbouring captures was from a whole number of repeats. `kept_within_s` is the largest
 * such distance. A group that keeps its repeat to a few seconds over years has earned a
 * prediction to the second; one that does not is reported as it is.
 *
 * ⚠️ A satellite can stop serving a place (one flown past its planned life covers ground on
 * no fixed plan). A group counts as *live* only while its last capture is no older than one
 * repeat and two days, counted from the newest capture of any group.
 *
 * No network and no clock: `now` is given.
 */

/** The repeat of Sentinel-2's orbit, in days. Stated; `kept_within_s` is how well it is kept. */
export const REPEAT_DAYS = 10;

const DAY_MS = 86400000;
const SAME_TRACK_S = 300;

/**
 * `captures`: `[{time, platform}]`, every capture listed, clear or not. Returns
 * `{groups, next}`: each group `{platform, time_of_day, captures, last, live, kept_within_s,
 * gaps_checked, skipped}`, and `next` `{time, t, platform, basis, kept_within_s}` or `null`.
 */
export function passesOf(captures, now) {
  const groups = [];
  for (const c of [...captures].sort((a, b) => (a.time < b.time ? -1 : 1))) {
    const ms = Date.parse(c.time);
    const ofDay = (ms % DAY_MS) / 1000;
    let g = groups.find((x) => x.platform === c.platform && Math.abs(x.ofDay - ofDay) <= SAME_TRACK_S);
    if (!g) groups.push((g = { platform: c.platform, ofDay, times: [] }));
    g.times.push(ms);
  }
  const newest = Math.max(...groups.flatMap((g) => g.times));
  const out = groups.map((g) => {
    let worst = 0;
    let checked = 0;
    let skipped = 0;
    for (let i = 1; i < g.times.length; i += 1) {
      const gap = g.times[i] - g.times[i - 1];
      const repeats = Math.round(gap / (REPEAT_DAYS * DAY_MS));
      if (repeats < 1) continue;
      checked += 1;
      skipped += repeats - 1;
      worst = Math.max(worst, Math.abs(gap - repeats * REPEAT_DAYS * DAY_MS) / 1000);
    }
    const last = g.times[g.times.length - 1];
    const second = (ms) => new Date(ms).toISOString().slice(11, 19);
    return {
      platform: g.platform,
      time_of_day: second(last),
      captures: g.times.length,
      last: new Date(last).toISOString(),
      live: newest - last <= (REPEAT_DAYS + 2) * DAY_MS,
      kept_within_s: checked ? Math.round(worst * 10) / 10 : null,
      gaps_checked: checked,
      skipped,
      last_ms: last,
    };
  });

  let next = null;
  for (const g of out) {
    // ⚠️ A group that has kept its repeat only to minutes is not a clock, and is not used to
    // name an instant.
    if (!g.live || g.gaps_checked < 3 || g.kept_within_s > 60) continue;
    let ms = g.last_ms + REPEAT_DAYS * DAY_MS;
    while (ms <= now) ms += REPEAT_DAYS * DAY_MS;
    if (!next || ms < next.ms) next = { ms, platform: g.platform, kept_within_s: g.kept_within_s, gaps_checked: g.gaps_checked, from: g.last };
  }
  return {
    groups: out.map(({ last_ms, ...g }) => g),
    next: next && {
      time: new Date(next.ms).toISOString(),
      t: next.ms / DAY_MS,
      platform: next.platform,
      kept_within_s: next.kept_within_s,
      gaps_checked: next.gaps_checked,
      basis: `${next.platform}'s last capture of this ground (${next.from.slice(0, 19)}Z) plus whole repeats of ${REPEAT_DAYS} days`,
    },
  };
}
