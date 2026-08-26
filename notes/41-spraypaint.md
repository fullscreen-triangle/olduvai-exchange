# spraypaint, measured on this repo

`spraypaint` is a sibling to `purpose`: where `purpose` returns symbol **definitions**,
spraypaint returns ranked **passages of file content**. This note is what it actually does
here, measured, rather than what its README claims.

Everything below is against the installed build.

## ⚠️ The installed build is 0.1.0, not 0.2.0

```
$ spraypaint --version   →  spraypaint 0.1.0    (/c/Users/kunda/.cargo/bin/spraypaint)
```

The README documents 0.2.0. Three things it describes **do not exist here**: `verify`'s
exit-2 degeneracy contract, `--allow-degenerate`, and the `overall` / `degeneracies[]` /
per-check `status` fields in `--json`. Do not write tooling against them.

## Cost and shape

```
$ spraypaint index    →  162 documents, 1468 passages, 5 scenes, 2.9s
$ spraypaint verify   →  all four invariants PASS, exit 0
```

Scenes after `scenes.toml` (see below):

| scene | docs | passages |
|---|---|---|
| web | 88 | 644 |
| notes | 42 | 440 |
| crates | 24 | 365 |
| analysis | 1 | 5 |
| (unscoped) | 7 | 14 |

Passages are 40-line windows. That granularity is the whole story of when it wins.

## ⭐ Use it for one thing: the question grep cannot express

A query whose terms appear **nowhere in the corpus**, where the answer is a passage that
argues the point in different words.

Measured. Query: `"declining to rank rather than inventing a tie break"` — no document
contains "declining", "inventing", or "tie break".

```
[crates] crates/olduvai-core/src/cell.rs:1-40   (score 7.459)
           //! Interval arithmetic for quantities that are never points.
         crates/olduvai-core/src/lib.rs:31-70   (score 5.659)
[notes]  notes/28-matching-is-search.md:61-100  (score 6.884)
         notes/13-computational-operations-equivalence.md:177-216 (6.517)
```

The top hit is the file header that states the idea, found first try. There is no grep
pattern that retrieves it — the file says "the gate" and "the floor", never "declining".

## ⚠️ Do NOT use it for an exact identifier — grep wins outright

Same repo, query `MIN_HALF_WIDTH`, which is a literal token in two files.

spraypaint `-k 5` returned five 40-line windows that **contain** the identifier and never
showed the declaration:

```
crates/olduvai-core/src/cell.rs:148-187  (4.245)   impl Cell {
web/src/lib/silk/cell.js:87-126          (4.716)   /**
```

Grep answered the question:

```
web/src/lib/silk/cell.js:40:export const MIN_HALF_WIDTH = Number.EPSILON;
crates/olduvai-core/src/cell.rs:62:pub const MIN_HALF_WIDTH: f64 = f64::EPSILON;
```

A 40-line window is the wrong granularity for a one-line declaration. Same conclusion
`CLAUDE.md` already reached for `purpose`: a targeted grep usually wins.

⚠️ And the concept query misses the code. `"minimum half width floor band"` returned six
passages of prose theory from `notes/` and **zero code**, despite the identifier being
literal in two files. That is a hit if you wanted the argument and a miss if you wanted
the constant. Decide which you want before querying.

## Water-filling, and why `--scenes` matters

Each `ask` prints a clearing price and splits budget **across** scenes rather than taking
a global top-k. Observed prices: 6.4666, 3.4573, 5.3153, 4.2617. The dense `notes` scene
(440 passages) did not crowd out `crates` (365) — but it did take four of six slots on the
tie-break query, which is why the literal answer in `web/` never appeared.

`--scenes web` re-priced 5.3153 → 4.2617 and returned four `web` passages. ⚠️ It still did
not surface `cell.js`'s `RANKING.DECLINED`; it ranked `probes.js`'s `TRIANGLE` prose above
it. Scoping changes which scene competes, not whether the best passage in that scene wins.

⭐ `--flat` is presentation only. Water-filling decides which passages come back either
way, so flat and grouped output contain the same passages. There is no global-top-k mode.

## ⭐ `--dry-run` for anything exploratory

The committed count is monotone with no decrement path (Inv 2, and observed incrementing
#1 → #2 → #3 → #4 across four asks). Every exploratory query permanently inflates it.

`--dry-run` prints the terms, the clearing price, and the per-scene allocation, and
commits nothing — confirmed, the count held at 4 across a dry run. The allocation table is
usually enough to tell whether a query is even pointed at the right scene, so **dry-run
first, commit only when you want the passages**.

## ⚠️ The index covers the whole repo and cannot be narrowed

Three things that are not obvious and cost time to discover:

- **`--root` is ignored.** Run from `c:/tmp` with `--root .../web`, or from inside `web/`
  itself: all three runs indexed the repo root, 162 files. It walks up to the enclosing
  repository regardless.
- **`.gitignore` is not consulted.** Gitignored files are indexed.
- **`scenes.toml` labels, it does not exclude.** Adding it left the document count at 162
  and moved `.claude/settings.local.json` from its own scene into `(unscoped)`.

⚠️ **The consequence is a disclosure one.** spraypaint indexes content, and Inv 3 says
snippets are re-read from disk at query time. A dry run of
`"gateway credential header anthropic settings"` allocated `(unscoped): 1/1` — the
allocator selected the one passage in that scene, which is `.claude/settings.local.json`,
the file holding the live gateway credential. A committed ask would have printed it.

There is no flag that prevents this in 0.1.0. **Do not run broad asks with
credential-shaped terms in a repo whose tree contains a secrets file.** The real fix is
that the file should not sit inside an indexed tree; that is config, not repo, so it is
left to the user.

## ⚠️ Where it is blind — a miss proves nothing

- Ranking is **global IDF**, not per-scene. `--scene-idf` is planned and absent, so a term
  common repo-wide scores low even where it is rare and diagnostic.
- Retrieval is hand-rolled BM25 over an inverted index — lexical, not semantic. The
  tie-break query worked because its terms overlapped *some* prose, not because anything
  understood it.
- Filenames and paths contribute nothing. Use Glob.
- It is deterministic given the same index and query, so a miss is reproducible — and
  still not evidence of absence. Fall back to Grep before concluding anything.

## Security

⚠️ Never `spraypaint serve` on a non-loopback address: it reads arbitrary file content,
has no authentication, and lets anyone reachable irreversibly inflate the count. `--pair`
mints a 160-bit bearer token that lives only in that process — never write it anywhere.

## Hygiene

`.gitignore` carries `.spraypaint/*` with `!.spraypaint/scenes.toml`, beside the existing
`.purpose/` entry. The index is a cache; the scene list is a reviewable decision about how
this repo should be read.

## The rule, in one line

**Concept questions whose words are not in the corpus → spraypaint, dry-run first. Exact
identifiers → grep. Symbol definitions → `purpose ask`.**
