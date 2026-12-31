# Scientific visualisation catalogue

**Application:** Skukuza experimental observatory / Spectacular Charts.

These 250 scientific visualisation types are reusable scientific templates, not a requirement for 250 separate renderers. Each should resolve onto graphical primitives, scientific transformations, coordinate systems, quantity kinds, uncertainty encodings and selection predicates. They are prospective capabilities; their applicability depends on the available observations and models.

## Geospatial, topographic and subsurface

1. **Geospatial observation map.** Points, lines, footprints, fields, volumes and instruments in a declared CRS.
2. **Digital elevation model (DEM).** Elevation with horizontal resolution, vertical resolution and datum.
3. **Three-dimensional terrain surface.** Navigable geometry with optional overlays and declared vertical exaggeration.
4. **Topographic contour map.** Elevation isolines at declared intervals.
5. **Hillshade and shaded relief.** Illumination from arbitrary or astronomically determined light.
6. **Slope magnitude map.** Terrain inclination in degrees or percent.
7. **Terrain aspect map.** Circular orientation relative to north.
8. **Terrain curvature map.** Profile and plan curvature under declared conventions.
9. **Ruggedness and roughness map.** Local variability with declared neighbourhood and estimator.
10. **Topographic transect.** Vertical profile along a selected geographic path.
11. **Subsurface stratigraphic column.** Ordered units and thicknesses; explicitly unknown intervals.
12. **Subsurface cross-section.** Relationships between columns along a path.
13. **Three-dimensional subsurface volume.** Geological, soil or groundwater structures and unresolved regions.
14. **Viewshed map.** Visible and obstructed regions from an observer; declared curvature and refraction models.
15. **Horizon profile.** Horizon elevation against azimuth, with celestial and satellite trajectories.
16. **Sky-view factor map.** Fraction of visible celestial hemisphere.
17. **Surface displacement map.** Position changes and registration uncertainty.
18. **Volumetric terrain change.** Differences of surfaces and material volume integration.
19. **Multiresolution terrain comparison.** Synchronous comparison of different DEM representations.
20. **Terrain uncertainty map.** Elevation bands, interpolation errors and unresolved terrain.

## Geodesy, satellite dynamics and time

21. **Three-dimensional orbital trajectory.** Position and velocity in declared inertial or Earth-fixed frames.
22. **Satellite ground-track map.** Projected trajectories and acquisition swaths.
23. **Satellite skyplot.** Polar azimuth/elevation plot from an observer.
24. **Satellite visibility timeline.** Geometric visibility and declared reception requirements.
25. **Terrain-obstructed satellite visibility.** Trajectories relative to horizon masks.
26. **Satellite acquisition footprint map.** Spatial support, epoch and viewing geometry.
27. **Satellite revisit interval map.** Elapsed time between acquisition opportunities.
28. **Satellite range and range-rate profile.** Slant range and radial velocity through time.
29. **Doppler frequency profile.** Predicted and observed shifts.
30. **Orbital residual plot.** Predicted states versus independent ephemerides.
31. **Geometric dilution of precision.** Geometry-dependent contribution to positioning uncertainty.
32. **Position uncertainty ellipsoid.** Declared statistical covariance region or deterministic bound; distinguish them.
33. **Clock offset time series.** Clock differences relative to a time scale.
34. **Clock drift and stability plot.** Frequency deviation and Allan deviation where applicable.
35. **Signal propagation delay decomposition.** Geometry, clocks, ionosphere, troposphere and corrections.
36. **Temporal synchronisation residual.** Differences between independent event-time estimates.
37. **Temporal acquisition coverage.** Availability, gaps and overlaps.
38. **Geolocation candidate field.** Admissible, excluded and unresolved location regions.
39. **Acquisition time candidate distribution.** Admissible time sets; no implied probability.
40. **Spatiotemporal trajectory.** Motion through three spatial dimensions and time.

## Atmospheric and meteorological

