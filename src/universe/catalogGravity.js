// Resolve the same physical stars regardless of camera, search promotions,
// ship shortlist or HYG load order. The external field sees each binary once
// at its barycentre. Sgr A* and compact-hole destinations have separate paths.
import { INITIAL_STAR_COUNT, LY_KM, STARS } from '../constants.js';
import { catalogMotionFor, catalogPositionAt } from './catalogMotion.js';
import { createStellarGravity } from './stellarGravity.js';
import { catalogBinary, binarySeparationAt } from './stellarBinary.js';

const builtIn = STARS.slice(0, INITIAL_STAR_COUNT);
const systems = builtIn.filter(s => !s.bh && !s.companion).map(primary => {
    const secondary = builtIn.find(s => s.companion === primary.name);
    const guide = catalogMotionFor(primary);
    if (secondary) catalogMotionFor(secondary); // Preserve both original catalog coordinates.
    const binary = secondary ? catalogBinary(primary, secondary) : null;
    return { primary, secondary, guide, binary, mu: primary.mu + (secondary?.mu || 0) };
});
const position = [0, 0, 0];
const offsets = new Float64Array(3 * systems.length);
const displacementsAt = createStellarGravity(systems.map(s => s.mu), (t, out) => {
    for (let i = 0; i < systems.length; i++) {
        catalogPositionAt(systems[i].guide, t, position);
        out[3 * i] = position[0]; out[3 * i + 1] = position[1]; out[3 * i + 2] = position[2];
    }
});
const separation = [0, 0, 0];
let lastTime = NaN, lastExact = NaN;

function publish(star, t, x, y, z) {
    star.x = x; star.y = y; star.z = z;
    star.dLy = Math.hypot(x, y, z) / LY_KM;
    star._posSimT = t;
    star.motionModel = 'epicycle-with-mutual-gravity';
}

export function publishCatalogGravity(t, exactT) {
    if (lastExact === exactT) return;
    if (lastTime !== t) displacementsAt(t, offsets);
    for (let i = 0; i < systems.length; i++) {
        const { primary, secondary, guide, binary } = systems[i];
        if (!binary && lastTime === t) continue;
        catalogPositionAt(guide, t, position);
        const x = position[0] + offsets[3 * i];
        const y = position[1] + offsets[3 * i + 1];
        const z = position[2] + offsets[3 * i + 2];
        if (!binary) {
            publish(primary, t, x, y, z);
            continue;
        }
        const d = binarySeparationAt(binary, exactT, separation), f = binary.fraction;
        publish(primary, t, x - f * d[0], y - f * d[1], z - f * d[2]);
        publish(secondary, t, x + (1 - f) * d[0], y + (1 - f) * d[1], z + (1 - f) * d[2]);
    }
    lastTime = t;
    lastExact = exactT;
}
