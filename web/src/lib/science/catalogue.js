/**
 * The catalogue of scientific views: 250 templates, and what the exchange does with each.
 *
 * The list is `notes/scientific/03-scientific-visualisations.md`, in its order and under its
 * numbers. Every template resolves to exactly one of three things:
 *
 * - **drawn** (`figure`): a figure of `views.js` over a table of the one profile's readings,
 *   drawn by spectacular with its views linked. `limit` says where the figure falls short of
 *   the template's name, in a sentence.
 * - **on a page** (`page`): an existing page of the exchange already draws it.
 * - **refused** (`refused`): it is not drawn, with what it needs. A refusal is an answer:
 *   it names the reading, the model or the mark that is missing.
 *
 * ⭐ On top of that, a template may be drawn **in a section** (`sections`): one of the
 * section pages (Climate, Atmosphere, Relief, Soil, Vegetation, Plants and animals, Checks,
 * Passes, Orbits and ground) draws it as a chart of its own kind: a box plot as a box plot,
 * a wind rose as a rose. Which chart draws which template is read from the section pages
 * themselves (`drawn.js`), and it overrides a refusal written below: a template is refused
 * only while nothing draws it.
 *
 * ⭐ The numbers come from this file and nowhere else: `tally()` counts them, a test holds
 * the count of entries to 250, and the page prints what `tally()` returns.
 *
 * # Why a template is refused
 *
 * - `no-reading`: nothing the exchange reads for the place is of this kind.
 * - `no-model`: it needs a model or a computation the exchange does not run.
 * - `no-mark`: spectacular has no mark for it and no table of points stands in.
 * - `no-recording`: it describes a recording (a camera, a microphone, a moving observer),
 *   and the one profile is a piece of ground with none.
 * - `not-applicable`: the template assumes something the exchange does not claim.
 */

import { DRAWN } from "./drawn.js";
import { SECTIONS } from "./sections.js";

export const FAMILIES = Object.freeze([
  { id: "ground", label: "Ground and below", from: 1, to: 20 },
  { id: "orbit", label: "Satellites and time", from: 21, to: 40 },
  { id: "air", label: "Air and weather", from: 41, to: 66 },
  { id: "remote", label: "Imagery from orbit", from: 67, to: 94 },
  { id: "water", label: "Water, soil and life", from: 95, to: 123 },
  { id: "recording", label: "Cameras and sound", from: 124, to: 144 },
  { id: "motion", label: "Motion", from: 145, to: 158 },
  { id: "closure", label: "What an answer rests on", from: 159, to: 194 },
  { id: "statistics", label: "Statistics and checks", from: 195, to: 232 },
  { id: "records", label: "Categories and records", from: 233, to: 250 },
]);

export const REFUSALS = Object.freeze({
  "no-reading": "no reading of this kind",
  "no-model": "no model or computation for it",
  "no-mark": "no mark to draw it with",
  "no-recording": "the profile holds no recording",
  "not-applicable": "assumes what the exchange does not claim",
});

const d = (figure, limit = null, first = null) => ({ figure, ...(limit ? { limit } : {}), ...(first ? { first } : {}) });
const p = (page, says) => ({ page, says });
const r = (refused, needs) => ({ refused, needs });

const ONE_CELL = "The exchange reads this for the one cell the place falls in, so it is drawn through time and not as a map.";
const MID = "Colours follow the middle of each height's band; the band itself is 4 m either side and is in the inspector.";
const NO_RECORDING = "a recording made at the place; the Witness and Tracks pages read a participant's own recordings, and the profile has none";
const NO_PROFILE = "a sounding: the air's values at several heights. The weather engine has the tools and they wait for a profile";
const NO_RADAR = "radar captures of the place; none are read";
const NO_FLUX = "the readings of the flux tower at Skukuza, which no reader of the exchange reads";