41. **Meteorological time series.** Temperature, pressure, moisture, wind and precipitation.
42. **Atmospheric vertical profile.** Quantities against altitude or pressure.
43. **Skew-T log-P diagram.** Temperature, dew point, parcel trajectories and stability.
44. **Tephigram.** Thermodynamic transformations and atmospheric stability.
45. **Hodograph.** Horizontal wind vectors across altitude.
46. **Wind rose.** Directional frequencies and speed distribution.
47. **Wind vector field.** Two- or three-dimensional wind components.
48. **Atmospheric streamlines.** Instantaneous flow direction.
49. **Atmospheric pathlines.** Parcel trajectories in time-varying flow.
50. **Atmospheric time–height section.** Quantities across time and altitude.
51. **Atmospheric geographical section.** Vertical structure along a transect.
52. **Atmospheric isosurface.** Surfaces of constant physical quantity.
53. **Atmospheric pressure field.** Explicit station or reference-level pressure.
54. **Atmospheric density field.** Spatial and vertical air density.
55. **Humidity and vapour pressure field.** Spatial moisture quantities.
56. **Atmospheric stability profile.** Lapse rates, inversion layers and potential temperature.
57. **Convective energy plot.** CAPE, inhibition and parcel trajectories.
58. **Precipitation intensity and accumulation map.** Rainfall through space and time.
59. **Solar radiation field.** Direct, diffuse, reflected and total irradiance.
60. **Solar and lunar trajectory diagram.** Apparent positions and horizon intersections.
61. **Terrain shadow progression.** Time-dependent terrain and structure shadows.
62. **Optical refractivity field.** Atmospheric optical propagation properties.
63. **Radio refractivity field.** Atmospheric radio propagation properties.
64. **Acoustic propagation field.** Sound speed, travel times and supported rays.
65. **Atmospheric anomaly map.** Departures from a declared reference.
66. **Diurnal and seasonal climatology.** Aggregations, variability and sample counts.

## Satellite imagery and remote sensing

67. **Natural-colour compositor.** Visible spectral channels.
68. **False-colour compositor.** Declared spectral channel assignments.
69. **Multispectral band explorer.** Independent inspection of individual bands.
70. **Hyperspectral cube.** Two spatial dimensions and a spectral dimension.
71. **Spectral signature plot.** Reflectance or radiance against wavelength.
72. **Spectral index map.** NDVI, EVI, SAVI, NDWI, NDMI, NBR and others; exact formula and bands.
73. **Spectral index time series.** Index changes within pixels or regions.
74. **Spectral feature-space scatter.** Relationships between bands or indices.
75. **Land surface temperature map.** Retrieved surface temperature, not brightness or air temperature.
76. **Thermal anomaly map.** Departures from reference temperature.
77. **Surface albedo map.** Reflected fraction of solar energy.
78. **Fractional vegetation cover map.** Estimated vegetation fraction.
79. **Leaf area index map.** Estimated leaf area per ground area.
80. **Canopy height model.** Vegetation height relative to terrain.
81. **Vegetation structural profile.** Vertical distribution from LiDAR or other structural observations.
82. **Radar backscatter map.** Polarisation, incidence angle and processing convention.
83. **Radar polarimetric visualisation.** Model-dependent scattering properties.
84. **Interferometric phase map.** Phase differences between acquisitions.
85. **Interferometric coherence map.** Radar observation coherence.
86. **Interferometric displacement map.** Line-of-sight displacement and ambiguity.
87. **Cloud and atmospheric obstruction mask.** Cloud, shadow, haze and invalid regions.
88. **Image registration residual map.** Spatial correspondence errors.
89. **Multitemporal image comparison.** Registered swipe, alternating or side-by-side views.
90. **Image difference map.** Numerical changes between comparable epochs.
91. **Land-cover transition matrix.** Class transitions.
92. **Satellite–ground observation comparison.** Registered remote and ground measurements.
93. **Sensor footprint and mixed-pixel plot.** Pixel support and surface mixtures.
94. **Remote sensing quality and uncertainty map.** Retrieval bounds, flags and invalid pixels.

## Hydrology, geology and ecosystems

