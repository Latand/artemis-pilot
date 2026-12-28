// On a sky click only, project the same packed rows and light-cone lookup
// that produced the last frame. A physical destination is resolved by gid
// after the hit, so an apparent position never becomes a persistent anchor.
import { cosmicTimeAtLnA } from '../universe/cosmicExpansion.js';
import { evolutionAt } from '../universe/galaxyEvolution.js';
import { galaxyIdForRow } from '../universe/galaxyRegistry.js';
import { relAberrateCos, relDopplerFactor } from './viewBrightness.js';

// Mirror the vertex shader's final surface-brightness gate, only for rows
// under the pointer. The point-source bound alone admits diffuse, invisible
// disks that can be closer to the click than a visible background object.
function projectedPeak(c, k, m, vx, vy, vz, distance, hPx, flux, shared) {
    const i = 4 * k, x = c.shape[i], y = c.shape[i + 1], z = c.shape[i + 2];
    const nx = m[0] * x + m[3] * y + m[6] * z;
    const ny = m[1] * x + m[4] * y + m[7] * z;
    const nz = m[2] * x + m[5] * y + m[8] * z;
    const ci = (nx * vx + ny * vy + nz * vz) / (Math.hypot(nx, ny, nz) * distance);
    let q0 = c.shape[i + 3], diskKeep = 1, radialScale = 1;
    if (c.t[k] >= 99) {
        // Same angular handover and heating as the encounter shader.
        const mw = c.t[k] < 199;
        const retained = (mw ? shared.uMwDiskKeep : shared.uM31DiskKeep).value;
        const gas = shared.uPairGas.value, detail = shared.uDebrisMix.value;
        diskKeep = 1 - (1 - retained) * detail + (mw ? gas.x : gas.y) * (1 - detail);
        q0 += (.72 - q0) * (1 - retained);
        radialScale += (Math.sqrt(Math.max(.2, retained)) - 1) * detail;
    }
    const bulge = c.phot[i + 3], spheroid = bulge >= .985;
    const q = Math.sqrt(ci * ci + q0 * q0 * Math.max(0, 1 - ci * ci));
    const a1 = hPx * (spheroid ? .7 : 1) * radialScale, a2 = hPx * (spheroid ? .1 : .12);
    const q2 = spheroid ? q : Math.max(q, .65);
    const w2 = spheroid ? .35 : bulge, w1 = (1 - w2) * diskKeep;
    const core = flux * (w1 + w2) / (2 * Math.PI * Math.max(a1 * a1 * q, .75 ** 2));
    const psf = .75 * Math.min(3.5, Math.max(1, core / 1.5) ** .2);
    return flux / (2 * Math.PI) * (
        w1 / (Math.hypot(a1, psf) * Math.hypot(a1 * q, psf)) +
        w2 / (Math.hypot(a2, psf) * Math.hypot(a2 * q2, psf))
    );
}

export function galaxyHit(chunks, shared, lc, chiMax, projection, x, y, width, height) {
    const m = shared.uWorldToView.value.elements, p = projection.elements;
    const beta = shared.uBeta.value, boost = shared.uBoostDirView.value;
    const a = shared.uAObs.value, px = shared.uPxScale.value;
    const gain = px * px * shared.uGainExposure.value / (4 * Math.PI * 1e12);
    const last = lc.length - 1, evo = {};
    let best = null, score = Infinity;
    for (const mesh of chunks) {
        if (!mesh.visible) continue;
        const c = mesh.userData.source, cam = mesh.material.uniforms.uCamRel.value;
        for (let k = 0; k < c.count; k++) {
            const i = k * 3, h = c.phot[k * 4 + 2] * .001;
            const rx = c.unit[i] - cam.x, ry = c.unit[i + 1] - cam.y, rz = c.unit[i + 2] - cam.z;
            const u = Math.min(last, Math.sqrt(rx * rx + ry * ry + rz * rz) * last / chiMax);
            const j = Math.floor(u), f = u - j;
            const dlnA = lc[j] * (1 - f) + lc[Math.min(last, j + 1)] * f;
            const ratio = Math.exp(dlnA), scale = a * ratio;
            const dx = rx * scale + c.delta[i], dy = ry * scale + c.delta[i + 1], dz = rz * scale + c.delta[i + 2];
            let vx = m[0] * dx + m[3] * dy + m[6] * dz;
            let vy = m[1] * dx + m[4] * dy + m[7] * dz;
            let vz = m[2] * dx + m[5] * dy + m[8] * dz;
            const d2 = dx * dx + dy * dy + dz * dz;
            let doppler = 1;
            if (beta > 0 && d2 > 0) {
                const d = Math.sqrt(d2), mu = (vx * boost.x + vy * boost.y + vz * boost.z) / d;
                const apparent = relAberrateCos(mu, beta);
                doppler = relDopplerFactor(mu, beta);
                const perp = Math.sqrt(Math.max(0, 1 - mu * mu));
                if (perp > 1e-6) {
                    const s = Math.sqrt(Math.max(0, 1 - apparent * apparent)) / perp;
                    const along = d * (apparent - s * mu);
                    vx = s * vx + along * boost.x;
                    vy = s * vy + along * boost.y;
                    vz = s * vz + along * boost.z;
                }
            }
            if (vz >= 0 || d2 < h * h) continue;
            const sx = (1 - p[8] - p[0] * vx / vz) * width / 2 - x;
            const sy = (1 + p[9] + p[5] * vy / vz) * height / 2 - y;
            if (Math.abs(sx) > 32 || Math.abs(sy) > 32) continue;
            const distance = Math.sqrt(d2), hPx = h * px / distance;
            const radius = Math.max(6, Math.min(32, 2.5 * hPx));
            const error = (sx * sx + sy * sy) / (radius * radius);
            if (error > 1 || error >= score) continue;
            const type = c.t[k], pair = type >= 99, mw = pair && type < 199;
            const keep = mw ? shared.uMwKeep.value : 1;
            if (keep <= .001) continue;
            const light = pair ? shared.uMwLum.value
                : evolutionAt(type, cosmicTimeAtLnA(shared.uLnAObs.value + dlnA), evo).L;
            if (light <= 1e-12) continue;
            const luminosity = 10 ** (-.4 * (c.phot[k * 4] - 4.83)) * light;
            const flux = gain * luminosity / d2 * (ratio * doppler) ** 4 * keep;
            if (projectedPeak(c, k, m, vx, vy, vz, distance, hPx, flux, shared) < shared.uCull.value) continue;
            best = c.gid[k]; score = error;
        }
    }
    return galaxyIdForRow(best);
}
