# Physical quantity inspector and Spectacular Charts integration

**Application:** Skukuza experimental observatory.

**Scope:** General-purpose scientific visualisation and crossfiltering. This is a proposed extension, not documentation of an existing Spectacular API.

Reference: [Spectacular Charts Python package](https://pypi.org/project/spectacular-charts/). Verify the actual Python and TypeScript API before implementation.

## 1. Purpose

The physical quantity inspector is a context-sensitive interface that resolves a graphical representation to the scientific records underlying it. It is not merely a tooltip or metadata viewer.

A pixel on a satellite image, a point on a scatter plot, a cell in a subsurface volume, an orbital trajectory segment, an interval, an aggregate and a provenance node should all invoke the same inspector. The inspector must answer:

- What physical quantity is represented?
- What value, band or admissible set is reported?
- What subject, spatial support, time and reference frame does it concern?
- Which measurements, models, assumptions and transformations produced it?
- At what resolution and receiver floors was it obtained?
- Which independent observations support it, and which contradict it?
- Why is it admitted, excluded, contested or open?
- Which requirements remain unresolved?
- What additional derivations could be invoked from available quantities?

The crossfilter determines which records are selected; the inspector explains what those records represent. Domain engines, not the renderer or crossfilter, determine scientific validity.

## 2. Component architecture and interaction

```mermaid
flowchart TD
    A[Map / chart / scene] --> B[Selection and crossfilter]
    B --> C[Mark-to-record resolver]
    C --> D[Scientific quantity resolver]
    D --> E[Physical quantity inspector]
    E --> F[Observation records]
    E --> G[Derivation and model registry]
    E --> H[Evidence and provenance]
    E --> I[Decision and blockers]
    E -. explicit invocation .-> J[Domain engine]
    J --> K[New versioned scientific record]
    K --> B
```

1. A user selects or brushes a mark or region.
2. The renderer emits a stable view identifier and mark identifier or selection predicate.
3. The resolver maps the mark to the exact contributing records, including aggregates, resampled rasters and downsampled point clouds. Large selections may use a query handle rather than enumerating all IDs.
4. The scientific resolver retrieves quantity kinds, support, values, units, reference systems, uncertainty, basis, decision and provenance.
5. The inspector opens on demand as a side panel, floating surface or standalone view. Hover may present a small summary; explicit selection opens full inspection.
6. Selecting an input record or evidence node allows recursive inspection. Navigating upstream or downstream may highlight associated records across linked charts.
7. Users can pin records, compare multiple solutions, inspect an aggregate, or return to the original selection. Preserve record versions and the applicable crossfilter state.
8. Invoking a physical derivation is explicit. The domain engine produces a new record with provenance and decision; merely changing the display filter must not change scientific conclusions.

## 3. Inspection modes

| Mode | Behaviour |
|---|---|
| Single quantity | Inspect one physical quantity record |
| Single observation | Inspect all quantities from one observation |
| Multiple observations | Compare selected records and properties |
| Aggregate | Inspect the aggregation and contributing population |
| Spatial region | Inspect quantities applicable to a region |
| Temporal interval | Inspect quantities applicable to a period |
| Physical system | Inspect variables and constraints |
| Derivation | Inspect transformation inputs and outputs |
| Instrument | Inspect records from an instrument |
| Experiment | Inspect protocol, quantities, predictions and validation |
| Decision | Inspect admission, exclusion, contested or open status |

A mark may represent thousands of underlying observations. Do not equate one mark with one measurement.

## 4. Physical quantity identity

A stable record identifier must resolve the quantity kind, physical subject, support, reference system, basis and conventions. Record versions preserve the exact state at a given evaluation.

Temperature of air at two metres, radiometric land surface temperature, soil temperature at ten centimetres, brightness temperature and potential temperature are not interchangeable because they share a unit.

Use QUDT quantity kinds and units, CF standard names and domain vocabularies where applicable. Permit local definitions for uncovered concepts. A unit is not a quantity identity.

## 5. Proposed TypeScript record contracts

This is illustrative schema design, not existing library code. Referenced types represent domain-specific structures to be defined and validated.

```typescript
interface PhysicalQuantityRecord {
  id: string;
  quantityKind: string;
  subjectId: string;
  value: QuantityValue;
  unit: string;

  support: {
    spatial?: SpatialSupport;
    temporal?: TemporalSupport;
    spectral?: SpectralSupport;
  };
  reference: {
    crs?: string;
    verticalDatum?: string;
    timeScale?: string;
    referenceFrame?: string;
    conventions: string[];
  };

  basis: "observed" | "derived" | "declared";
  decision: "not-evaluated" | "admitted" | "excluded" | "contested" | "open";

  resolution: ResolutionRecord;
  uncertainty: UncertaintyRecord;
  receiver: ReceiverRecord;
  derivation?: DerivationRecord;
  provenance: ProvenanceRecord;
  evidence: EvidenceRecord[];
  validation?: ValidationRecord;
  blockers: BlockerRecord[];

  datasetVersion: string;
  recordVersion: string;
}

type QuantityValue =
  | { kind: "scalar"; value: number }
  | { kind: "interval"; lower: number; upper: number }
  | { kind: "interval-set"; intervals: {lower: number; upper: number}[] }
  | { kind: "vector"; components: number[] }
  | { kind: "tensor"; components: number[][] }
  | { kind: "circular"; arcs: AngularInterval[] }
  | { kind: "set"; values: string[] }
  | { kind: "distribution"; reference: string }
  | { kind: "region"; reference: string }
  | { kind: "field"; reference: string }
  | { kind: "unknown"; reason: string };
```

Use references to preserve multidimensional feasible sets and dependencies; do not silently flatten them into independent marginal intervals. A disconnected admissible set must not be reduced to a continuous interval unless labelled as an enclosing approximation.

## 6. Inspector display specification

### A. Quantity

Show definition, subject, value, unit, representation kind, basis and decision. Basis answers how the record arose; decision answers its status under a rule. Display bounds rather than silently choosing midpoints.

### B. Spatial and temporal support

Show geographic point, footprint, region or volume, altitude/depth, time interval, CRS, datum, time scale and relevant spectral support. A pixel acquisition and a thirty-minute flux average retain different supports.

### C. Resolution and uncertainty

Separate measurement, model, registration and numerical uncertainties, receiver floors, resolution and natural variability. They are not necessarily interchangeable or additive. State interval semantics and whether uncertainty is deterministic, statistical or unknown.

### D. Physical derivation

Show the equation, consumed inputs with their values and bands, conventions, assumptions, intermediate transformations, applicability and output. Every input should open its own inspector. Include original values when converted or transformed.

### E. Observational evidence

Show all competing or supporting solutions, bands, overlaps and exclusions. Visualise original sensor ancestry and shared reference dependencies. Do not infer independence from merely different datasets, computational implementations or compatible bands.

### F. Admission and exclusion

Expose the actual rule, eligible independent evidence, rejected paths, current outcome and reason. A compatible intersection is not automatically admission. If evidence is removed from the view, retain the original result or invoke a new explicit evaluation against a versioned subset.

### G. Provenance

Show originating sensors, dataset and acquisition identifiers, processing activities, model versions, engine versions, configuration digests and execution stamps. Support upstream ancestry traversal and downstream consumption traversal, preserving versions.

### H. Limitations and blockers

Show exactly what is unresolved: missing measurement, incompatible support, unavailable model, violated domain, lack of independent evidence or insufficient resolution. Preserve the refusal wording and proposed remedy from the engine.

### I. Available derivations

Discover possible transformations from the tool manifests and quantity registry. Distinguish:
- callable tool with all required inputs;
- callable but blocked by a missing requirement;
- potential relationship with an unimplemented model;
- successfully derived but not yet admitted.

Do not equate tool availability with identifiability.

## 7. Example inspector layout

```text
Atmospheric pressure                       [Open]
96.8–97.2 kPa                         Basis: derived
Illustrative values only — not Skukuza measurements

[Quantity] [Support] [Derivation] [Evidence] [Provenance] [Limits]

Solution A      96.5 ├────────┤ 97.2
Solution B           96.8 ├────────┤ 97.5
Intersection         96.8 ├───┤ 97.2

Quantity kind         Atmospheric pressure
Spatial support       Reference point
Temporal support      Declared epoch
Band width            0.4 kPa
Independent support   Not established
Model                 Hydrostatic
Receiver digest       Pending
Decision              Open

Governing relationship: ∂p/∂z = −ρg
Inputs: reference pressure, density profile, elevation, gravity
Blockers: independent pressure observation, profile registration,
          model error bounds and sensor ancestry
```

## 8. Scientific crossfiltering

Ordinary crossfiltering restricts rows. Scientific crossfiltering also restricts related heterogeneous records through declared registration rules. A satellite raster, atmospheric sounding, terrain raster and flux tower time series have different dimensions and supports; they need not be flattened into one table.

### Selection types

Record IDs; numerical predicates; intervals; spatial regions; temporal intervals; altitude/depth; spectral wavelength/frequency; instruments; quantity kinds; ancestry; decisions; experiments.

### Set-aware interval selection

For a valid closed nonempty band B = [l,u] and selected range F = [a,b]:

- **Possible:** B ∩ F ≠ ∅, equivalently l ≤ b and u ≥ a.
- **Certain:** B ⊆ F, equivalently l ≥ a and u ≤ b.
- **Excluded membership:** B ∩ F = ∅, equivalently u < a or l > b.

These are predicates on sets, not confidence levels or scientific admission outcomes. Missing, invalid and unknown bounds need a separate policy; do not automatically classify them as excluded. The same semantics can be generalised to geographical regions, temporal supports and circular intervals with proper topology.

### Cross-dataset registration

| Relationship | Meaning |
|---|---|
| same-record | Identical versioned record |
| same-subject | Same declared physical subject |
| spatial-intersection / containment | Overlap / containment of geographical support |
| temporal-intersection / containment | Overlap / containment of temporal support |
| within-distance | Declared geographical distance |
| within-time | Declared temporal separation |
| derived-from | Derivation ancestry |
| consumed-by | Transformation input relationship |
| same-quantity-kind | Equivalent quantity definition |
| shared-sensor | Common physical observational ancestry |
| independent-of | Independence established under a declared rule |
| constrains | Record restricts a quantity or state |
| contradicts | Declared incompatibility |

Spatial overlap does not establish physical equivalence or scientific independence. Every propagated selection must preserve the matching predicate, registration policy, tolerances, versions, and origin view. Provide explicit AND/OR/group semantics for combining selections.

### Proposed selection contract

```typescript
interface ScientificSelection {
  id: string;
  originViewId: string;
  datasetId: string;
  recordIds?: string[];
  quantityKinds?: string[];
  spatial?: SpatialPredicate;
  temporal?: TemporalPredicate;
  spectral?: SpectralPredicate;
  predicates: ScientificPredicate[];
  intervalMode: "possible" | "certain" | "excluded";
  propagation: {
    relationships: RelationshipKind[];
    maxDepth: number;
    registrationPolicy: string;
  };
  recordVersion: string;
}
```

Serialise selection state and dataset versions to make investigations shareable and reproducible. Use bounded traversal and cycle detection for relational propagation.

### Separate operation semantics

| Operation | Effect |
|---|---|
| Filtering | Restricts records displayed |
| Highlighting | Identifies records while retaining context |
| Registration | Establishes declared correspondence |
| Aggregation | Constructs a summary |
| Derivation | Produces a new quantity using a model |
| Fusion | Combines constraints |
| Admission | Applies a decision rule |
| Validation | Compares against independent reference |

Filtering fewer records does not automatically narrow uncertainty. Hiding a contradiction must not turn a contested result into an admitted result.

## 9. Scientific template grammar

Represent each scientific visualisation as a composition:

```text
(dataset, quantity kinds, transformations, coordinate system,
 marks, encodings, selection semantics, provenance)
```

For example:
- Satellite skyplot = polar transformation + azimuth/elevation + point/trajectory marks + horizon mask.
- Soil moisture depth–time section = heatmap + time/depth axes + moisture quantity + support-aware selection.
- Physical evidence interval plot = interval marks + quantity kind + bands + ancestry + admission state.

### Previously documented Spectacular primitives

The previous package review identified: scatter, histogram, bars, strip, matrix, interval, density, scatter3d, sankey, layers, arc and network3d. Confirm the current API names and contracts before implementation.

### Proposed additional primitives

Line, ribbon, area, vector, polar, raster, contour, surface3d, volume3d, isosurface, mesh3d, geo, trajectory, section, heatmap, box, violin, parallel, tree, upset.

Scientific coordinate systems and transformations should be reusable independently of rendering. A catalogue of 250 scientific types does not imply 250 separate renderers.

### Illustrative declarative configuration

```json
{
  "title": "Skukuza atmospheric investigation",
  "scientific": {
    "domain": "skukuza",
    "quantityRegistry": "geodcat-ap-plus",
    "timeScale": "UTC",
    "inspector": true,
    "provenance": true
  },
  "datasets": [
    {"id": "weather", "type": "observation-table"},
    {"id": "terrain", "type": "geospatial-field"},
    {"id": "solutions", "type": "physical-quantity-records"}
  ],
  "charts": [
    {"id": "pressure-history", "dataset": "weather", "type": "line",
     "x": "time", "y": "pressure", "quantityKind": "atmospheric-pressure"},
    {"id": "pressure-solutions", "dataset": "solutions", "type": "interval",
     "low": "lower", "high": "upper", "color": "decision"},
    {"id": "elevation-pressure", "dataset": "solutions", "type": "scatter",
     "x": "elevation", "y": "pressure_estimate"},
    {"id": "sensor-ancestry", "dataset": "solutions", "type": "matrix",
     "x": "sensor", "y": "derivation"}
  ],
  "crossfilter": {
    "intervalMode": "possible",
    "relationships": ["spatial-intersection", "temporal-intersection", "derived-from"]
  }
}
```

All scientific keys here are proposals; this JSON is not guaranteed executable in current Spectacular.

## 10. Scientific acceptance requirements

1. Every graphical mark must be traceable to contributing records.
2. Every physical quantity must have an explicit definition and unit.
3. Spatial and temporal support must survive visualisation and filtering.
4. Aggregation must preserve references to contributing observations.
5. Missing, excluded, invalid and unresolved quantities remain distinguishable.
6. Cross-dataset filtering uses declared registration.
7. Interval filtering supports possible, certain and excluded membership.
8. No silent conversion of uncertainty bands to point estimates.
9. No statistical distributions fabricated from deterministic bands.
10. Derived quantities expose mathematical transformations.
11. Sensor ancestry survives filtering.
12. Shared physical sensors must not be counted as independent evidence.
13. Filtering does not silently alter admission.
14. Coordinate transformations are recorded.
15. Unit conversions preserve quantity identity and provenance.
16. Floors, resolution and numerical precision remain distinguishable.
17. Experimental results reference execution configurations.
18. Chart descriptions and selections are serialisable.
19. Exported figures preserve scientific interpretation context.
20. Large arrays, rasters, volumes and point clouds support lazy/tiled retrieval.
21. Display downsampling is not silently treated as scientific aggregation.
22. Transformations declare applicability conditions.
23. Unsupported transformations return blockers.
24. Selection propagation is deterministic and inspectable.
25. Earlier records remain reproducible after new observations.
26. Python and TypeScript expose equivalent scientific semantics.
27. Scientific templates are independently testable.
28. Basis and admission decisions are independent fields.
29. Joint dependencies are retained or explicitly approximated.
30. Inspector operation is independent of the graphical representation.

## 11. Proposed package organisation

```text
spectacular/
  core/          crossfilter, selection, compiler, validation
  renderers/     cartesian, polar, geospatial, volumetric, relational
  scientific/    quantities, units, support, uncertainty,
                 registration, transformations, provenance,
                 inspector, templates
  adapters/      qudt, cf, prov, geodcat, geotiff, netcdf, zarr, arrow
  applications/  skukuza
```

This is a conceptual organisation, not a mandatory repository restructuring. Physics remains in the weather, terrain, orbital, kage, tsuchi and other dedicated engines. Spectacular supplies common representation, inspection and selection infrastructure.
