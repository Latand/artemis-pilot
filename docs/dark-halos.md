# Dark matter in the Local Group

In **Explore → Gravity**, turn on **Dark matter map**. **View Local Group** frames the pair. Collapse Gravity for more sky. The legend stays visible while the map is enabled. On a phone the panel closes after framing the group. Reopen Gravity to scrub the comparison plots or turn off the map.

Teal marks modeled potential wells over the ordinary starlight. Brighter regions have a larger increase in potential depth along the line of sight. The curves in the inspector compare two mass assumptions at the same radius or epoch. Moving a slider leaves the clock, ship, camera and live orbit alone. **Shift+O** remains the saved switch for the Milky Way flight term and the estimated halo contributions to gravity flow. The map has its own session control and works with gravity flow hidden.

![Milky Way at left and Andromeda at right with the Gravity controls open](dark-halos/local-group.png)

[Compare both curves in the inspector](dark-halos/comparisons.png) · [View the encounter 3.25 Gyr into the scenario](dark-halos/approach.png)

## What the colors mean

[The Hubble and Chandra cluster study](https://science.nasa.gov/missions/hubble/hubble-and-chandra-discover-dark-matter-is-not-as-sticky-as-once-thought/) inferred dark matter from lensing and used X-rays to trace gas. Here each halo is an illustrative spherical [Navarro–Frenk–White profile](https://arxiv.org/abs/astro-ph/9611107). The map models the individual wells of four Local Group galaxies. It omits lens inversion, particle interactions, gas shocks, tidal stripping and halo deformation.

Let x = r / rₛ, c = 12 and f(x) = ln(1+x) − x/(1+x). Within the virial radius R = c rₛ, enclosed mass is M f(x)/f(c). The map uses the depth relative to the virial surface,

```
D(r) = G M / (rₛ f(c)) × [ln(1+x)/x − ln(1+c)/c].
```

The first quotient tends to one at the center. The display sets D to zero beyond R. Each camera ray samples the closest point on its forward half and subtracts D at the observer. This keeps the sky clear when looking away from the center inside a halo. The map divides this difference by the central Milky Way depth (about 117,134 km²/s²), then takes the square root for display. Contours trace 5%, 20% and 50% of this reference depth per halo. Colors add where wells overlap. The display has no mass or force contribution.

| Galaxy | Stars (M☉) | Mapped halo (M☉) | R (kpc) | Basis |
| --- | ---: | ---: | ---: | --- |
| Milky Way | 6.00 × 10¹⁰ | 1.00 × 10¹² | 211 | Existing flow stellar proxy and declared NFW mass |
| Andromeda (M31) | 1.22 × 10¹¹ | 1.38 × 10¹² | 235 | Declared 1.5 × 10¹² merger total minus stellar estimate |
| Triangulum (M33) | 5.66 × 10⁹ | 9.43 × 10¹⁰ | 96 | Assumed 10¹¹ total minus stellar estimate |
| Large Magellanic Cloud (LMC) | 2.97 × 10⁹ | 9.70 × 10¹⁰ | 97 | Assumed 10¹¹ total minus stellar estimate |

The last three rows use the [catalog photometry](data/galaxy-catalogs.md) already resolved by the galaxy population, including any band conversion. The flow estimate is M★/M☉ = 2 × 10^(−0.4 (Mᵥ − 4.83)). The residual also absorbs unmodeled gas. For these inferred profiles we scale R as M^(1/3) at fixed concentration and mean density. The two satellite totals use the approximate infall scale discussed by [Patel et al. (2018)](https://arxiv.org/abs/1807.05318), held fixed across epochs. Current satellite masses, truncation radii and concentrations are uncertain. Other catalog members retain their stellar estimates.

For this illustrative budget we treat the two primary masses as host-only and give the satellites separate entries. This is a modeling choice. Actual virial-mass estimates can include substructure. The four totals sum to 2.76 × 10¹² M☉ including the MW stellar component. The display never adds the separate 3.2 × 10¹² M☉ binding estimate to them.

## Force and time boundaries

- **Rotation** uses the [Eilers et al. circular-speed fit](https://arxiv.org/abs/1810.09466) between 5 and 25 kpc. It already includes gravity from dark matter. For the comparison, subtract G Mₕ(<r)/r from the squared fitted speed, then take the square root. At 25 kpc this gives 200.4 km/s with halos and 94.9 km/s without. This residual is model dependent. Star guiding orbits keep the fitted curve.
- **Separation** uses the same two-center orbit as the live [merger scenario](universe-continuity.md#milky-way---andromeda). The existing Hernquist spheres each contain the full mass, 1.3 × 10¹² and 1.5 × 10¹² M☉. They already account for the host halos. This MW mass is a separate calibration from the NFW map. The comparison runs a separate 10 Gyr table on demand with the stellar proxies above and zero halo drag. Both runs start at 785 kpc with velocities −110 and 30 km/s and use the same 21/22 kpc scale lengths, 3 kpc core taper and 2 Myr integration step. At 4 Gyr the separations are 40.2 and 340.7 kpc. These are contingent outcomes inspired by [van der Marel et al.](https://arxiv.org/abs/1205.6865). Only the original table supplies the merger clock, motion, tides and events. Satellites retain the app's prescribed positions.
- **Flight** continues to use the difference between two Milky Way halo accelerations. The bound-system gate suppresses it inside the disk. The 3.2 × 10¹² M☉ Local Group mass supplies the existing binding criterion beyond the MW virial radius. It contributes no extra force or map layer. The pending NFW physics review remains open.
- **Gravity flow and inspector** use one total in place of each named neighbor's stellar proxy when Shift+O is on. This substitution precedes spatial grouping. The coarsened wells use the existing softened estimates. The MW entry is skipped, since the flow supplies its own MW stars and halo and the MW inspector excludes self-attraction.
- **Rendering** looks up four catalog IDs once and reads the same camera-relative light-cone factor and live proper offsets as the sprites. M31 and M33 therefore move at the displayed emission epoch. The plots sample coordinate time. Travel, galaxy registration and their coordinate-time positions stay independent. The overlay fades in between 1.5 and 8 kpc of camera zoom and fades out between 20 and 4 pixels of apparent halo radius. It submits at most eight triangles in one far-tier draw with no per-frame catalog scan. The local MW volume can appear before the external catalog finishes loading.

## Local checks

The desktop captures above come from implementation commit `dc128aa`. Its first 18 browser checks passed through the group and 12 Mpc position checks and an exact rewind of the GPU attributes. Local resource contention interrupted the run while capturing the Milky Way close-up. The remaining desktop mode checks and a fresh touch run on that revision are outstanding.

The touch captures below come from the preceding working version on top of `33a6abc`. All 21 touch checks passed there. The later changes included releasing the previous camera anchor, using the registry for the group camera, improving explanatory text and adjusting the capture harness.

| Touch view with starlight | Map at the same epoch |
| --- | --- |
| ![Local Group starlight](dark-halos/mobile-starlight.png) | ![Four modeled potentials over the starlight](dark-halos/mobile-map.png) |

The table gives local sample timings in milliseconds under Chromium 160 SwiftShader. Each measurement used one map draw. CPU values are medians over batches of 100 updates. The draw times below are the middle two samples averaged over six warm draws of each kind, including the readback. The control rendered an empty scene into the same target. Shared host load varied.

| Run | Drawing buffer | CPU update | Isolated draw with map | Empty control |
| --- | ---: | ---: | ---: | ---: |
| Desktop, `dc128aa` | 600 × 410 | 0.004 | 4.6 | 1.3 |
| Earlier touch emulation | 215 × 466 | 0.008 | 3.65 | 0.75 |

## Reproduction

Run `node scripts/smoke-dark-halos.mjs` for the budgets, potential gradient, suppression, rotation and 1,001 forward/reverse orbit samples. Run `node scripts/verify-dark-halos.mjs` and `DEVICE=mobile node scripts/verify-dark-halos.mjs` for the app. Set `CHROMIUM_PATH` to use an installed Chromium. The script writes screenshots, position residuals, timing samples and checks under `evidence/dark-halos/`.

The browser test uses the production renderer and a serialized frame clock. It disables tier-1 streaming, the procedural resolved field, HYG, bloom and the river. The separate draw measurement reuses the real shader, geometry and drawing-buffer dimensions and includes a one-pixel readback. Chromium with SwiftShader and touch emulation measures software rendering. Physical phone frame pacing remains unverified.