95. **Catchment map.** Drainage boundaries and contributing regions.
96. **Surface flow direction map.** Modelled surface movement.
97. **Flow accumulation map.** Upstream area or accumulated flow.
98. **Drainage network.** Rivers, tributaries and topology.
99. **Hydrological longitudinal profile.** River elevation, gradient and water level.
100. **River cross-section.** Channel geometry and discharge properties.
101. **Hydrograph.** Discharge, water level and precipitation through time.
102. **Flood inundation map.** Observed or modelled extent.
103. **Flood depth map.** Water height above terrain.
104. **Three-dimensional floodwater volume.** Inundation geometry and volume integration.
105. **Flood progression animation.** Time-varying extent, depth and volume.
106. **Soil moisture map.** Observed or estimated water content.
107. **Soil moisture depth–time section.** Vertical moisture development.
108. **Subsurface thermal profile.** Temperature and gradients by depth.
109. **Subsurface thermal propagation.** Heating and cooling across time and depth.
110. **Water balance diagram.** Precipitation, runoff, evapotranspiration, storage and residual.
111. **Surface energy balance diagram.** Net radiation, sensible and latent heat, ground heat and storage.
112. **Surface energy balance time series.** Flux components and closure residual.
113. **Bowen ratio plot.** Sensible-to-latent heat ratio; flag near-zero denominator.
114. **Evapotranspiration map.** Estimated water transfer to atmosphere.
115. **Flux tower footprint map.** Modelled contributing area under atmospheric conditions.
116. **Ecosystem carbon exchange time series.** NEE, GPP and respiration; distinguish measured from partitioned.
117. **Vegetation phenology diagram.** Growth, senescence and recovery.
118. **Vegetation–precipitation response plot.** Relationships including temporal lags.
119. **Biomass distribution map.** Observed or estimated biomass.
120. **Fire extent and progression map.** Spatiotemporal observed fire extent.
121. **Burn severity map.** Declared spectral or field indicators.
122. **Post-disturbance recovery plot.** Longitudinal vegetation, soil and thermal conditions.
123. **Coupled water–energy–carbon exchange diagram.** Physical interrelations and residuals.

## Optical, acoustic and audiovisual

124. **Camera frustum.** Pose, field of view and projected observation volume.
125. **Camera trajectory reconstruction.** Spatial and temporal estimated camera motion.
126. **Image feature correspondence map.** Matched features across images.
127. **Optical flow field.** Apparent image motion.
128. **Depth and disparity map.** Estimated depth/disparity with uncertainty.
129. **Three-dimensional point cloud.** Reconstructed scene geometry.
130. **Shadow geometry diagram.** Objects, shadows, terrain and light directions.
131. **Solar observation residual plot.** Observed versus astronomical solar positions.
132. **Image sensor noise profile.** Noise against intensity, conditions and location.
133. **Optical distortion field.** Lens distortion and correction residuals.
134. **Video frame timing diagram.** Acquisition times, irregularities and playback transformations.
135. **Shot segmentation timeline.** Boundaries between analysed shots.
136. **Audio waveform.** Signal amplitude over time.
137. **Frequency spectrum.** Signal energy across frequencies.
138. **Time–frequency spectrogram.** Acoustic or optical temporal frequency content.
139. **ENF trace.** Extracted electrical network frequency and independent grid record.
140. **Audiovisual event synchronisation diagram.** Correspondence between visible and acoustic events.
141. **Acoustic arrival-time field.** Travel times in a spatial domain.
142. **Acoustic source localisation map.** Candidate source positions satisfying declared constraints.
143. **Physical commitment matrix.** Satisfied, contested or open acquisition commitments.
144. **Receiver-floor comparison.** Findings under different receiver resolutions and thresholds.

## Motion, kinematics and dynamical systems

