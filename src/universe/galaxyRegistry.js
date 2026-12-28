// Persistent galaxy coordinates. Physics and travel use coordinate time,
// while distant light is evaluated at emission by galaxyPopulationRender.
import { PC_KM, galToWorldKmFromInto } from './coords.js';
import { solarGalacticStateAt } from './solarOrbit.js';
import { andromedaOffsetMpc } from './localGroupOrbit.js';
import { andromedaDiskFrame, milkyWayDiskFrame } from './mergerTides.js';
import { cosmicTimeGyr, scaleFactorAt } from './cosmicExpansion.js';
import { galaxyReachMpc, nearbyCatalogRows } from './galaxyTravelIndex.js';

const MPC_KM = 1e6 * PC_KM;
export const GALAXIES = Object.freeze([
    Object.freeze({ id: 'mw', name: 'Milky Way', radiusPc: 20000, scalePc: 2600, heightPc: 300, frame: milkyWayDiskFrame() }),
    Object.freeze({ id: 'm31', name: 'Andromeda', radiusPc: 30000, scalePc: 5300, heightPc: 600, frame: andromedaDiskFrame() }),
]);

// Descriptors are lazy, bounded and independent of the GPU mesh lifetime.
// Only the catalog gid is persistent. Chunk/row slots may change on repacking.
let population = null, revision = 0, building = false;
const waiters = new Set();
const descriptors = new Map();
export function galaxyCatalogRevision() { return revision; }
export function beginGalaxyCatalog() {
    if (building) failGalaxyCatalog();
    building = true;
}
// Each caller owns its deadline. A slow build may still publish after a
// camera fell back, and the navigator can keep waiting for that same build.
export function galaxyCatalogReady(timeoutMs) {
    if (!building) return Promise.resolve(!!population);
    return new Promise(resolve => {
        const finish = ready => {
            clearTimeout(timer);
            waiters.delete(finish);
            resolve(ready);
        };
        const timer = timeoutMs === undefined ? undefined : setTimeout(finish, timeoutMs, false);
        waiters.add(finish);
    });
}
function settleCatalog(ready) {
    building = false;
    for (const finish of waiters) finish(ready);
}
export function failGalaxyCatalog() { settleCatalog(false); }
export function publishGalaxyCatalog(catalog, chunks, localGroup) {
    const lg = chunks.find(c => c.lg);
    const m31Gid = localGroup.m31 < 0 ? -1 : lg.gid[localGroup.m31];
    const named = [];
    for (let gid = 0; gid < catalog.count; gid++) if (catalog.name[gid] >= 0) named.push(gid);
    population = { catalog, chunks, lg, m31Gid, named,
        // Never read a renderer-mutated/emission-time offset for physics.
        base: localGroup.base, rides: localGroup.rides, m31Base: localGroup.m31Base };
    descriptors.clear();
    revision++;
    settleCatalog(true);
}

export function galaxyIdForRow(gid) {
    if (!population || !Number.isInteger(gid) || gid < 0 || gid >= population.catalog.count) return null;
    return gid === population.catalog.mwIndex ? 'mw' : gid === population.m31Gid ? 'm31' : 'g' + gid;
}
function diskFrame(shape, i) {
    const n = Array.from(shape.subarray(i, i + 3));
    const length = Math.hypot(...n);
    for (let j = 0; j < 3; j++) n[j] /= length;
    // Match the intrinsic disk basis in galaxyPopulationRender's shader,
    // including its reference-axis switch close to the pole.
    const e1 = Math.abs(n[2]) < .9 ? [-n[1], n[0], 0] : [n[2], 0, -n[0]];
    const norm = Math.hypot(...e1);
    for (let j = 0; j < 3; j++) e1[j] /= norm;
    const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    return { n, e1, e2 };
}
export function galaxyById(id) {
    if (id === 'mw') return GALAXIES[0];
    if (id === 'm31') return GALAXIES[1];
    if (!population || typeof id !== 'string' || !/^g[1-9]\d*$/.test(id)) return null;
    if (descriptors.has(id)) return descriptors.get(id);
    const gid = Number(id.slice(1));
    if (galaxyIdForRow(gid) !== id) return null;
    const { catalog, chunks } = population;
    const c = chunks[catalog.chunkId[gid]], i = catalog.rowId[gid] * 4;
    const scalePc = c.phot[i + 2] * 1000;
    const g = { id, gid, name: catalog.names[catalog.name[gid]] || 'Galaxy G' + gid,
        scalePc, radiusPc: scalePc * 6, heightPc: scalePc * c.shape[i + 3],
        frame: diskFrame(c.shape, i), type: catalog.T[gid], provenance: catalog.prov[gid] };
    descriptors.set(id, g);
    if (descriptors.size > 128) descriptors.delete(descriptors.keys().next().value);
    return g;
}