/** `[number, name, what it shows, what the exchange does with it]`. */
const LIST = [
  // Ground and below.
  [1, "Geospatial observation map", "Points, lines, footprints and fields in a declared reference system.", p("/dashboard/regions", "the place, and the ground a participant draws, on a satellite map in WGS 84")],
  [2, "Digital elevation model", "Elevation with its resolution and datum.", d("dem", MID)],
  [3, "Three-dimensional terrain surface", "Navigable geometry with a declared vertical exaggeration.", d("terrain3d", "Drawn as the cells' points in space, heights not exaggerated by the data; the Terrain page draws the same ground as a surface.")],
  [4, "Topographic contour map", "Elevation isolines at declared intervals.", r("no-mark", "a mark for lines of equal height; template 2 colours each cell by its height")],
  [5, "Hillshade and shaded relief", "Illumination from a declared light.", d("hillshade", "The light is from the north-west, half way up the sky, and falls on the middle heights. It shows shape; it is not a reading.")],
  [6, "Slope magnitude map", "Terrain inclination.", d("slope", "Each slope is a band: with heights known to 4 m either side, a flat cell's slope lies anywhere up to about 8°.")],
  [7, "Terrain aspect map", "Orientation relative to north.", d("aspect", "A cell faces a direction only where its height bands rule out a level cell; elsewhere it is undecided.")],
  [8, "Terrain curvature map", "Profile and plan curvature.", r("no-model", "heights known more closely: at 4 m either side every cell's curvature band holds zero")],
  [9, "Ruggedness and roughness map", "Local variability with a declared estimator.", d("rugged", "Riley's index over the eight neighbours, from the middle heights.")],
  [10, "Topographic transect", "Vertical profile along a path.", d("transect", "Brush a strip of cells on the map; the profile is the heights of those cells along the strip.")],
  [11, "Subsurface stratigraphic column", "Ordered units and thicknesses.", d("soilColumn", "Soil to two metres as two products predict it. Nothing is read of the rock below.", "clay")],
  [12, "Subsurface cross-section", "Relationships between columns along a path.", d("soilSection", "Two layers (0–20 and 20–50 cm) across the window; brush a strip of north on the map.", "clay")],
  [13, "Three-dimensional subsurface volume", "Soil or groundwater structures.", d("soilVolume", "The soil cells at their two depths; the Terrain page draws the soil below the surface.", "clay")],
  [14, "Viewshed map", "Visible and obstructed regions from an observer.", r("no-model", "a line-of-sight computation over the cells; the horizon from the place is template 15")],
  [15, "Horizon profile", "Horizon elevation against azimuth.", d("horizon", "Only the ground inside the window (about 2 km each way) is looked at, and each height is a band, so the horizon is a band too.")],
  [16, "Sky-view factor map", "Fraction of the visible sky.", r("no-model", "the horizon from every cell; it is computed from the place's cell only")],
  [17, "Surface displacement map", "Position changes of the surface.", r("no-reading", "the ground's height at two epochs; one elevation model, surveyed once, is read")],
  [18, "Volumetric terrain change", "Differences of surfaces.", r("no-reading", "a second elevation model of a later date")],
  [19, "Multiresolution terrain comparison", "Different representations of one terrain.", d("levels", "The terrain extension's three levels: single cells, and sums of 2 × 2 and 4 × 4.")],
  [20, "Terrain uncertainty map", "Elevation bands and unresolved terrain.", d("terrainBand", "The band is the product's quoted 4 m either side, entered as a hard bound for every cell.")],

  // Satellites and time.
  [21, "Three-dimensional orbital trajectory", "Position in a declared frame.", d("orbit3d", "The Earth-fixed frame, from published elements propagated by the exchange's engine; the Satellites page shows the same on a globe through time.")],
  [22, "Satellite ground-track map", "Projected trajectories.", d("groundTrack")],
  [23, "Satellite skyplot", "Azimuth and elevation from an observer.", d("skyplot", "A flat sky: distance from the centre is the angle from overhead. Only samples above the level horizon are in it.")],
  [24, "Satellite visibility timeline", "Geometric visibility through time.", d("passes", "Above the level horizon; whether a sensor was looking is not in the elements.")],
  [25, "Terrain-obstructed satellite visibility", "Trajectories against the horizon.", d("obstructed", "Against the horizon band of template 15, which sees only the ground inside the window.")],
  [26, "Satellite acquisition footprint map", "Spatial support of an acquisition.", r("no-reading", "the outline of each capture; only the tile's name and the window around the place are read")],
  [27, "Satellite revisit interval map", "Time between acquisitions.", d("revisit", "At the one place, as a distribution through the record; not a map.")],
  [28, "Satellite range and range-rate profile", "Slant range and radial velocity.", d("range", "Straight-line distance from the place; the rate is the difference between neighbouring samples.")],
  [29, "Doppler frequency profile", "Predicted and observed shifts.", r("no-reading", "a carrier frequency and a received signal; the rate of change of distance it would follow from is template 28")],
  [30, "Orbital residual plot", "Predicted states against independent ephemerides.", r("no-reading", "a second, independent record of where the satellites were")],
  [31, "Geometric dilution of precision", "Geometry's part in positioning error.", r("no-reading", "the navigation satellites in view; the satellites tracked here take pictures")],
  [32, "Position uncertainty ellipsoid", "Covariance region or bound.", r("not-applicable", "an estimated position: the profile's place is declared, not estimated")],
  [33, "Clock offset time series", "Clock differences to a time scale.", r("no-reading", "a clock's readings against a time scale")],
  [34, "Clock drift and stability plot", "Frequency deviation.", r("no-reading", "a clock's readings against a time scale")],
  [35, "Signal propagation delay decomposition", "Geometry, clocks and the air.", r("no-reading", "a received signal")],
  [36, "Temporal synchronisation residual", "Differences between independent event times.", d("repeat", "The instant each capture was taken against the instant the orbit's ten-day repeat gives from the capture before.")],
  [37, "Temporal acquisition coverage", "Availability, gaps and overlaps.", d("coverage")],
  [38, "Geolocation candidate field", "Admissible and excluded locations.", r("no-recording", "something whose place is to be found; the Position page folds a participant's own observations")],
  [39, "Acquisition time candidate distribution", "Admissible time sets.", r("no-recording", "something whose time of making is to be found")],
  [40, "Spatiotemporal trajectory", "Motion through space and time.", d("trajectory", "The satellites' tracks: longitude, latitude and time.")],

  // Air and weather.
  [41, "Meteorological time series", "Temperature, moisture, wind and rain.", d("weatherSeries", "A reanalysis: a weather model pulled toward observations. No station at the place is read.")],
  [42, "Atmospheric vertical profile", "Quantities against altitude.", r("no-reading", NO_PROFILE)],
  [43, "Skew-T log-P diagram", "Temperature, dew point and parcels.", r("no-reading", NO_PROFILE)],
  [44, "Tephigram", "Thermodynamic transformations.", r("no-reading", NO_PROFILE)],
  [45, "Hodograph", "Wind vectors across altitude.", r("no-reading", "wind at several heights")],
  [46, "Wind rose", "Directional frequencies.", r("no-reading", "wind direction; the forecast read here carries wind speed only")],
  [47, "Wind vector field", "Wind components over an area.", r("no-reading", "wind direction over an area")],
  [48, "Atmospheric streamlines", "Instantaneous flow direction.", r("no-reading", "a wind field")],
  [49, "Atmospheric pathlines", "Parcel trajectories.", r("no-reading", "a wind field through time")],
  [50, "Atmospheric time–height section", "Quantities across time and altitude.", r("no-reading", NO_PROFILE)],
  [51, "Atmospheric geographical section", "Vertical structure along a transect.", r("no-reading", NO_PROFILE)],
  [52, "Atmospheric isosurface", "Surfaces of a constant quantity.", r("no-reading", "the air in three dimensions")],
  [53, "Atmospheric pressure field", "Station or reference-level pressure.", d("airSeries", "Surface pressure at the place, hour by hour, as the band the forecast's members span; not a field.", "pressure")],
  [54, "Atmospheric density field", "Air density.", d("airSeries", "Derived by the weather engine from the forecast's bands, at the place; not a field.", "air_density")],
  [55, "Humidity and vapour pressure field", "Moisture quantities.", d("airSeries", "Derived by the weather engine from the forecast's bands, at the place; not a field.", "vapour_pressure")],
  [56, "Atmospheric stability profile", "Lapse rates and inversions.", r("no-reading", NO_PROFILE)],
  [57, "Convective energy plot", "CAPE, inhibition and parcels.", r("no-reading", NO_PROFILE)],
  [58, "Precipitation intensity and accumulation map", "Rain through space and time.", d("rain", "Daily rain of the reanalysis at the place, and its sum from each 1 July; not a map.")],
  [59, "Solar radiation field", "Direct, diffuse and total irradiance.", r("no-reading", "irradiance; the weather engine's clear-sky tool waits for the sun's height and the air's turbidity")],
  [60, "Solar and lunar trajectory diagram", "Apparent positions through time.", d("sun", "The sun only, and only at the instants of the captures (about 08:07 UTC), as each capture's own record gives it.")],
  [61, "Terrain shadow progression", "Shadows through the day.", r("no-model", "shadows cast across the cells for a moving sun")],
  [62, "Optical refractivity field", "Optical propagation properties.", d("airSeries", "Derived by the weather engine, at the place; not a field.", "optical_refractivity")],
  [63, "Radio refractivity field", "Radio propagation properties.", d("airSeries", "Derived by the weather engine, at the place; not a field.", "radio_refractivity")],
  [64, "Acoustic propagation field", "Sound speed and travel times.", d("airSeries", "The speed of sound at the place, derived by the weather engine. No rays or travel times.", "sound_speed")],
  [65, "Atmospheric anomaly map", "Departures from a reference.", d("weatherAnomaly", "Each day's mean temperature less the mean of that calendar day over every year read, at the place.")],
  [66, "Diurnal and seasonal climatology", "Aggregations with sample counts.", d("climatology", "The year, from daily values since 1991. Within the day the archive is read as a mean, a highest and a lowest.")],

  // Imagery from orbit.
  [67, "Natural-colour compositor", "Visible channels.", p("/dashboard/change", "the two captures being compared, each as a picture in natural colour")],
  [68, "False-colour compositor", "Declared channel assignments.", r("no-model", "a picture from other channels; the captures' red, green, blue and near-infrared are read, and only the natural-colour picture is made")],
  [69, "Multispectral band explorer", "Individual bands.", p("/dashboard/change", "four bands of two captures, compared block by block")],
  [70, "Hyperspectral cube", "Two spatial dimensions and a spectral one.", r("no-reading", "an instrument with many narrow channels")],
  [71, "Spectral signature plot", "Reflectance against wavelength.", r("no-reading", "reflectance in more than four channels, kept per cell")],
  [72, "Spectral index map", "An index with its formula and bands.", d("indexMap", "NDVI = (near-infrared − red) / (near-infrared + red), from Sentinel-2's bands 8 and 4, summed into cells of about 112 m.")],
  [73, "Spectral index time series", "Index changes within a region.", d("indexSeries", "NDVI of the 250 m cell the place falls in, from MODIS on Terra and on Aqua.")],
  [74, "Spectral feature-space scatter", "Relationships between bands.", r("no-reading", "each cell's bands kept apart; only the index made from them is kept")],
  [75, "Land surface temperature map", "Retrieved surface temperature.", d("surfaceSeries", `${ONE_CELL} It is the temperature of the surface as the satellite sees it, not of the air.`)],
  [76, "Thermal anomaly map", "Departures from a reference temperature.", d("surfaceAnomaly", ONE_CELL)],
  [77, "Surface albedo map", "Reflected fraction of sunlight.", r("no-reading", "an albedo product")],
  [78, "Fractional vegetation cover map", "Estimated vegetation fraction.", r("no-model", "a model from greenness to cover")],
  [79, "Leaf area index map", "Leaf area per ground area.", r("no-reading", "a leaf area product")],
  [80, "Canopy height model", "Vegetation height above the ground.", r("no-reading", "a height of the ground under the canopy; the elevation model read is of the top surface")],
  [81, "Vegetation structural profile", "Vertical distribution from lidar.", r("no-reading", "lidar returns")],
  [82, "Radar backscatter map", "Polarisation and incidence angle.", r("no-reading", NO_RADAR)],
  [83, "Radar polarimetric visualisation", "Scattering properties.", r("no-reading", NO_RADAR)],
  [84, "Interferometric phase map", "Phase differences.", r("no-reading", NO_RADAR)],
  [85, "Interferometric coherence map", "Coherence of radar observations.", r("no-reading", NO_RADAR)],
  [86, "Interferometric displacement map", "Line-of-sight displacement.", r("no-reading", NO_RADAR)],
  [87, "Cloud and atmospheric obstruction mask", "Cloud, shadow and invalid regions.", d("cloud", "Cloud over the whole tile as the catalogue of captures states it, and the share of the ground's cells the scene classification passed as clear.")],
  [88, "Image registration residual map", "Spatial correspondence errors.", r("no-model", "tie points between captures; the captures are taken as registered by their producer")],
  [89, "Multitemporal image comparison", "Registered side-by-side views.", p("/dashboard/change", "two captures side by side, with the blocks that differ")],
  [90, "Image difference map", "Numerical changes between epochs.", p("/dashboard/change", "the blocks certified as changed between two captures; Growth does the same for greenness")],
  [91, "Land-cover transition matrix", "Class transitions.", r("no-reading", "a class for each cell at two dates")],
  [92, "Satellite–ground observation comparison", "Remote and ground measurements.", r("no-reading", "a measurement made on the ground at the place")],
  [93, "Sensor footprint and mixed-pixel plot", "Pixel support.", d("supports", "The size of a cell and the days a reading stands for, per dataset. What lies mixed inside a cell is not read.")],
  [94, "Remote sensing quality and uncertainty map", "Flags and invalid pixels.", d("quality", "Over every capture read: how often each cell was clear, and how much its greenness varies.")],

  // Water, soil and life.
  [95, "Catchment map", "Drainage boundaries.", r("no-model", "drainage decided for the cells; the terrain extension decides it only where the height bands allow, and the window is under 4 km across")],
  [96, "Surface flow direction map", "Modelled surface movement.", d("drain", "The terrain extension's own decision per cell. Where the height bands of neighbours overlap it leaves the direction undecided.")],
  [97, "Flow accumulation map", "Upstream area.", r("no-model", "drainage decided for most cells; a count along decided directions has almost nothing to count here")],
  [98, "Drainage network", "Rivers and tributaries.", r("no-reading", "the rivers as lines")],
  [99, "Hydrological longitudinal profile", "River elevation and gradient.", r("no-reading", "a river's course")],
  [100, "River cross-section", "Channel geometry.", r("no-reading", "a surveyed channel")],
  [101, "Hydrograph", "Discharge and water level through time.", r("no-reading", "a river gauge")],
  [102, "Flood inundation map", "Extent of flooding.", r("no-reading", "water mapped over the ground")],
  [103, "Flood depth map", "Water height above terrain.", r("no-reading", "water mapped over the ground")],
  [104, "Three-dimensional floodwater volume", "Inundation geometry.", r("no-reading", "water mapped over the ground")],
  [105, "Flood progression animation", "Extent through time.", r("no-reading", "water mapped over the ground")],
  [106, "Soil moisture map", "Water content of the soil.", d("soilMoisture", "One cell of a reanalysis (a weather model's soil), in four layers, through time. No probe is in the ground, and it is not a map.")],
  [107, "Soil moisture depth–time section", "Moisture down the profile through time.", d("soilSectionTime", "Four layers of a reanalysis, each drawn at the middle of its depth.")],
  [108, "Subsurface thermal profile", "Temperature by depth.", d("soilThermal", "Four layers of a reanalysis. Pick a month to see one profile.")],
  [109, "Subsurface thermal propagation", "Heating and cooling down the profile.", d("soilWave", "The year's wave in each layer of the reanalysis. The reason “ground below” carries the surface's wave down by the soil's own properties.")],
  [110, "Water balance diagram", "Rain, runoff, evaporation and storage.", r("no-reading", "runoff and storage; rain and reference evapotranspiration are templates 58 and 114")],
  [111, "Surface energy balance diagram", "Radiation and heat fluxes.", r("no-reading", NO_FLUX)],
  [112, "Surface energy balance time series", "Flux components.", r("no-reading", NO_FLUX)],
  [113, "Bowen ratio plot", "Sensible to latent heat.", r("no-reading", NO_FLUX)],
  [114, "Evapotranspiration map", "Water passed to the air.", d("et0", "Reference evapotranspiration: what well-watered grass would lose under the day's weather. It is not what this ground lost, and it is one place.")],
  [115, "Flux tower footprint map", "Contributing area.", r("no-reading", NO_FLUX)],
  [116, "Ecosystem carbon exchange time series", "Carbon taken up and released.", r("no-reading", NO_FLUX)],
  [117, "Vegetation phenology diagram", "Growth, senescence and recovery.", d("phenology", "Greenness through the year, every year. The reason “season stage” counts the days of the season from it.")],
  [118, "Vegetation–precipitation response plot", "Relationships with lags.", d("response", "Greenness against the rain that fell before it; the correlation at each lag is template 211.")],
  [119, "Biomass distribution map", "Observed or estimated biomass.", r("no-reading", "a biomass product")],
  [120, "Fire extent and progression map", "Fire through space and time.", d("fire", "One cell of about 463 m: whether it burnt in a month, and on which day. Not an extent.")],
  [121, "Burn severity map", "Spectral or field indicators.", r("no-reading", "the short-wave infrared band the usual index needs")],
  [122, "Post-disturbance recovery plot", "Conditions after a disturbance.", d("recovery", "Greenness around each burn mapped in the cell, by days since it.")],
  [123, "Coupled water–energy–carbon exchange diagram", "Interrelations and residuals.", r("no-reading", NO_FLUX)],

  // Cameras and sound.
  [124, "Camera frustum", "Pose and field of view.", r("no-recording", NO_RECORDING)],
  [125, "Camera trajectory reconstruction", "Estimated camera motion.", r("no-recording", NO_RECORDING)],
  [126, "Image feature correspondence map", "Matched features.", r("no-recording", NO_RECORDING)],
  [127, "Optical flow field", "Apparent image motion.", r("no-recording", NO_RECORDING)],
  [128, "Depth and disparity map", "Estimated depth.", r("no-recording", NO_RECORDING)],
  [129, "Three-dimensional point cloud", "Reconstructed scene geometry.", r("no-recording", NO_RECORDING)],
  [130, "Shadow geometry diagram", "Objects, shadows and light.", r("no-recording", NO_RECORDING)],
  [131, "Solar observation residual plot", "Observed against computed sun.", r("no-recording", "the sun as observed from the place; the sun's position at each capture is template 60")],
  [132, "Image sensor noise profile", "Noise against intensity.", r("no-recording", NO_RECORDING)],
  [133, "Optical distortion field", "Lens distortion.", r("no-recording", NO_RECORDING)],
  [134, "Video frame timing diagram", "Acquisition times.", r("no-recording", NO_RECORDING)],
  [135, "Shot segmentation timeline", "Boundaries between shots.", r("no-recording", NO_RECORDING)],
  [136, "Audio waveform", "Amplitude over time.", r("no-recording", NO_RECORDING)],
  [137, "Frequency spectrum", "Energy across frequencies.", r("no-recording", NO_RECORDING)],
  [138, "Time–frequency spectrogram", "Frequency content through time.", r("no-recording", NO_RECORDING)],
  [139, "ENF trace", "Mains frequency against a grid record.", r("no-recording", NO_RECORDING)],
  [140, "Audiovisual event synchronisation diagram", "Visible against audible events.", r("no-recording", NO_RECORDING)],
  [141, "Acoustic arrival-time field", "Travel times in space.", r("no-recording", NO_RECORDING)],
  [142, "Acoustic source localisation map", "Candidate source positions.", r("no-recording", NO_RECORDING)],
  [143, "Physical commitment matrix", "Satisfied, contested or open commitments.", r("no-recording", NO_RECORDING)],
  [144, "Receiver-floor comparison", "Findings at different thresholds.", p("/dashboard/change", "the same two captures tested at seven block sizes, from 10 m to 640 m")],

  // Motion.
  [145, "Observer trajectory map", "Position solutions.", p("/dashboard/tracks", "a participant's own recording (FIT, GPX, TCX, KML) as a track")],
  [146, "Displacement–time diagram", "Displacement against a reference.", r("no-recording", "a moving observer at the place; the Tracks page reads a participant's own recording")],
  [147, "Velocity–time diagram", "Velocity components.", r("no-recording", "a moving observer at the place")],
  [148, "Acceleration–time diagram", "Linear and angular acceleration.", r("no-recording", "a moving observer at the place")],
  [149, "Orientation visualisation", "Attitude under a declared convention.", r("no-recording", "an instrument's attitude")],
  [150, "Inertial measurement profile", "Accelerometer and gyroscope readings.", r("no-recording", "inertial readings")],
  [151, "Dynamical phase portrait", "A state against its rate of change.", d("soilPhase", "The soil's water content against its change in a day: rain lifts it in a step, and it then dries slowly. A reanalysis.")],
  [152, "State-space trajectory", "Evolution in several dimensions.", d("soilState", "Each layer's temperature and water content through the year. A reanalysis.")],
  [153, "Mechanical energy profile", "Kinetic and potential energy.", r("no-recording", "a moving body")],
  [154, "Force and resistance decomposition", "Forces on a moving body.", r("no-recording", "a moving body")],
  [155, "Environmental mechanical demand profile", "What terrain and air ask of locomotion.", r("no-recording", "a moving body")],
  [156, "Independent trajectory comparison", "Paths from different sources.", r("no-recording", "one journey recorded by two instruments")],
  [157, "Physiological observation profile", "Wearable measurements.", r("no-recording", "a wearer")],
  [158, "Dynamical model residual", "Observed against permitted motion.", r("no-recording", "a moving body")],

  // What an answer rests on.
  [159, "Physical quantity interval plot", "Observed and derived bounds.", d("airBands", "Every quantity of the air in the forecast's first hour: the forecast's bands, and what the weather engine derives from them.")],
  [160, "Independent solution comparison", "Solutions through distinct paths.", d("soilProducts", "Two soil products on one property. Both are models trained on overlapping soil profiles, so they are two paths, not two independent observations.", "clay")],
  [161, "Interval intersection diagram", "Compatible and disjoint bands.", d("intersection", "Where the two soil products' layers share depth: whether their bands share a value, and the values both allow.")],
  [162, "Progressive band contraction", "Bounds as constraints accumulate.", d("contraction", "How much narrower the band both soil products allow is than either one. It is narrower only if both products are right, which nothing here shows.")],
  [163, "Multidimensional admissible state space", "Joint states all constraints permit.", r("no-model", "constraints that tie several quantities together; each band here stands alone")],
  [164, "Constraint intersection", "Geometric intersections of constraints.", r("no-model", "constraints over more than one quantity")],
  [165, "Feasible and infeasible region plot", "Permitted and excluded states.", r("no-model", "constraints over more than one quantity")],
  [166, "Constraint satisfaction matrix", "Satisfaction, contradiction and what is unresolved.", d("airStatus", "For each quantity and hour: a band, or the weather engine's refusal where its inputs lie outside what the tool is for.")],
  [167, "Observation–quantity dependency matrix", "Direct and indirect constraints.", d("toolMatrix", "The weather engine's 45 tools: which quantity each is derived from.")],
  [168, "Sensor ancestry matrix", "Sensors behind each derivation.", d("ancestry", "For each slot of a reason, the instruments its value rests on, followed back through the reason's assembled extension.", "Vegetation ahead")],
  [169, "Shared dependency matrix", "Shared measurements and datasets.", d("shared", "Pairs of slots that rest on the same instrument.", "Vegetation ahead")],
  [170, "Derivation depth distribution", "Distance from the original measurement.", d("depth", "Steps from a slot back to a source, along the longest way, for every reason.")],
  [171, "Physical derivation graph", "Observations, transformations and outputs.", d("derivation", "A reason's extension as it is assembled for the place: instruments, datasets, readings, derived slots, estimates.", "Vegetation ahead")],
  [172, "Observational provenance graph", "Entities, activities and instruments.", d("provenance", "The same edges as template 171, in space and as flows.", "Vegetation ahead")],
  [173, "Independent evidence path plot", "Distinct paths to one quantity.", d("paths", "Pick the estimates of the goal: the instruments under each. Estimates that share every instrument are one observation read several ways.", "Vegetation ahead")],
  [174, "Circularity detection graph", "Evidence reused as confirmation.", d("circular", "Pairs of slots on one instrument; two estimates of the goal among them are not independent confirmations.", "Vegetation ahead")],
  [175, "Admission and exclusion timeline", "Decisions as records grow.", d("heldTimeline", "The exchange admits or excludes no reading. What it does decide is whether each past forecast held, and that is drawn through time.")],
  [176, "Admission status distribution", "Counts with a declared denominator.", d("status", "Every slot of every reason, by whether the exchange could bind it to a source or a tool for this place. The denominator is the slots the reasons declare.")],
  [177, "Observational closure map", "Regions meeting admission criteria.", r("not-applicable", "an admission rule over an area; the exchange gives verdicts per reason, on the Reasons page")],
  [178, "Observational closure timeline", "Quantities meeting criteria through time.", r("not-applicable", "an admission rule; template 187 shows what was readable in each year")],
  [179, "Unresolved quantity map", "Open quantities by place.", r("not-applicable", "more than one place: the exchange has one profile")],
  [180, "Blocker dependency graph", "What is missing, and what waits on it.", d("blockers", "The weather engine's tools by the inputs they take: which can be asked with the bands held, and which wait for an input.")],
  [181, "Sensor ablation plot", "Changes when sources are removed.", r("no-model", "the reasons run again with a source left out")],
  [182, "Marginal observational contribution", "Gain from one more observation.", r("no-model", "the reasons run again with a source added")],
  [183, "Sensor combination matrix", "Outcomes per combination of sources.", r("no-model", "the reasons run for each combination of sources")],
  [184, "Observation selection surface", "Expected benefit under an objective.", r("no-model", "a stated objective to choose observations by")],
  [185, "Resolution-dependent determination", "Results across resolutions.", d("levels", "The ground at three cell sizes; the Changes page tests two captures at seven block sizes.")],
  [186, "Receiver-floor sensitivity", "Decisions as floors vary.", r("no-model", "the extensions run at other floors; each runs at the one floor its page states")],
  [187, "Knowledge growth diagram", "What becomes determinable, stage by stage.", d("growth", "Readings added in each year, by what was read. It shows what there was to read, not what was right.")],
  [188, "Knowledge transition graph", "Transitions among decision states.", r("no-reading", "runs kept through time; a run's record is made in the browser and not kept")],
  [189, "Conservation residual plot", "Unresolved energy or mass.", r("no-reading", "every term of a budget; only rain and reference evapotranspiration are read")],
  [190, "Physical consistency field", "Agreement and disagreement by place.", p("/dashboard/predictions", "each cell of the newest capture, inside or outside the band predicted for it")],
  [191, "Joint uncertainty projection", "Dimensions of joint uncertainty.", r("no-model", "bands that depend on one another; each band here stands alone")],
  [192, "Identifiability plot", "Unique and indistinguishable states.", r("no-model", "a model with states to tell apart")],
  [193, "Observational equivalence classes", "States indistinguishable at the floors.", r("no-model", "a model with states to tell apart")],
  [194, "Counterfactual observation comparison", "Outcomes under other sources.", r("no-model", "the reasons run with other sources")],

  // Statistics and checks.
  [195, "Scatter plot", "Two numerical quantities.", d("scatter")],
  [196, "Three-dimensional scatter plot", "Three numerical quantities.", d("scatter3d")],
  [197, "Scatter plot matrix", "Pairwise relations.", d("splom", "The six pairs of four of the day's numbers, as six linked scatters.")],
  [198, "Parallel coordinates", "Many variables per record.", r("no-mark", "a mark for lines across parallel axes")],
  [199, "Histogram", "Empirical frequency distribution.", d("hist")],
  [200, "Two-dimensional density plot", "Concentration in two dimensions.", d("density")],
  [201, "Kernel density estimate", "A smoothed distribution.", r("no-mark", "a smoothed curve; template 199 draws the counts themselves")],
  [202, "Empirical cumulative distribution function", "Share at or below a value.", d("ecdf", null, "greenness (Terra)")],
  [203, "Box plot", "Quantiles and dispersion.", r("no-mark", "a box mark; template 205 draws every reading in its group")],
  [204, "Violin plot", "Distribution shape.", r("no-mark", "a violin mark; template 205 draws every reading in its group")],
  [205, "Strip plot", "Individual grouped observations.", d("strip")],
  [206, "Quantile–quantile plot", "Quantiles against a reference.", d("qq", "Against a normal of the same mean and spread.", "greenness anomaly (Terra)")],
  [207, "Probability–probability plot", "Cumulative probabilities compared.", r("no-model", "it would repeat template 206 on another axis and is not computed")],
  [208, "Correlation matrix", "Pairwise relations.", d("correlation", "Drawn as one point per pair. spectacular's matrix colours a cell by its rows, not by a value.")],
  [209, "Covariance matrix", "Joint variation.", r("no-mark", "a grid coloured by a value; the correlations are template 208")],
  [210, "Autocorrelation function", "Dependence across lags.", d("lags", "Greenness against itself, sixteen days at a time; pick the pair in the bars.")],
  [211, "Cross-correlation function", "Dependence between two sequences.", d("lags", "The departure of greenness against the departure of rain some periods before; pick the pair in the bars.")],
  [212, "Spatial variogram", "Dependence by distance and direction.", d("variogram", "Of the middle heights of the ground, along rows and along columns.")],
  [213, "Power spectral density", "Variance across frequencies.", d("spectrum", "Fourier terms of a daily series with no gaps; the year shows at one cycle a year.", "soil temperature, 0–7 cm")],
  [214, "Wavelet scalogram", "Structure across time and scale.", r("no-model", "a wavelet transform")],
  [215, "Observed-versus-derived plot", "Validation against what was observed.", d("checkScatter", "Every past forecast of “vegetation ahead”, made with what was known then, against the greenness that was then read.")],
  [216, "Residual time series", "Disagreement through time.", d("residualSeries", "The forecasts are bands; the residual is the reading less the band's middle, and how far outside the band it lay.")],
  [217, "Residual histogram", "Distribution of disagreement.", d("residualHist")],
  [218, "Residual-versus-fitted plot", "Bias and uneven spread.", d("residualFitted")],
  [219, "Bland–Altman plot", "Agreement between two methods.", d("agreement", "Terra's and Aqua's greenness of the same cell where their periods share eight days. One design of instrument on two satellites, one retrieval.")],
  [220, "Empirical interval coverage plot", "How often bands held.", d("coverageCheck", "The share is printed above the views; the reason states how often its bands may miss.")],
  [221, "Probabilistic calibration diagram", "Stated probabilities against frequencies.", r("not-applicable", "a model that states probabilities; the exchange's bands are bounds, and template 220 holds them to what happened")],
  [222, "Uncertainty–error relationship", "Stated uncertainty against error.", d("widthError")],
  [223, "Sensitivity analysis plot", "Influence of inputs.", r("no-model", "the reasons run with their inputs moved")],
  [224, "Parameter response surface", "Output across parameters.", r("no-model", "the reasons run over a grid of their parameters")],
  [225, "Resolution convergence plot", "Quantities against resolution.", r("no-model", "one quantity computed at several resolutions; the ground at three cell sizes is template 19")],
  [226, "Experimental learning curve", "Evaluation against sample size.", d("learning", "The width of each past forecast against the past years it had to go on.")],
  [227, "Error decomposition", "Identified sources of error.", r("no-model", "an error split by its sources")],
  [228, "Experimental comparison matrix", "Configurations against metrics.", d("classes", "The three ways “vegetation ahead” chooses past years, against whether their bands held.")],
  [229, "Baseline improvement plot", "Differences from a reference method.", d("baseline", "Every earlier year is the plain way; the other two choose the years most alike. Narrower is better only if the band still holds.")],
  [230, "Computational scaling plot", "Cost against size.", r("no-reading", "timings kept across runs")],
  [231, "Implementation equivalence plot", "Agreement between implementations.", d("equivalence", "A satellite's height above the horizon, by the exchange's engine and by the page. Two computations of one thing; their agreeing is not a second observation.")],
  [232, "Experimental reproducibility timeline", "Repeated runs.", r("no-reading", "runs kept through time")],

  // Categories and records.
  [233, "Categorical bar chart", "Counts by class.", d("bars")],
  [234, "Grouped bar chart", "Comparison across groups.", r("no-mark", "bars side by side; spectacular stacks them, which is template 235")],
  [235, "Stacked bar chart", "Additive composition.", d("stacked")],
  [236, "Categorical matrix", "Two categorical properties.", d("categories")],
  [237, "Numerical heatmap", "A quantity on two dimensions.", d("heatmap", "A cell's colour is a count of rows, so the table drawn is the days with 1 mm of rain or more.")],
  [238, "Sankey diagram", "Transfers of an additive quantity.", d("toolSankey", "A flow's width is a count of edges, not a physical quantity.")],
  [239, "Alluvial diagram", "Membership through stages.", r("no-mark", "flows through more than two columns")],
  [240, "Layered process graph", "Measurement, derivation and decision.", d("derivation", null, "The next capture")],
  [241, "Arc diagram", "Relationships along an axis.", d("toolArc")],
  [242, "Directed network graph", "Records, instruments and models.", d("toolGraph", "Drawn in layers, left to right.")],
  [243, "Three-dimensional network graph", "Relational exploration.", d("toolNet")],
  [244, "Hierarchical tree", "A hierarchy.", r("no-mark", "a tree mark")],
  [245, "Dendrogram", "Clustering under a declared distance.", r("no-mark", "a tree mark, and a clustering to draw")],
  [246, "Treemap", "Hierarchical additive measures.", r("no-mark", "nested rectangles")],
  [247, "Set intersection diagram", "Membership relationships.", r("no-mark", "overlapping regions")],
  [248, "UpSet plot", "Many-set intersections.", r("no-mark", "a matrix of set memberships with bars")],
  [249, "Calendar heatmap", "Daily or monthly coverage.", d("calendar", "By month and year.")],
  [250, "Observation event raster", "Discrete events across sources.", d("raster")],
];

