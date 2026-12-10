# Finance data

The declared tables `olduvai-server` hands to `dcat-ap-plus-finance` (see `src/finance.rs`).
Every request lists the files it used with their SHA-256 digests, and every receipt keeps
their bytes, so an answer can be recomputed from the receipt alone.

| File | What it declares | Status |
|---|---|---|
| `conventions.json` | the methods of the place check: accuracy multiple, error budget, fault bound, margin cap | adopted verbatim from `dcat-ap-plus-finance` 0.1.0 |
| `regions.csv` | the regions a levy is set for, as WKT polygons (CRS84, lon lat) | ⚠️ illustrative: two rectangles split at 29.5° E around the seed position; not any council's boundaries |
| `tax_rates.csv` | the levy per tonne on each activity class, per region | ⚠️ illustrative: no schedule has been adopted |
| `sensors.csv` | what each observation channel depends on | the browser's GPS and the tower lookup both run on the participant's handset, so they are one source |
| `exchange.json` | the currency of outlays and levies, and which files are illustrative | |

⚠️ Replace `regions.csv` and `tax_rates.csv` with the declared table of the body that sets
the levy before any figure from them is shown as owed. Until then every page that uses them
says they are illustrative, because `exchange.json` lists them so.

A participant may add sensor dependencies to a request (a buyer's terminal on the buyer's
account, say). Additions can only merge sources; nothing a participant sends can make two
sensors independent.