const searchKey = text => text.toUpperCase().replace(/[\s-]/g, '');
const aliases = { Andromeda: 'M31', Triangulum: 'M33', LMC: 'Large Magellanic Cloud', SMC: 'Small Magellanic Cloud' };
export function searchGalaxies(text, limit = 12) {
    const query = searchKey(text).replace(/^GALAX(?:Y|IES)$/, '');
    const direct = /^(?:GALAXY)?G(\d+)$/.exec(query);
    if (direct) {
        const g = galaxyById(galaxyIdForRow(Number(direct[1])));
        return g ? [g] : [];
    }
    const hits = [];
    const add = (id, name) => {
        const key = searchKey(name), alias = searchKey(aliases[name] || '');
        if (query && !key.includes(query) && !alias.includes(query)) return;
        if (!query && !aliases[name] && id !== 'mw') return;
        const score = key === query || alias === query ? 0 : key.startsWith(query) ? 1 : 2;
        hits.push({ id, score });
    };
    for (const g of GALAXIES) add(g.id, g.name);
    if (population) for (const gid of population.named) {
        const { catalog } = population;
        const id = galaxyIdForRow(gid);
        if (id !== 'mw' && id !== 'm31') add(id, catalog.names[catalog.name[gid]]);
    }
    return hits.sort((a, b) => a.score - b.score).slice(0, limit).map(hit => galaxyById(hit.id));
}

// A single immutable epoch for every observer. Cache only the current clock,
// never a camera-relative or retarded centre.
let epoch;
function frameAt(t) {
    if (epoch?.t === t) return epoch;
    const sun = solarGalacticStateAt(t);
    const a = scaleFactorAt(cosmicTimeGyr(t));
    epoch = { t, scale: Number.isFinite(a) ? a : 1e30, m31: andromedaOffsetMpc(t),
        gc: galToWorldKmFromInto(0, 0, 0, sun.x, sun.y, sun.z, [0, 0, 0]) };
    return epoch;
}
export function galaxyCenterKm(id, t, out = [0, 0, 0]) {
    const galaxy = galaxyById(id);
    if (!galaxy) return null;
    const { gc, m31, scale } = frameAt(t);
    if (id === 'mw' || id === 'm31') {
        for (let j = 0; j < 3; j++) out[j] = gc[j] + (id === 'mw' ? 0 : m31[j] * 1e6 * PC_KM);
    } else {
        const { catalog, chunks, base, rides, m31Base } = population;
        const gid = galaxy.gid, c = chunks[catalog.chunkId[gid]], k = catalog.rowId[gid];
        for (let j = 0; j < 3; j++) {
            const i = k * 3 + j;
            const d = c.lg ? base[i] + (rides[k] ? m31[j] - m31Base[j] : 0)
                : (c.center[j] + c.unit[i]) * scale + c.delta[i];
            out[j] = gc[j] + d * MPC_KM;
        }
    }
    return out;
}
export function galaxyLocalPc(id, world, t, out = [0, 0, 0]) {
    const g = galaxyById(id), c = galaxyCenterKm(id, t);
    if (!g || !c) return null;
    const d = world.map((v, i) => (v - c[i]) / PC_KM);
    for (const [i, axis] of [g.frame.e1, g.frame.e2, g.frame.n].entries()) out[i] = d.reduce((s, v, j) => s + v * axis[j], 0);
    return out;
}
export function galaxyWorldKm(id, localPc, t, out = [0, 0, 0]) {
    const g = galaxyById(id);
    if (!g || !galaxyCenterKm(id, t, out)) return null;
    for (let i = 0; i < 3; i++) out[i] += PC_KM * (g.frame.e1[i] * localPc[0] + g.frame.e2[i] * localPc[1] + g.frame.n[i] * localPc[2]);
    return out;
}
export function galaxyEntryPc(g) {
    return [g.id === 'mw' ? 0 : g.id === 'm31' ? 10000 : g.scalePc * 1.6, 0, 0];
}

// Resolve the closest overlapping disk in units of its scale length. The
// caller's sampling budget stays fixed even when two disks intersect.
export function galaxyAt(world, t, marginPc = 0, includeMilkyWay = true) {
    let best = null, score = Infinity;
    const consider = id => {
        const g = galaxyById(id), p = galaxyLocalPc(id, world, t);
        const r = Math.hypot(p[0], p[1]), z = Math.abs(p[2]);
        if (r > g.radiusPc + marginPc || z > 6 * g.heightPc + marginPc) return;
        const d = r / g.scalePc + z / g.heightPc;
        if (d < score) { best = g; score = d; }
    };
    if (includeMilkyWay) consider('mw');
    consider('m31');
    if (!population) return best;
    const { gc, m31, scale } = frameAt(t);
    const { catalog, chunks, lg, rides, base, m31Base } = population;
    const xyz = world.map((v, j) => (v - gc[j]) / MPC_KM);
    rows: for (let k = 0; k < lg.count; k++) {
        const gid = lg.gid[k];
        if (gid === catalog.mwIndex || gid === population.m31Gid) continue;
        const reach = galaxyReachMpc(lg.phot[k * 4 + 2]);
        for (let j = 0; j < 3; j++) {
            const p = base[k * 3 + j] + (rides[k] ? m31[j] - m31Base[j] : 0);
            if (Math.abs(xyz[j] - p) > reach) continue rows;
        }
        consider('g' + gid);
    }
    nearbyCatalogRows(chunks, xyz, scale, gid => consider('g' + gid));
    return best;
}
