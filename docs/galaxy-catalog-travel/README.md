# Travel across the galaxy catalog

In **Explore**, open **Find a world**. Try **M33** for Triangulum, **LMC**, **NGC 253**, or **G170000** for a galaxy in the statistical population. You can also click the bright core of a visible galaxy at wide scales. **Stop approach**, wheel zoom and free movement interrupt the flight. The camera stays independent of ship position and simulation time.

Click a local star or choose a system under **Near the camera**. **Next planet**, **Next moon** and **Host star** retain the same system. **Change host motion** adds a 10 km/s impulse along the galaxy axis to the selected modeled host. Its planets follow their host. Advance time to see the displacement. Reversing past the edit removes its contribution and advancing again replays it. **Undo last impulse** removes only that host's latest edit. K saves and L loads the world, including the journal.

| Triangulum in intergalactic space | Selected Triangulum host and its recorded impulse |
| --- | --- |
| ![Triangulum on a dark intergalactic sky](triangulum-transit.png) | ![Resolved host and motion controls](triangulum-impulse.png) |
| Distant generated galaxy G170000 | A planet inside G170000 |
| ![Inclined galaxy disk during approach](g170000-disk.png) | ![Blue gas giant around a local star](g170000-planet.png) |

## Data flow

- The population worker publishes a lookup from original catalog gid to packed row and bounds for 64-row Morton runs. The index adds 1,168,400 bytes for 239,684 galaxies including the Milky Way. No per-galaxy stellar populations are allocated at startup.
- `galaxyRegistry.js` resolves `galaxyById("g" + gid)` and `galaxyCenterKm(id, t)` in world coordinates. The aliases `mw` and `m31` preserve old identities. Bound offsets stay proper, unit centres follow the scale factor, and M31 satellites use the same membership and trajectory as the renderer. The disk basis comes from the rendered normal. The original M31 fixture keeps its existing frame, density, seed and approach point.
- A sky click projects the last frame's visible packed chunks, including the light-cone table and updated Local Group offsets. Once picked, travel tracks the catalog identity at coordinate time. The display retains the distant emission-time convention and the near physical convention. Bounded travel caps the exposure immediately on leaving overview mode.
- `sampleForeignStars(world, t)` serves both the ship and the camera. A permanent star ID looks like `gx:g61:2654435769:461:0:-1:12`. The seed and birth cell determine the draw sequence. Generation defers stellar synthesis until a source ranks within the query budget. The camera point layer yields ownership to the active layer when the same ID is promoted.
- The population light factor follows `galaxyEvolution.js` at the shared clock. Andromeda uses the same young and old light weights as the merger pair. Star points, photospheres and host illumination read the current factor. The system generator reads the epoch luminosity to preserve planets and surface seeds across seeks and cache eviction.
- Catalog publication and journal revision invalidate camera and physical discovery independently of clock advancement. Quicksave v11 and journal v1 retain their existing formats. Loading waits for required catalog data before changing the world. Unavailable catalog rows leave the current session intact. The 4,096-event, 64-host journal also preserves edited stars displaced outside their original disk.

## Model limits

The 250 Myr rotation and the velocity residuals are prescribed. The local disk is a bounded procedural sample with a statistical population brightness correction. It does not integrate individual stellar lifetimes, redistribute all stars through a merger, or solve mutual gravity. The ship uses the existing bounded gravity subset. During overlaps, one external disk supplies the ordinary neighborhood, chosen by normalized radial and vertical distance. Edited exceptions stay independently discoverable. The diffuse envelope and the local sample do not provide an exact luminosity partition.

## Verification

`bun run smoke:galaxy-travel` checks the legacy M31 route plus the full worker transfer and all catalog identities, samples all five external provenance classes, and exercises signed epochs, stable systems, gravity membership, ejection, undo, replay and cache eviction.

Run `node scripts/verify-galaxy-travel.mjs evidence/triangulum --catalog` for the real-control route. Use `--distant` for G170000 or `--mobile` for mobile emulation. The default remains the Andromeda route. Set `TRAVEL_NATIVE_GL=1` to request native ANGLE OpenGL and inspect the recorded renderer string to confirm the backend.

The development captures above used 1100 × 760 Chromium on an RTX 3060, controlled 30 Hz frame delivery and a framebuffer readback per frame. AT-HYG tiles, bloom and river were disabled. Both desktop routes retained the selected host, planet and journal across return, quickload and page reload. The mobile run reached the planet and free movement before a local resource stop. Desktop captures preceded the final UI and load-preflight cleanup and the longer return assertion.

| Route | Measured frames after the first five | Median completion | p95 completion | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Triangulum | 491 | 24.8 ms | 66.8 ms | 914.0 ms |
| G170000 | 535 | 22.7 ms | 51.6 ms | 642.8 ms |

The 50 ms transition target was missed. These measurements include cold page reload and concurrent machine load. They do not certify sustained real-time performance or physical phone performance.
