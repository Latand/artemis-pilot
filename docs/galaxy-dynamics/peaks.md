# Milky Way spiral generations and resolved stars

[Issue #18](https://github.com/Latand/artemis-pilot/issues/18) · [Model and assumptions](../galaxy-dynamics.md)

## The same orientation at each peak

At `33a6abc` the time-dependent winding vanishes every 250 Myr. Aligning
the camera with the spiral generation removes its seeded angular offset.
The baseline then repeats the same narrow outer dust lanes and the same
young-star ridges, even as the central bar and small clouds move.
At `19e50b0` the arms have a different radial pitch at each peak.
Look at the sweep of the lanes at the bottom and right of the +1 Gyr disk.

These are native 360 × 360 WebGL captures at fixed exposure 0.15. The time
coordinate is relative to the simulated present. The camera follows the
spiral attachment angle. The bar rotates independently.

| Epoch | Baseline | With varying pitch |
| --- | --- | --- |
| −500 Myr | ![Baseline −500 Myr](peaks/before/face-aligned_m0500.png) | ![New −500 Myr](peaks/after/face-aligned_m0500.png) |
| Present | ![Baseline present](peaks/before/face-aligned_p0000.png) | ![New present](peaks/after/face-aligned_p0000.png) |
| +250 Myr | ![Baseline +250 Myr](peaks/before/face-aligned_p0250.png) | ![New +250 Myr](peaks/after/face-aligned_p0250.png) |
| +500 Myr | ![Baseline +500 Myr](peaks/before/face-aligned_p0500.png) | ![New +500 Myr](peaks/after/face-aligned_p0500.png) |
| +1 Gyr | ![Baseline +1 Gyr](peaks/before/face-aligned_p1000.png) | ![New +1 Gyr](peaks/after/face-aligned_p1000.png) |
| +3 Gyr | ![Baseline +3 Gyr](peaks/before/face-aligned_p3000.png) | ![New +3 Gyr](peaks/after/face-aligned_p3000.png) |

At +125 Myr two generations have equal weight. The view below follows the
mean pattern speed over an inner-disk region, from 9.5 kpc above the plane.

| Baseline | With varying pitch |
| --- | --- |
| ![Baseline handover](peaks/before/region-corot_p0125.png) | ![New handover](peaks/after/region-corot_p0125.png) |

## What the measurements cover

- The model test samples the young-star modulation on 24 rings from 5 to
  14.2 kpc. It subtracts each ring's mean and finds the best correlation
  with the present over 256 common azimuthal shifts. At all 80 other peaks
  from −10 to +10 Gyr the baseline scores 1.000. The new values range from
  0.302 to 0.569. Between adjacent peaks the mean correlation is 0.496 and
  the maximum is 0.930. This calculation isolates the arms from the bar,
  clouds, display exposure and background.
- Each revision completed 24 frames in Chromium 153 with ANGLE and Vulkan
  SwiftShader. At the present all three PNGs match byte for byte across
  revisions. Mean RGB over the aligned face-on views stays between 14.64
  and 14.70 on a 0–255 scale. The sampled total V luminosity changes by
  at most 0.17% across the three integration checks. The maximum number of
  dust-lane crossings per radial line is 5.61 versus 3.61 at the present.
- For old stars the field worker and diffuse model agree to within
  2.4 × 10⁻¹⁴ in modulation across 1,800 positions. Every one of the 80,508
  old stars in the brute-force reference is selected. Across 65,195 sampled
  points on young-star orbits, none exceeds its worker pool bound.
- At +125 Myr the model predicts 13,718 young stars in the sampled field
  and a mean modulation of 4.219. The deterministic draw gives 13,633 and
  4.218. Both generations contribute at that instant. A map 120 Myr later
  still contains one of them, so the difference from that later view is
  smaller than at the single-generation peaks.

The test field covers the procedural disk outside the ship's active
neighbourhood. `galaxy.js` keeps the local 8 pc identity and epicycle
model. `galaxyMorphology.js` draws external galaxies and has no role in
the Milky Way volume. Neither path changed here.

## Zoom and mobile settings

These views at +125 Myr combine the volume and the resolved field. Both
runs use the same target region and fixed exposure of 0.09. The point
budget is 60,000 candidates with 30% headroom. The worker can reduce the
shared magnitude limit as the camera enters a more crowded region.

| View | Baseline | Updated field |
| --- | --- | --- |
| 6 kpc above | ![Baseline 6 kpc](peaks/before/z6000_p0125.png) | ![Updated 6 kpc](peaks/after/z6000_p0125.png) |
| 600 pc above | ![Baseline 600 pc](peaks/before/z600_p0125.png) | ![Updated 600 pc](peaks/after/z600_p0125.png) |
| Inside the disk | ![Baseline inside](peaks/before/inside_p0125.png) | ![Updated inside](peaks/after/inside_p0125.png) |

The original controller only checked each bin on arrival. During the
−500 Myr descent the baseline reached at least 263,486 candidates while
the next selection was being built. At +125 Myr it reached 208,553.
The updated controller reserves capacity across all bins in a selection.
At −500 Myr the live field peaked at 77,945 and the replacement at 75,711.
Each set has its own ceiling of 78,000. The regression test checks this
throughout the transition, including the time before a new limit settles.

The measurements use headless Chromium with SwiftShader on a shared CPU.
They cover shader compilation, actual rendered frames and worker activity.
Physical mobile GPU timing, browser power use and sustained device frame
rates remain unmeasured.

### Timing and coverage

Local profiling stopped when the shared machine became overloaded. The
candidate completed eight settled zoom frames out of nine and 55 volume
samples out of 75. The missing zoom view is inside the disk at +1 Gyr.
The tables use only matching completed frames and complete repeats.
The separate reverse-order browser run produced no frames before the stop.
Reverse-time equality is covered by the deterministic model checks.

The [baseline zoom report](peaks/before/zoom.json) and
[candidate zoom report](peaks/after/zoom.json) cover the same first eight
views. Candidate `19374a8` stayed within the limits across those views.
The largest live selection held 77,945 candidates, the largest staged
selection held 77,980, and the worker reported up to 2,899,820 cached
records after trimming against its 2,900,000 limit.

| Zoom measurements, 320 × 200 | Baseline | Candidate |
| --- | ---: | ---: |
| Bin builds through view 8 | 3,345 | 2,781 |
| Cumulative time inside worker builds | 304.6 s | 177.0 s |
| Median of the eight field-only draw medians | 88.8 ms | 133.7 ms |
| Volume render targets per view | 426,667 bytes | 426,667 bytes |

Field-only draws took longer in this run. The samples include software
rendering and synchronous readback, with different candidate counts and
machine contention. These data establish the capacity bound. A controlled
hardware comparison is needed to attribute the timing difference.

The [baseline volume report](peaks/before/volume-cost.json) and
[candidate volume report](peaks/after/volume-cost.json) use the first
three complete repeats for comparison. Each repeat includes five epochs
per view with mobile shader settings. The generation-peak case advances
250 Myr per repeat in the benchmark despite the zero placeholder in its
`tMyr` field. The volume shader in `19e50b0` is unchanged in `19374a8`.

| Full 320 × 200 integration, median of 15 samples per view | Baseline | Candidate |
| --- | ---: | ---: |
| Face-on | 1,685 ms | 1,675 ms |
| Inner region | 2,688 ms | 2,294 ms |
| From the Sun | 12,271 ms | 11,642 ms |

## Reproduction

Run the capture scripts from this branch. Set `ROOT` to an installed copy
of `33a6abce5fc2f90a49d44b26b83ae7901c6b2a8e` for the baseline or to
`.` for the candidate. Use a separate `OUT` directory for each run.
The scripts accept `PLAYWRIGHT_CHROMIUM` for a local Chromium executable.

```sh
bun install --frozen-lockfile
node scripts/smoke-galaxy-dynamics.mjs
node scripts/smoke-resolved-field-budget.mjs
mkdir -p "$OUT"
EPOCH_VIEWS=face-aligned,face-corot,region-corot \
  EPOCH_LIST=-500,0,60,125,250,500,1000,3000 EPOCH_SERIES=0 \
  node scripts/capture-galaxy-epochs.mjs "$ROOT" "$OUT/epochs"
BENCH_MOBILE=1 BENCH_REPEATS=5 \
  node scripts/benchmark-galaxy-dynamics.mjs "$ROOT" "$OUT/cost.json"
ZOOM_MOBILE=1 ZOOM_SIZE=320x200 ZOOM_VIEWS=z6000,z600,inside \
  ZOOM_LIST=-500,125,1000 ZOOM_FIELD_TIMING=5 ZOOM_CHECK_BUDGET=1 \
  node scripts/capture-galaxy-zoom.mjs "$ROOT" "$OUT/zoom"
```

Omit `ZOOM_CHECK_BUDGET=1` when recording the known baseline overflow.
Run `node scripts/analyze-galaxy-epochs.mjs before/epochs after/epochs`
for the full-frame correlations.