145. **Observer trajectory map.** Position solutions and uncertainty.
146. **Displacement–time diagram.** Displacement relative to a reference.
147. **Velocity–time diagram.** Velocity components and bands.
148. **Acceleration–time diagram.** Linear and angular acceleration.
149. **Orientation visualisation.** Quaternions, matrices or declared angle conventions.
150. **Inertial measurement profile.** Accelerometer, gyroscope and magnetometer readings, drift and calibration.
151. **Dynamical phase portrait.** Position–velocity or other state projections.
152. **State-space trajectory.** Multidimensional dynamical evolution.
153. **Mechanical energy profile.** Kinetic and potential energy and transfers.
154. **Force and resistance decomposition.** Gravitational, aerodynamic and frictional forces.
155. **Environmental mechanical demand profile.** Terrain and atmosphere contributions to locomotion.
156. **Independent trajectory comparison.** GNSS, inertial, optical and terrain-derived paths.
157. **Physiological observation profile.** Available wearable measurements.
158. **Dynamical model residual.** Observed movement versus model-permitted motion.

## Fusion and observational closure

159. **Physical quantity interval plot.** Observational, model-derived and admitted bounds.
160. **Independent solution comparison.** Solutions through distinct observational paths.
161. **Interval intersection diagram.** Compatible and disjoint bands.
162. **Progressive band contraction.** Bounds as constraints accumulate.
163. **Multidimensional admissible state space.** Joint states permitted by all applicable constraints.
164. **Constraint intersection.** Geometric intersections of constraints.
165. **Feasible and infeasible region plot.** Permitted and excluded states.
166. **Constraint satisfaction matrix.** Satisfaction, contradiction and unresolved compatibility.
167. **Observation–quantity dependency matrix.** Direct and indirect constraints.
168. **Sensor ancestry matrix.** Original physical sensors used by each derivation.
169. **Shared dependency matrix.** Shared measurements, calibrations, parameters and datasets.
170. **Derivation depth distribution.** Distance from original measurement under a declared convention.
171. **Physical derivation graph.** Observations, models, transformations and outputs.
172. **Observational provenance graph.** Entities, activities, agents and instruments.
173. **Independent evidence path plot.** Distinct paths to the same quantity.
174. **Circularity detection graph.** Evidence reused in invalid confirmation.
175. **Admission and exclusion timeline.** Decision changes as records grow.
176. **Admission status distribution.** Counts and proportions with declared denominator.
177. **Observational closure map.** Regions satisfying admission criteria.
178. **Observational closure timeline.** Quantities meeting criteria through time.
179. **Unresolved quantity map.** Geographical open quantities.
180. **Blocker dependency graph.** Missing measurements, conventions, models and constraints.
181. **Sensor ablation plot.** Metric changes when sources are removed.
182. **Marginal observational contribution.** Conditional information gain from an additional observation.
183. **Sensor combination matrix.** Outcomes for different source combinations.
184. **Observation selection surface.** Expected benefit under a declared objective and assumptions.
185. **Resolution-dependent determination.** Results across different spatial, temporal or numerical resolutions.
186. **Receiver-floor sensitivity.** Decisions as floors vary.
187. **Knowledge growth diagram.** Newly determinable quantities at successive stages.
188. **Knowledge transition graph.** Transitions among decision states; basis stays distinct.
189. **Conservation residual plot.** Unresolved energy, mass, momentum or charge.
190. **Physical consistency field.** Spatial agreement and disagreement under declared models.
191. **Joint uncertainty projection.** Selected dimensions of joint uncertainty; preserve dependencies.
192. **Identifiability plot.** Unique, weakly constrained and indistinguishable states.
193. **Observational equivalence classes.** States indistinguishable at declared floors.
194. **Counterfactual observation comparison.** Outcomes under alternative source availability or configurations.

## Statistics and experimental validation

