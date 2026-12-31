# Skukuza experimental observatory: scientific quantity and metric catalogue

**Scope:** Skukuza, Kruger National Park; Hinde / GeoDCAT-AP-PLUS.

**Status:** Proposed scientific specification. Availability of measurements, instrumentation, model implementations and independent validation must be established before executing experiments.

## 1. Spatiotemporal reference

| Quantity | Unit / representation |
|---|---|
| Geodetic latitude and longitude | degrees |
| Earth-centred coordinates | ECEF, m |
| Local coordinates | ENU, m |
| Ellipsoidal and orthometric height | m |
| Geoid undulation | m |
| Observation epoch | UTC, TAI, GPS time |
| Clock offset and temporal uncertainty | ns, µs, ms, s |
| Clock drift | s/s |
| Spatial uncertainty | m or region |
| Spatial support | point, footprint, volume |
| Temporal support | instant, interval |
| Coordinate transformation residual | m |

## 2. Satellite and orbital dynamics

Satellite position (m); velocity (m/s); orbital altitude (km); inclination (degrees); orbital period (s); azimuth and elevation (degrees); slant range (km); signal propagation time (s); Doppler shift (Hz); satellite clock and relativistic corrections (ns); tropospheric and ionospheric delay (m or s); geometric dilution of precision (dimensionless); ground-track velocity (m/s); visibility duration (s); terrain obstruction (degrees or fraction); revisit interval (h or days).

Satellite-derived time requires an explicit time-scale conversion, ephemeris and clock corrections, and propagation uncertainty.

## 3. Terrain and subsurface

| Quantity | Unit |
|---|---|
| Surface and relative elevation | m |
| Slope | degrees or % |
| Aspect | degrees |
| Profile and plan curvature | m⁻¹ under the declared definition |
| Ruggedness and roughness | m or declared estimator |
| Prominence | m |
| Horizon elevation | degrees |
| Sky-view factor | 0–1 |
| Viewshed | m² or region |
| Flow direction | degrees |
| Flow accumulation and catchment area | m² |
| Drainage density | km/km² |
| Topographic wetness index | dimensionless under a declared convention |
| Surface displacement | m |
| Volumetric terrain change | m³ |
| Subsurface thickness | m |
| Stratification | ordered units with depth bounds |

## 4. Atmosphere

- **Thermodynamics:** air, potential, virtual and equivalent potential temperature (K); wet-bulb, dew and frost point (K).
- **Moisture:** relative humidity (%), vapour pressure (Pa), specific humidity (kg/kg), precipitable water (kg/m²).
- **Pressure and vertical structure:** station and sea-level pressure (Pa), pressure/density altitude, geopotential height, thickness and freezing level (m).
- **Wind:** speed and components (m/s), direction (degrees), vertical shear (s⁻¹).
- **Material properties:** density (kg/m³), dynamic viscosity (Pa·s), speed of sound (m/s).
- **Propagation:** optical and radio refractivity, astronomical refraction, propagation delays.
- **Radiation:** atmospheric air mass, direct/diffuse/reflected/total irradiance and net radiation (W/m²).
- **Convection:** CAPE (J/kg), lifted index (K), lifting condensation level (m).
- **Precipitation:** intensity (mm/h), accumulation (mm), duration (s).
- **Composition where observed:** aerosol optical depth, CO₂ concentration and relevant optical properties.

## 5. Remote sensing

Spectral radiance; surface reflectance; brightness temperature; land surface temperature; broadband albedo; NDVI, EVI, SAVI, NDWI, NDMI and NBR (declare each formula and band mapping); radar backscatter and polarisation; interferometric coherence and line-of-sight displacement; canopy height (m); leaf area index (m²/m²); fractional vegetation cover; cloud/shadow fraction; ground sampling distance (m); registration residual (m).

Do not treat brightness temperature, surface temperature and atmospheric temperature as interchangeable.

## 6. Hydrology, soil and ecosystems

| Quantity | Unit |
|---|---|
| Volumetric soil moisture | m³/m³ |
| Soil temperature by depth | K |
| Soil water storage | mm |
| Surface runoff | mm or m³/s |
| River discharge | m³/s |
| Water surface elevation | m |
| Inundation extent | m² |
| Floodwater volume | m³ |
| Infiltration and evapotranspiration | mm/h, mm/day |
| Sensible, latent and ground heat flux | W/m² |
| Net ecosystem CO₂ exchange | µmol CO₂/m²/s |
| Gross primary productivity | g C/m²/day |
| Above-ground biomass | kg/m² |
| Vegetation water stress | model-dependent |
| Fire radiative power | MW |
| Energy balance residual | W/m² |
| Water balance residual | mm |

## 7. Optical, acoustic and motion quantities

- Camera focal length, distortion, orientation, gain, read noise, exposure and rolling-shutter timing.
- Scene depth, physical dimensions and camera trajectory.
- Solar altitude and azimuth, light direction, shadow length and direction.
- Acoustic amplitude, frequency, arrival time, travel time and effective speed of sound.
- Electrical network nominal frequency, grid phase and ENF variations.
- Playback factor, acquisition time band, candidate locations, spatial uncertainty.
- Physical acquisition commitments, shot boundaries and receiver configuration digests.
- Observer displacement, velocity, acceleration, orientation, inertial readings, mechanical energy, modelled forces and physiological readings where relevant.

## 8. Scientific fusion and validation metrics

| Metric | Definition / interpretation |
|---|---|
| Initial and final band width | Width before and after declared fusion |
| Band contraction | 1 − final width / initial width, for nonzero finite initial width |
| Independent support count | Number of qualifying independent observational paths |
| Sensor ancestry | Set of original sensors and shared reference dependencies |
| Derivation depth | Distance from original measurement under a declared graph convention |
| Empirical coverage | Fraction of withheld references contained in predicted bands |
| RMSE and MAE | Error against independent reference for a declared point estimator |
| Bias | Mean signed error |
| Exclusion/admission rates | Proportions relative to an explicitly defined candidate population |
| Open quantity count | Number of unresolved quantities |
| Constraint residual | Disagreement with a declared physical equation |
| Circularity violations | Evidence incorrectly reused as independent confirmation |
| Spatial/temporal completeness | Fraction of declared domain/period meeting a requirement |
| Observability and identifiability | Determination under available constraints |
| Sensitivity | Dependence on inputs and parameters |
| Marginal sensor contribution | Improvement conditional on existing sources |
| Runtime, memory, storage | Computational cost |
| Reproducibility | Agreement under recorded configurations |

Narrower bounds do not alone demonstrate accuracy. Deterministic bands are not probability distributions. Two implementations of the same formula are not two independent physical observations.

## 9. Required common metadata

Quantity definition; unit; physical subject; CRS and vertical datum; epoch and time scale; spatial/temporal/spectral support; resolution; uncertainty; basis; decision; sensor ancestry; source version; model and conventions; receiver configuration and floors; validation method; execution stamp and input digests.

Maintain **basis** (observed, derived, declared) separately from **decision** (not evaluated, admitted, excluded, contested, open).
