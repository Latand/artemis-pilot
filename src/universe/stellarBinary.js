// Resolved binary dynamics in world km. External forces act on the centre
// of mass. The internal two-body solution uses both masses and exact time,
// even inside a catalog bucket or after an arbitrary deep-time seek.
import { MU_S, R_SUN, SEC_YEAR } from '../constants.js';
import { PC_KM, galDeltaToWorldKmInto, raDecToWorldUnitInto } from './coords.js';

const TAU = 2 * Math.PI, DEG = Math.PI / 180;

// P (Julian years), eccentricity, inclination, node, argument of pericentre,
// seconds from the model epoch to pericentre. See docs/stellar-gravity.md.
// The 61 Cygni fit describes A relative to B, so reverse its relative vector.
const elements = {
    'ALPHA CEN A': [79.762, .51947, 79.243, 205.073, 231.519, (1955.564 - 2000) * SEC_YEAR],
    '61 CYGNI A': [707.1, .4424, 52.99, 355.73, 150.61 + 180, (2596496 - 2451545) * 86400],
};

export function catalogBinary(primary, secondary) {
    const [years, e, inclination, node, peri, periT] = elements[primary.name];
    const period = years * SEC_YEAR, mu = primary.mu + secondary.mu;
    const a = Math.cbrt(mu * (period / TAU) ** 2);
    const { raDeg: ra, decDeg: dec } = primary;
    const north = raDecToWorldUnitInto(ra, dec + 90, []);
    const east = raDecToWorldUnitInto(ra + 90, 0, []);
    const radial = raDecToWorldUnitInto(ra, dec, []);
    const i = inclination * DEG, n = node * DEG, w = peri * DEG;
    const u = [], v = [];
    for (let k = 0; k < 3; k++) {
        const p = Math.cos(n) * north[k] + Math.sin(n) * east[k];
        const q = Math.cos(i) * (Math.cos(n) * east[k] - Math.sin(n) * north[k]) + Math.sin(i) * radial[k];
        u[k] = a * (Math.cos(w) * p + Math.sin(w) * q);
        v[k] = a * Math.sqrt(1 - e * e) * (Math.cos(w) * q - Math.sin(w) * p);
    }
    return { period, e, periT, u, v, fraction: secondary.mu / mu };
}

// The generator supplies a random separation direction, but no velocity.
// Choose a perpendicular circular velocity. Recompute the period from the
// actual post-evolution masses and bounded axis, including non-overlap.
export function proceduralBinary(src) {
    const b = src.companion;
    const u = galDeltaToWorldKmInto(b.gx - src.gx, b.gy - src.gy, b.gz - src.gz, []);
    const r = Math.hypot(...u);
    const a = Math.max(b.separationPc * PC_KM, (Math.max(.02, src.R) + Math.max(.02, b.R)) * R_SUN);
    if (r > 0) for (let k = 0; k < 3; k++) u[k] *= a / r;
    else u[0] = a;
    const v = Math.abs(u[2]) < .9 * a ? [-u[1], u[0], 0] : [0, -u[2], u[1]];
    const scale = a / Math.hypot(...v);
    for (let k = 0; k < 3; k++) v[k] *= scale;
    const mass = src.mass + b.mass;
    return { period: TAU * Math.sqrt(a ** 3 / (MU_S * mass)), separationPc: a / PC_KM, e: 0, periT: 0,
        u, v, fraction: b.mass / mass, guide: [0, 0, 0], offset: [0, 0, 0], t: NaN };
}

export function binarySeparationAt({ period, e, periT, u, v }, t, out) {
    const m = TAU * ((t % period - periT) % period) / period;
    let E = m;
    if (e) for (let j = 0; j < 7; j++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    const c = Math.cos(E) - e, s = Math.sin(E);
    for (let k = 0; k < 3; k++) out[k] = c * u[k] + s * v[k];
    return out;
}
