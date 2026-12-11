# Witness test fixtures

| File | Source |
|---|---|
| `kage-report.json`, `kage-align.json` | kage `schema/examples/` (commit ee2d034), unchanged |
| `gdw-*.request.json`, `gdw-*.answer.json` | geodcat-ap-plus-weather `fixtures/` (commit 7cb6e8e), unchanged |
| `gdc-container.json` | geodcat-ap-plus-consumer `docs/…/validation/results/dev/e5/container.json` (sighthound 4c2f982), trimmed: the first 6 geopoints, no increments, systems, internal variables or tracks |
| `finance-jurisdiction.request.json` | dcat-ap-plus-finance `fixtures/` (fourth-stomach), unchanged |
| `finance-jurisdiction.answer.json` | **constructed** from the outcomes the finance fixtures README lists; the refusal sentences are paraphrased |
| `tsuchi-report.json` | **constructed** from `schema/tsuchi.yaml`: tsuchi publishes no example report, and nothing was run |
