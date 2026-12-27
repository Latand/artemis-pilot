// On a sky click only, project the same packed rows and light-cone lookup
// that produced the last frame. A physical destination is resolved by gid
// after the hit, so an apparent position never becomes a persistent anchor.
import { cosmicTimeAtLnA } from '../universe/cosmicExpansion.js';
import { evolutionAt } from '../universe/galaxyEvolution.js';
import { galaxyIdForRow } from '../universe/galaxyRegistry.js';
import { relAberrateCos, relDopplerFactor } from './viewBrightness.js';

export function galaxyHit(chunks, shared, lc, chiMax, projection, x, y, width, height) {
    const m = shared.uWorldToView.value.elements, p = projection.elements;
    const beta = shared.uBeta.value, boost = shared.uBoostDirView.value;
    const a = shared.uAObs.value, px = shared.uPxScale.value;
    const gain = px * px * shared.uGainExposure.value / (4 * Math.PI * 1e12 * 3.5343);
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
            const radius = Math.max(6, Math.min(32, 2.5 * h * px / Math.sqrt(d2)));
            const error = (sx * sx + sy * sy) / (radius * radius);
            if (error > 1 || error >= score) continue;
            const type = c.t[k];
            let light;
            if (type >= 99) {
                // Match the merger shader. Resolved debris has already left
                // the smooth disk. Unresolved young stars brighten it again.
                const mw = type < 199;
                const keep = mw ? shared.uMwKeep.value : 1;
                if (keep <= .001) continue;
                const retained = (mw ? shared.uMwDiskKeep : shared.uM31DiskKeep).value;
                const gas = shared.uPairGas.value;
                const mix = shared.uDebrisMix.value;
                const disk = 1 - (1 - retained) * mix + (mw ? gas.x : gas.y) * (1 - mix);
                const bulge = c.phot[k * 4 + 3];
                light = shared.uMwLum.value * keep * (bulge + (1 - bulge) * disk);
            } else {
                light = evolutionAt(type, cosmicTimeAtLnA(shared.uLnAObs.value + dlnA), evo).L;
            }
            if (light <= 1e-12) continue;
            const luminosity = 10 ** (-.4 * (c.phot[k * 4] - 4.83)) * light;
            const peak = gain * luminosity / d2 * (ratio * doppler) ** 4;
            if (peak < shared.uCull.value) continue;
            best = c.gid[k]; score = error;
        }
    }
    return galaxyIdForRow(best);
}
