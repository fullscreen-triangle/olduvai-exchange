"""Write kage.json: a small image pair and what kage's own change test says of it.

Run from a checkout of kage (gitlab.com/k.sachikonye/kage), which provides `kage.change`:

    uv run python <path-to-this-file> <path-to-kage.json>

The pair is made up, with a planted change and some unread pixels, so that every branch of the
test is exercised: the envelope at r = 1 and at r = 0.5, the gain from tiles and unit gain, a
tolerance by block side, noise given as one pixel's σ and measured per level, and untested
blocks. `change.test.mjs` runs the JavaScript port on the same numbers and requires the same
intervals and the same certified blocks.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np

from kage.change.decide import Pair, count_tests, decide
from kage.change.envelope import shift_envelope
from kage.change.gain import lower_median, tile_gain
from kage.change.intervals import threshold
from kage.change.noise import immerkaer


def plain(a):
    """Finite values to 12 significant digits (the test asks for agreement to 1e-9), NaN as null."""
    return [None if not np.isfinite(v) else float(f"{v:.12g}") for v in np.asarray(a, float).ravel()]


def main(out: Path) -> None:
    rng = np.random.default_rng(20261230)
    h, w = 42, 38
    yy, xx = np.mgrid[0:h, 0:w]
    ground = 0.12 + 0.04 * np.sin(xx / 7.0) * np.cos(yy / 9.0) + 0.02 * (xx > 24)
    x = np.round(ground + rng.normal(0, 0.004, (h, w)), 5)
    y = 1.03 * ground + rng.normal(0, 0.004, (h, w))
    y[10:26, 6:22] += 0.03          # a planted change of 16 × 16 pixels
    y[33:35, 30:32] -= 0.05         # and a small one
    y = np.round(y, 5)
    x[5, 30] = np.nan               # unread pixels
    y[30, 3] = np.nan
    sizes = [1, 2, 4, 8, 16]
    n = count_tests((h, w), sizes)
    cases = {
        "white_r1_tiles": dict(sigma=0.004, kw=dict(tau={s: 0.02 for s in sizes}, tile_px=16, r=1.0)),
        "white_r05_unit": dict(sigma=0.004, kw=dict(tau=0.04, tile_px=None, r=0.5)),
        "measured_r1_tiles": dict(sigma=None, kw=dict(tau=0.0, tile_px=32, r=1.0, offset=(-0.001, 0.001))),
    }
    result = {}
    for name, c in cases.items():
        levels = decide(Pair(x, y, sigma_x=c["sigma"], sigma_y=c["sigma"]), sizes, 1.0, n, **c["kw"])
        kw = dict(c["kw"])
        if isinstance(kw.get("tau"), dict):
            kw["tau"] = {str(k): v for k, v in kw["tau"].items()}
        result[name] = {
            "sigma": c["sigma"],
            "options": kw,
            "levels": [
                {
                    "size": lv.size,
                    "k": lv.k,
                    "lo": plain(lv.lo),
                    "hi": plain(lv.hi),
                    "certified": [int(v) for v in lv.certified.ravel()],
                    "tested": [int(v) for v in lv.tested.ravel()],
                }
                for lv in levels
            ],
        }
    lo, hi = shift_envelope(x, 4, 0.5)
    commit = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    fixture = {
        "made_by": "web/src/lib/change/fixtures/make_kage_fixture.py, run in a kage checkout",
        "kage_commit": commit,
        "w": w,
        "h": h,
        "x": plain(x),
        "y": plain(y),
        "sizes": sizes,
        "eps": 1.0,
        "n_tests": n,
        "immerkaer_x": immerkaer(x),
        "lower_median": lower_median(np.array([3.0, 1.0, np.nan, 2.0, 5.0])),
        "tile_gain_4": plain(tile_gain(np.arange(16.0).reshape(4, 4) + 1, np.full((4, 4), 2.0), 2)),
        "thresholds": {str(m): threshold(m, 1.0) for m in (1, 10, 1000, 786384, 22368256)},
        "envelope_4_r05": {"lo": plain(lo), "hi": plain(hi)},
        "cases": result,
    }
    out.write_text(json.dumps(fixture), encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size} bytes), kage {commit[:7]}, n = {n}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
