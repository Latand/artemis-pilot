# Mutual gravity of resolved stars

[Issue #45](https://github.com/Latand/artemis-pilot/issues/45) adds a bounded
stellar solver to the [catalog clock](catalog-star-motion.md). To see the
effect, select **ALPHA CEN A**, zoom out to roughly 75 AU and advance by
several years. The other component orbits in the same scene. Pausing and
rewinding recover the corresponding positions.

## Which objects interact

- The 76 built-in Milky Way stellar destinations form 74 gravitating
  centres. Each centre attracts all 73 others. Alpha Centauri AB and 61 Cygni
  AB each contribute the combined mass of their components at the barycentre.
  Their internal orbits use the individual masses. The nucleus and four
  special black holes keep their previous trajectories.
- Generated Milky Way binaries solve the two-body problem within each pair.
  The generated direction and separation supply the initial radius vector.
  A deterministic perpendicular velocity gives a circular orbit. The axis is
  at least the sum of the model radii. The period uses that axis and both
  current masses, including the generator's remnant and wide-pair limits.
- The remaining procedural population, GPU catalogs, runtime promotions and
  foreign galaxy providers retain their existing motion models. Camera
  selection, HYG load order and ship proximity cannot change the 74 centres.
  The ship's gravity shortlist remains independent of the pair solver.
  Planet orbits remain analytic around their host. The large-scale potential
  receives no feedback. The solver omits stellar collisions, binary tides,
  three-body capture and impulses from player-placed holes.

## Dynamics and replay

`stellarGravity.js` solves for a departure **d** from each unperturbed
epicycle **g**, expressed in world km. The position used for each force is
**p** = **g** + **d**. For one pair with **r** = **p**ⱼ − **p**ᵢ, the
acceleration contributions are μⱼ **r** / (r² + ε²)³ᐟ² and
−μᵢ **r** / (r² + ε²)³ᐟ². Evaluating each pair once makes its net force zero.
The next step uses both updated positions. Departures and their velocities
start at zero at the catalog epoch.

A kick–drift–kick step integrates these weak interactions. Between kicks an
analytic harmonic drift approximates the local tidal response with the
solar-circle radial epicycle frequency in all three directions. This keeps
a kick from producing unlimited straight-line drift across billions of
years. The approximation omits direction-dependent Galactic tides. Catalog
velocities are synthetic, including Proxima's motion relative to Alpha
Centauri. The results are unsuitable for predicting real close encounters.

Canonical steps grow as 128 years + |t|/16. Plummer softening ε is the larger
of 0.01 pc and the distance travelled at 50 km/s over that step. This gives
about 0.01 pc initially, 0.33 pc at 100 kyr, 3.2 pc at 1 Myr and 3.2 kpc at
1 Gyr. Deep seeks retain early deflections while strongly smoothing later
flybys. Binary internal gravity is unsoftened at every epoch.

Only whole signed steps enter the cache. A query drifts from the nearest
checkpoint on the epoch side, leaving history unchanged. Each time direction
has at most 384 steps, about 3.91 MiB of float64 state in total for both
directions. Beyond ±26.4 trillion years only the analytic drift continues.
The cache can be reconstructed from the catalog and clock alone.

## Binary positions

`stellarBinary.js` uses the period, eccentricity, orientation and pericentre
time from [Akeson et al. for Alpha Centauri](https://doi.org/10.3847/1538-3881/abfaff)
and [the NEID orbital fit for 61 Cygni, Table 6](https://doi.org/10.3847/1538-3881/add922).
The latter describes A relative to B, so the model reverses the vector.
Both fits use J2000 as the simulation phase reference. The semimajor axis
follows from the fitted period and the simulator's existing masses via
Kepler's law. Original catalog positions are preserved as identity and
photometry anchors. The former co-located positions now mark the common
centre at the epoch.

`catalogGravity.js` publishes centres on the shared ~19.6-year catalog
cadence. Binary phase follows exact simulation time, even within one
bucket. The mass-weighted internal offsets cancel. For generated pairs the
generator's epoch position belongs to the primary, so the barycentre starts
one secondary mass fraction along the initial separation. Both the named
and active point buffers follow the same CPU records as gravity, selection
and system rendering. The HYG duplicates stay hidden. Companion saves
retain a single primary generator ID and recover the secondary by its
existing `:B` suffix.

## Reproduction and local evidence

Run the following from the repository root after installing dependencies.

```sh
node scripts/smoke-stellar-gravity.mjs
node scripts/smoke-catalog-motion.mjs
node scripts/smoke-active-point-ownership.mjs
node scripts/smoke-deep-stars.mjs
node scripts/benchmark-stellar-gravity.mjs .
node scripts/verify-stellar-gravity.mjs . evidence/stellar-gravity
CATALOG_RIVER_QA=1 node scripts/verify-catalog-motion.mjs . evidence/catalog-motion
```

The new browser fixture uses the application's frame path and reads the
submitted framebuffer immediately. It leaves the HYG sky on and disables
AT-HYG streaming, the procedural field, external galaxy population, river
and bloom to isolate the binary. Pass a checkout of `33a6abc` as the first
argument, a different output directory and `--baseline` to reproduce the
control. The catalog-motion fixture separately exercises the gravity river.

On Chromium/SwiftShader the control images at 0, +12, −12 and 0 years were
byte-identical per viewport. With gravity, both HYG duplicates remained
hidden, both components were active force sources, and their drawn points
agreed with the projected sources within 0.000024 px. Returning to the epoch
reproduced the initial PNG byte for byte.

| Viewport | A movement at +12 yr | B movement at +12 yr |
| --- | ---: | ---: |
| 900 × 640 | 63.75 px | 59.48 px |
| 390 × 780, mobile emulation | 42.44 px | 44.23 px |

A local Node 26.13.1 sample measured the catalog clock alone. First seeks
to +1 and −1 Gyr cost 39.7 and 18.5 ms respectively. After warming the
cache, 10,000 alternating signed epoch updates averaged 0.041 ms and
10,000 hourly updates averaged 0.005 ms. These local timings vary with
host load and exclude discovery, frame drawing and GPU completion.
Physical phone and GPU performance remain unverified.