const familyOf = (n) => FAMILIES.find((f) => n >= f.from && n <= f.to);

const hrefOf = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));

/** The charts of the section pages that draw a template: `[{section, label, href, title, kind}]`. */
function chartsOf(n) {
  return DRAWN.filter((d) => d.n === n).map((d) => ({ section: d.section, label: hrefOf[d.section]?.label ?? d.section, href: hrefOf[d.section]?.href ?? null, title: d.title, kind: d.kind }));
}

/** Every template: `{n, id, name, what, family, figure? | page? | refused?, …}`. */
export const TEMPLATES = Object.freeze(
  LIST.map(([n, name, what, does]) =>
    Object.freeze({
      n,
      id: `${n}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
      name,
      what,
      family: familyOf(n).id,
      ...does,
      sections: chartsOf(n),
      state: does.figure || chartsOf(n).length ? "drawn" : does.page ? "page" : "refused",
    })
  )
);

/** The template with this number, or `null`. */
export const template = (n) => TEMPLATES.find((t) => t.n === Number(n)) ?? null;

/** How many templates are drawn, on a page, and refused: overall, per family, and per reason refused. */
export function tally(templates = TEMPLATES) {
  const count = (list) => ({
    total: list.length,
    drawn: list.filter((t) => t.state === "drawn").length,
    page: list.filter((t) => t.state === "page").length,
    refused: list.filter((t) => t.state === "refused").length,
  });
  const why = {};
  for (const t of templates) if (t.state === "refused") why[t.refused] = (why[t.refused] ?? 0) + 1;
  const charts = templates.flatMap((t) => t.sections);
  return { ...count(templates), kinds: new Set(DRAWN.map((d) => d.kind)).size, charts: new Set(DRAWN.map((d) => `${d.section}|${d.title}`)).size, in_sections: templates.filter((t) => t.sections.length).length, links: charts.length, families: Object.fromEntries(FAMILIES.map((f) => [f.id, count(templates.filter((t) => t.family === f.id))])), why };
}
