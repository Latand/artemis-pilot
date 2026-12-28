// Weak encounters among a fixed cohort moving in a smooth galactic field.
// Integrate the *departure* from each guide orbit, in km and km/s. Every
// force uses the displaced positions. Observer selection, LOD and frame dt
// must never participate in this calculation.
import { PC_KM, SEC_YEAR } from '../constants.js';
import { GALACTIC_ORBIT_PERIOD_S } from './solarOrbit.js';

// Approximate local tidal response to a kick with the solar-circle radial
// epicycle frequency in all three axes. An analytic drift remains bounded
// even when a seek spans many Galactic rotations.
const FREQUENCY = Math.SQRT2 * 2 * Math.PI / GALACTIC_ORBIT_PERIOD_S;
const MAX_STEPS = 384;
const stepSize = t => 128 * SEC_YEAR + Math.abs(t) / 16;

// Each softened Newtonian pair is evaluated once, with opposite impulses.
// The softening length covers a typical 50 km/s crossing of the local time
// step. This deliberately hands unresolved encounters to the smooth field.
function accelerate(mu, p, step) {
    const a = new Float64Array(p.length);
    const eps2 = Math.max(.01 * PC_KM, 50 * step) ** 2;
    for (let i = 0; i < mu.length; i++) {
        const u = 3 * i;
        for (let j = 0; j < i; j++) {
            const v = 3 * j;
            const x = p[v] - p[u], y = p[v + 1] - p[u + 1], z = p[v + 2] - p[u + 2];
            const r2 = x * x + y * y + z * z + eps2;
            const inv = 1 / (r2 * Math.sqrt(r2));
            const fi = mu[j] * inv, fj = mu[i] * inv;
            a[u] += x * fi; a[u + 1] += y * fi; a[u + 2] += z * fi;
            a[v] -= x * fj; a[v + 1] -= y * fj; a[v + 2] -= z * fj;
        }
    }
    return a;
}

function drift(node, dt, dx, dv, coast = false) {
    const c = Math.cos(FREQUENCY * dt), s = Math.sin(FREQUENCY * dt);
    for (let k = 0; k < dx.length; k++) {
        const v = node.dv[k] + (coast ? 0 : .5 * dt * node.a[k]);
        dx[k] = c * node.dx[k] + s / FREQUENCY * v;
        if (dv) dv[k] = c * v - s * FREQUENCY * node.dx[k];
    }
}

// KDK checkpoints on a signed geometric time grid. Only canonical whole
// steps enter the cache. A partial drift to the display time is read-only,
// so cold seeks, incremental playback, revisits and rewind agree exactly.
export function createStellarGravity(mu, guidePositionsAt) {
    const positions = new Float64Array(mu.length * 3);
    const zero = new Float64Array(positions.length);
    function nodeAt(t, dx, dv) {
        guidePositionsAt(t, positions);
        for (let i = 0; i < positions.length; i++) positions[i] += dx[i];
        return { t, dx, dv, a: accelerate(mu, positions, stepSize(t)) };
    }
    const initial = nodeAt(0, zero, zero);
    const past = [initial], future = [initial];
    return function displacementsAt(t, out = new Float64Array(positions.length)) {
        const nodes = t < 0 ? past : future;
        const dir = t < 0 ? -1 : 1;
        let node = nodes.at(-1);
        while (nodes.length <= MAX_STEPS && Math.abs(t) >= Math.abs(node.t) + stepSize(node.t)) {
            const h = dir * stepSize(node.t);
            const dx = new Float64Array(positions.length), dv = new Float64Array(positions.length);
            drift(node, h, dx, dv);
            node = nodeAt(node.t + h, dx, dv);
            for (let k = 0; k < dv.length; k++) dv[k] += .5 * h * node.a[k];
            nodes.push(node);
        }
        let lo = 0, hi = nodes.length;
        while (lo + 1 < hi) {
            const mid = (lo + hi) >> 1;
            if (Math.abs(nodes[mid].t) <= Math.abs(t)) lo = mid;
            else hi = mid;
        }
        node = nodes[lo];
        drift(node, t - node.t, out, null, lo === MAX_STEPS);
        return out;
    };
}
