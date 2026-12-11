/**
 * Finding a page of the dashboard by what it is called or what it is for.
 *
 * The rails hold some thirty entries across two sidebars, and a participant who wants
 * "the place where my receipts are" should not have to know it sits on the right rail under
 * Process. This searches the manifest in `lib/navigation.js` — the same records the sidebars
 * render — so a page cannot be findable here and missing there, or the reverse.
 *
 * Every word typed must begin a word of the entry's label or blurb (a prefix, so "rec" finds
 * Receipts). A label hit outweighs a blurb hit. There is no fuzzy matching: a misspelt word
 * finds nothing rather than something, which is the same choice `plan.js` makes about
 * commodity names. Ties keep the manifest's own order.
 */

const WORD = /[\p{L}\p{N}]+/gu;

export function words(text) {
  return (String(text ?? "").toLowerCase().match(WORD) ?? []).filter(Boolean);
}

const LABEL_WEIGHT = 3;
const BLURB_WEIGHT = 1;
/** A query word that is a label word in full, not only its start. */
const EXACT_BONUS = 1;

/**
 * Rank `entries` (`{href, label, blurb, …}`) against `query`. Returns the entries that match
 * every query word, best first, each with its `score`. An empty query returns nothing.
 */
export function searchPages(query, entries) {
  const terms = words(query);
  if (terms.length === 0) return [];
  const scored = [];
  entries.forEach((entry, order) => {
    const label = words(entry.label);
    const blurb = words(entry.blurb);
    let score = 0;
    for (const t of terms) {
      const inLabel = label.some((w) => w.startsWith(t));
      const inBlurb = blurb.some((w) => w.startsWith(t));
      if (!inLabel && !inBlurb) return;
      if (inLabel) score += LABEL_WEIGHT + (label.includes(t) ? EXACT_BONUS : 0);
      else score += BLURB_WEIGHT;
    }
    scored.push({ ...entry, score, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map(({ order, ...rest }) => rest);
}
