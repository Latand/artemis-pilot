# Galaxy encounters and close views

[Issue #20](https://github.com/Latand/artemis-pilot/issues/20) covers the appearance of other galaxies and the one encounter with a simulated orbit, the Milky Way and Andromeda. The dates below belong to that particular scenario.

## What changes on approach

Each population row keeps its catalog ID, orientation, type, scale, color and existing seed. The seed varies arm winding direction, pitch, branching, bar strength and cloud complexes. Spirals have dust lanes and young associations. Irregulars emphasize asymmetric knots. Early types emphasize smooth old light. Andromeda uses two main arms and an offset ring near 10 kpc, motivated by [Gordon et al. (2006)](https://iopscience.iop.org/article/10.1086/501046) and [HELGA II](https://arxiv.org/abs/1204.0785). The exact shapes and cloud placements are illustrative.

| Andromeda | NGC 253 |
| --- | --- |
| ![M31](galaxy-encounters/andromeda.png) | ![NGC 253](galaxy-encounters/spiral.png) |
| NGC 5128 | NGC 6822 |
| ![NGC 5128](galaxy-encounters/elliptical.png) | ![NGC 6822](galaxy-encounters/irregular.png) |

All four views are face-on at ten catalog scale lengths. The viewport, pixel ratio and exposure match. The production star and dust field lives in the catalog frame through the transition from a point to a quad and then a finite-thickness ray integral. The close view partitions a fraction of its local surface brightness into five sparse strata of luminous tracers. Each stratum jitters the samples in three dimensions. The ray footprint filters individual samples out before they alias, and a near-zero forward distance cannot put a star behind the eye on screen. This visual population shares its parent's absorption and stripping. It has no catalog, save or interactive identity beyond its deterministic galaxy, stratum and cell. Selectable `gx:*` systems, their local orbits, journal, travel and lifecycle remain with #46. This change adds no gravitational sources.

## Matched interaction sequence

The camera follows the pair midpoint at a constant 159 kpc with fixed world direction, field of view and exposure. The table gives the remaining fraction of the original disk light in the smooth model at the two retarded epochs. The displaced fraction goes into restricted orbits.

| Epoch since present | MW retained | M31 retained | View |
| --- | ---: | ---: | --- |
| +3.9 Gyr, approach | 99.6% | 98.2% | ![Approach](galaxy-encounters/before.png) |
| +4.046 Gyr, first passage | 95.1% | 79.1% | ![Bridge and compressed gas](galaxy-encounters/passage.png) |
| +4.2 Gyr, outbound | 75.8% | 53.1% | ![Tidal tails](galaxy-encounters/tails.png) |
| +7.2 Gyr, repeated passage | 40.2% | 27.7% | ![Capture](galaxy-encounters/capture.png) |
| +14 Gyr, mixed debris | 0% | 0% | ![Remnant](galaxy-encounters/remnant.png) |

These raw 768 × 512 Chromium/SwiftShader diagnostics use the production catalog rows, workers, volume and shaders, with only the named galaxies and their debris drawn. They predate the final RGBA8 fallback and the point-path handedness fix. These particular views use half-float targets and Local Group quads. The independent app and final-revision checks run separately in CI.

## Physical limits and light accounting

The original solver tracks 3,072 massless tracers per disk on fixed-step leapfrog orbits in two moving Hernquist potentials. An orbit displaced in radius or height transfers a monotonically increasing fraction of its light into the debris layer. The solver samples 341 epochs from +3.5 to +14 Gyr. It interpolates between keyframes and holds the last distribution past +14 Gyr. The trajectory, initial velocities and random stream are unchanged. Disk self-gravity, feedback on the prescribed centers and further evolution of the final debris snapshot remain outside this model.

The former renderer removed kernels wider than 24–48 pixels and cut off the entire layer beyond 30 Mpc even when the smooth component had already surrendered its light. The new renderer integrates each oriented Gaussian along the forward half-ray. Broad and fine kernels receive complementary weights, including inside the debris. Up to 5.5% of a resolved envelope moves to compact, co-moving tracer knots. At small angular size the renderer returns the redistributed light to the unresolved host, with a smooth transition as a 35 kpc feature spans 0.8 to 2.4 pixels. The MW envelope's halo share stays outside the disk transfer.

The retained external profile thickens and contracts as initially circular orbits are lost. This is an approximate heating response. Positions of displaced stars come from the restricted integration. M31's arms, dust and ring keep intrinsic coordinates and lose contrast with stripping. The MW volume keeps its own radial bins. Its minimal-quality fallback fades the plane guides and hands its light over to the distant model. Bulges and halo light remain after the disks are gone. At +14 Gyr the prescribed centers still have a small separation.

[Hubble collision observations](https://science.nasa.gov/missions/hubble/hubble-reveals-stellar-fireworks-accompanying-galaxy-collisions/) and [NASA's galaxy overview](https://imagine.gsfc.nasa.gov/science/objects/galaxies1.html) motivate separating collisionless stellar dynamics from gas-driven brightening. Each host deposits an illustrative gas fraction on initially thin orbits into its own 64³ grid with 4 kpc cells around the barycenter. Each particle samples the other grid using the same trilinear stencil. Overlap in three dimensions, the local gas fraction and a prescribed reservoir set the compression proxy. Young light responds on a 55 Myr timescale and the reservoir decays between +7 and +11 Gyr. This treatment has no hydrodynamic forces, gas mass transport relative to stellar orbits, stellar collisions, explosions or persistent births in the selectable-star registry. Only the MW–M31 pair has an encounter history. An apparent overlap between other catalog members cannot start a burst.

Young associations carry a separate bounded luminosity in addition to the evolving old population. Both the unresolved and resolved paths read the same quantized history. The checks compare the intrinsic allocation before smoothing, extinction, raster cutoffs, display stretch and exposure. Exact observed pixel-flux conservation is outside this approximation.

## Cost and verification

- No per-galaxy meshes or new per-galaxy textures. Fixed galaxy-local detail costs at most five stellar stratum evaluations per resolved pixel. Distant sources skip the ray model.
- The gas grids use 2 MiB of temporary worker memory. The persistent young-light history uses 2,095,104 bytes plus 2,728 bytes of totals. No pairwise star search runs on the rendering thread. The new per-frame tracer buffer uses 24 KiB.
- The linear tidal passes share one instanced geometry. At most three draws per resolution cover diffuse, compact and young light. Their combined half-float color targets use at most 1,048,576 + 4,096 pixels, about 8.03 MiB. The existing outer linear frame has a separate viewport-sized target. A device without renderable half floats uses scaled, dithered RGBA8 accumulation for tides. Saturation and quantization can reduce its dynamic range. Direct XR rendering retains a separate, less accurate display transform.
- The sampled desktop worker took 4.14 s under shared CPU load. Updating the tidal data took 4–24.5 ms in the five matched views. End-to-end readback of those isolated frames took 2.89–7.86 s in SwiftShader, and the closest combined view took 24.06 s. These include software rasterization and contention. They establish no device frame-rate target. Mobile viewport emulation and actual hardware profiling are distinct.
- Returning to the same M31 view and replaying the +7.2 Gyr capture produced byte-identical PNGs in that run. The prior direct fallback lost faint contributions to rounding, motivating the final RGBA8 accumulation test.

Run from the repository root with the locked dependencies and Chromium installed.

```sh
node scripts/smoke-galaxy-encounters.mjs
FULL=1 BASE_ROOT=/path/to/base node scripts/smoke-galaxy-encounters.mjs
node scripts/verify-galaxy-encounters.mjs
DEVICE=mobile node scripts/verify-galaxy-encounters.mjs
bun run smoke:merger-tides
bun run smoke:merger
```

The external galaxy QA workflow records per-view output, GPU readback timings, registration across representations, draw ownership, replay, missing-float simulation and the minimal cloud under `evidence/encounters/`. The independent CPU check optionally compares every original orbit, weight, smoothing and retention array against the base. The full-app merger smoke exercises the normal scheduler separately.
