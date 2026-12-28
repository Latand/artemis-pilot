// Collisionless orbits come from mergerTides. This small, separate model
// paints gas on those orbits. Only a shared 3-D gas density can light up
// young associations. It neither detects stellar impacts nor changes forces.
export const GAS = Object.freeze({
    cellKpc: 4, gridSide: 64, youngGyr: .055, maxExtraLight: 3,
    // A moderate overlap saturates the illustrative compression law.
    halfDensity: .00045, exhaustedGyr: 11, quenchGyr: 7,
});

function smooth(a, b, x) {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
}

// Cloud-in-cell assignment and interpolation share a stencil. Separate
// grids exclude self-pairs. Only the central 256 kpc cube around the
// barycentre models dense, compressible gas. CIC tapers at its boundary.
const SIDE = GAS.gridSide, CENTER = (SIDE - 1) / 2;
function gasGrid(grid, positions, i, mass) {
    const x = positions[i] / GAS.cellKpc + CENTER, y = positions[i + 1] / GAS.cellKpc + CENTER, z = positions[i + 2] / GAS.cellKpc + CENTER;
    const edge = Math.min(x, y, z, SIDE - 1 - x, SIDE - 1 - y, SIDE - 1 - z);
    if (edge <= 0) return 0;
    const taper = Math.min(1, edge);
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const key = ix + SIDE * (iy + SIDE * iz);
    let density = 0;
    for (let k = 0; k < 8; k++) {
        const w = (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy) * (k & 4 ? fz : 1 - fz);
        const cell = key + (k & 1) + (k & 2) * (SIDE / 2) + (k & 4) * (SIDE * SIDE / 4);
        if (mass > 0) grid[cell] += w * mass * taper;
        else density += w * grid[cell];
    }
    return density * taper;
}

// Run only at saved epochs, off the rendering thread. Each byte tags the
// same particle index throughout the integration and through every zoom.
export function createEncounterGas(nMW, nM31, times) {
    const n = nMW + nM31;
    const gridMW = new Float32Array(SIDE ** 3), gridM31 = new Float32Array(SIDE ** 3);
    const recent = new Float32Array(n);
    const young = new Uint8Array(n * times.length);
    const extraLight = new Float32Array(times.length * 2);
    function record(k, positions, gasFraction) {
        const t = times[k];
        // No compression before the first approach. Exhaustion is a
        // scenario parameter, not a hydrodynamic depletion calculation.
        const reservoir = 1 - smooth(GAS.quenchGyr, GAS.exhaustedGyr, t);
        const decay = k === 0 ? 0 : Math.exp((times[k - 1] - t) / GAS.youngGyr);
        if (reservoir > 0) {
            gridMW.fill(0);
            gridM31.fill(0);
            for (let p = 0; p < n; p++) {
                const mw = p < nMW;
                gasGrid(mw ? gridMW : gridM31, positions, 3 * p, gasFraction[p] / (mw ? nMW : nM31));
            }
        }
        let mwLight = 0, m31Light = 0;
        for (let p = 0; p < n; p++) {
            const mw = p < nMW;
            const other = reservoir > 0 ? gasGrid(mw ? gridM31 : gridMW, positions, 3 * p, 0) : 0;
            const compressed = gasFraction[p] * reservoir * other / (other + GAS.halfDensity);
            recent[p] = recent[p] * decay + compressed * (1 - decay);
            const b = Math.round(255 * recent[p]);
            young[k * n + p] = b;
            if (mw) mwLight += b;
            else m31Light += b;
        }
        // Integrate the same quantised light carried by the near kernels.
        extraLight[2 * k] = mwLight * GAS.maxExtraLight / (255 * nMW);
        extraLight[2 * k + 1] = m31Light * GAS.maxExtraLight / (255 * nM31);
    }
    return { young, extraLight, record };
}

// Point-sized pairs recover the redistributed luminosity in their own
// unresolved envelopes. A telephoto view can still resolve distant tails.
export function debrisDetail(distanceKpc, pxScale) {
    return smooth(.8, 2.4, 35 * pxScale / Math.max(distanceKpc, 1e-6));
}