195. **Scatter plot.** Relations between two numerical quantities.
196. **Three-dimensional scatter plot.** Relations among three numerical quantities.
197. **Scatter plot matrix.** Pairwise multivariate relations.
198. **Parallel coordinates.** Multivariate comparison of records or candidate states.
199. **Histogram.** Empirical frequency distribution.
200. **Two-dimensional density plot.** Concentration in numerical space.
201. **Kernel density estimate.** Smoothed distribution with declared bandwidth.
202. **Empirical cumulative distribution function.** Cumulative proportion at or below a value.
203. **Box plot.** Quantiles and dispersion.
204. **Violin plot.** Distribution shape and summaries.
205. **Strip plot.** Individual grouped observations.
206. **Quantile–quantile plot.** Empirical or theoretical quantile comparison.
207. **Probability–probability plot.** Cumulative probability comparison.
208. **Correlation matrix.** Pairwise statistical relations, not necessarily causal.
209. **Covariance matrix.** Joint variation.
210. **Autocorrelation function.** Temporal dependence across lags.
211. **Cross-correlation function.** Dependence between sequences across lags.
212. **Spatial variogram.** Spatial dependence by distance and direction.
213. **Power spectral density.** Signal variance or power across frequencies.
214. **Wavelet scalogram.** Signal structure across time and scale.
215. **Observed-versus-derived plot.** Independent validation comparison.
216. **Residual time series.** Temporal validation disagreement.
217. **Residual histogram.** Empirical distribution of disagreement.
218. **Residual-versus-fitted plot.** Bias, heteroscedasticity and model misspecification.
219. **Bland–Altman plot.** Agreement between two methods against their mean.
220. **Empirical interval coverage plot.** Fraction of independent references inside bands.
221. **Probabilistic calibration diagram.** Declared probabilities versus empirical frequencies; only for probabilistic models.
222. **Uncertainty–error relationship.** Reported uncertainty versus validation error.
223. **Sensitivity analysis plot.** Input and parameter influence.
224. **Parameter response surface.** Output across parameter combinations.
225. **Resolution convergence plot.** Quantities against resolution.
226. **Experimental learning curve.** Evaluation versus sample size or observation availability.
227. **Error decomposition.** Identified error sources and dependencies.
228. **Experimental comparison matrix.** Configurations versus metrics.
229. **Baseline improvement plot.** Differences relative to a declared reference method.
230. **Computational scaling plot.** Runtime, memory and storage versus complexity.
231. **Implementation equivalence plot.** Agreement between implementations.
232. **Experimental reproducibility timeline.** Repeated runs with recorded configurations.

## Relational, categorical and record visualisations

233. **Categorical bar chart.** Counts or declared aggregates by class.
234. **Grouped bar chart.** Comparison across groups.
235. **Stacked bar chart.** Additive composition.
236. **Categorical matrix.** Joint distribution of two categorical properties.
237. **Numerical heatmap.** Quantity on two dimensions.
238. **Sankey diagram.** Transfers of additive quantities with units and balance conventions.
239. **Alluvial diagram.** Category membership transitions.
240. **Layered process graph.** Measurement, correction, derivation and decision.
241. **Arc diagram.** Relationships along an ordered axis.
242. **Directed network graph.** Relationships between records, instruments and models.
243. **Three-dimensional network graph.** Relational exploration.
244. **Hierarchical tree.** Taxonomic, geological or computational hierarchy.
245. **Dendrogram.** Clustering under a declared method and distance.
246. **Treemap.** Hierarchical additive measures.
247. **Set intersection diagram.** Membership relationships.
248. **UpSet plot.** Many-set intersections.
249. **Calendar heatmap.** Daily coverage, events or executions.
250. **Observation event raster.** Discrete events across sources, locations or quantity types.

## Template registry: minimum fields

- Stable identifier, scientific name, domain and description.
- Required and optional quantity kinds, dimensions and units.
- Dataset references, coordinate system and transformations.
- Graphical marks and visual encodings.
- Selection predicates and inspector bindings.
- Uncertainty encoding and provenance.
- Applicability and refusal conditions.
- Methodological references.

## Common rendering requirements

Expose units, variable definition, CRS/vertical datum, epoch/time scale, source, resolution, uncertainty, colour scale, missing-value handling, processing level, model assumptions, receiver floors, ancestry and validation. Every mark must be traceable to contributing records, including aggregates and downsampled views. Render deterministic bounds as bounds, not manufactured probability distributions. Preserve the distinction between filtering, scientific fusion and admission.
