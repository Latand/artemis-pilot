// Galaxy/seed/birth-cell/index identities never depend on observer, zoom,
// time bucket or query order. Only the queried volume is materialized.
import { K, LY_KM, MU_S, R_SUN } from '../constants.js';
import { PC_KM } from './coords.js';
import { getSeed } from './galaxy.js';
import { hashInts, makeRNG, samplePoisson } from './prng.js';
import { sampleIMFMass, synthStar } from './stellar.js';
import { eraModulation } from './cosmicEra.js';
import { cosmicTimeGyr } from './cosmicExpansion.js';
import { evolutionAt, mergerLuminosity } from './galaxyEvolution.js';
import { galaxyAt, galaxyById, galaxyCatalogRevision, galaxyLocalPc, galaxyWorldKm, galaxyCenterKm } from './galaxyRegistry.js';
import { JOURNAL_LIMITS, journalRevision, journalStarIds, starResidualKm } from './universeJournal.js';
import { parseForeignStarId } from './foreignStarId.js';
export { isForeignStarId } from './foreignStarId.js';

export const FOREIGN_LIMITS = Object.freeze({ cellPc: 8, radiusPc: 12, cellsPerQuery: 125, starsPerCell: 80, starsPerQuery: 420, cachedCells: 256, cachedStars: 2048 });
const cells = new Map(), stars = new Map(), exceptions = new Map();
let exceptionRevision = -1;
const YEAR = 31557600, PERIOD = 250e6 * YEAR;
let lastSeed, lastCatalog;
function checkSeed() {
    const seed = getSeed();
    if (seed !== lastSeed || lastCatalog !== galaxyCatalogRevision()) {
        cells.clear(); stars.clear(); exceptions.clear();
        exceptionRevision = -1; lastSeed = seed; lastCatalog = galaxyCatalogRevision();
    }
    return seed;
}
function trim(cache, limit) { while (cache.size > limit) cache.delete(cache.keys().next().value); }
function rotation(p, t) {
    const a = (t % PERIOD) / PERIOD * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
}
function cellRecords(g, cx, cy, cz) {
    const seed = checkSeed(), key = g.id + ':' + [cx, cy, cz].join(',');
    if (cells.has(key)) { const cached = cells.get(key); cells.delete(key); cells.set(key, cached); return cached; }
    const size = FOREIGN_LIMITS.cellPc;
    const r = Math.hypot((cx + .5) * size, (cy + .5) * size), z = Math.abs((cz + .5) * size);
    // Preserve the original M31 stream, including its reference density.
    // Other disks use the catalog's scale length, thickness and orientation.
    const r0 = g.id === 'm31' ? 10000 : 1.6 * g.scalePc;
    const density = r < g.radiusPc ? .08 * Math.exp((r0 - r) / g.scalePc - z / Math.max(size / 2, g.heightPc)) : 0;
    const salt = g.id === 'm31' ? 0x4d3331 : hashInts(0x4758, g.gid);
    const rng = makeRNG(hashInts(seed, salt, cx, cy, cz));
    const count = Math.min(FOREIGN_LIMITS.starsPerCell, samplePoisson(rng, density * size ** 3));
    const rows = [];
    for (let i = 0; i < count; i++) {
        const local = [(cx + rng()) * size, (cy + rng()) * size, (cz + rng()) * size];
        // One IMF draw, one age and two synthesis draws. Preserve the exact
        // generator stream, deferring expensive stellar synthesis until the
        // row actually enters a ranked neighbourhood or a saved pin.
        const id = 'gx:' + g.id + ':' + seed + ':' + cx + ':' + cy + ':' + cz + ':' + i;
        rows.push({ id, local, galaxyId: g.id, draws: [rng(), rng(), rng(), rng()] });
    }
    cells.set(key, rows); trim(cells, FOREIGN_LIMITS.cachedCells); return rows;
}
function sourceFor(id) {
    const parsed = parseForeignStarId(id);
    if (!parsed || parsed.seed !== checkSeed()) return null;
    const g = galaxyById(parsed.galaxyId);
    if (!g) return null;
    return cellRecords(g, parsed.x, parsed.y, parsed.z).find(s => s.id === id) || null;
}

// Differentiate the prescribed host trajectory once per galaxy and epoch.
// The wide stencil avoids subtracting rounded sub-kilometre coordinates at
// hundreds of Mpc. Local rotation and edit velocities are analytic.
const epochs = new Map();
function galaxyEpoch(g, t) {
    const prev = epochs.get(g.id);
    if (prev?.t === t && prev.g === g) return prev;
    const dt = 100 * YEAR;
    const a = galaxyCenterKm(g.id, t - dt), b = galaxyCenterKm(g.id, t + dt);
    const velocity = b.map((v, i) => (v - a[i]) / (2 * dt));
    const evolution = evolutionAt(g.type ?? 4, cosmicTimeGyr(t));
    const light = g.id === 'm31' ? mergerLuminosity(eraModulation(t), evolution) : evolution.L;
    const epoch = { g, t, velocity, light };
    epochs.set(g.id, epoch);
    trim(epochs, 128);
    return epoch;
}
export function updateForeignStar(star, t) {
    if (!star?.galaxyLocalEpochPc || !Number.isFinite(t)) return star;
    if (star._foreignT === t && star._journalRevision === journalRevision()) return star;
    const g = galaxyById(star.galaxyId), { velocity, light } = galaxyEpoch(g, t);
    star.galaxyLight = light;
    star.lumSolar = star.referenceLumSolar * light;
    const local = rotation(star.galaxyLocalEpochPc, t), p = galaxyWorldKm(g.id, local, t);
    const dv = [0, 0, 0], delta = starResidualKm(star.id, t, [0, 0, 0], dv);
    star.x = p[0] + delta[0]; star.y = p[1] + delta[1]; star.z = p[2] + delta[2];
    const speed = Math.PI * 2 * PC_KM / PERIOD;
    for (let j = 0; j < 3; j++) {
        dv[j] += velocity[j] + speed * (g.frame.e2[j] * local[0] - g.frame.e1[j] * local[1]);
    }
    [star.vx, star.vy, star.vz] = dv;
    star.galaxyLocalPc = delta.some(Boolean) ? galaxyLocalPc(g.id, [star.x, star.y, star.z], t) : local;
    star.dLy = Math.hypot(star.x, star.y, star.z) / LY_KM;
    star._foreignT = t; star._posSimT = t; star._journalRevision = journalRevision();
    return star;
}
function materialize(id, t, record) {
    let star = stars.get(id);
    if (!star) {
        const source = record ?? sourceFor(id); if (!source) return null;
        let cursor = 0;
        const rng = () => source.draws[cursor++];
        const physical = source.physical ??= synthStar(rng, sampleIMFMass(rng), 1 + rng() * 9);
        if (!(physical.L > 0) || physical.kind === 'BH' || physical.kind === 'NS') return null;
        const radius = Math.max(.02, physical.R) * R_SUN;
        const prefix = source.galaxyId.toUpperCase();
        star = { id, name: prefix + '-' + id.split(':').slice(3).join('.'), galaxyId: source.galaxyId, galaxyLocalEpochPc: source.local,
            catalog: source.galaxyId === 'm31' ? 'procedural-andromeda' : 'procedural-galaxy', procedural: true, generatedSeed: getSeed(),
            mass: physical.mass, mu: MU_S * physical.mass, R: radius, radiusSolar: physical.R, referenceLumSolar: physical.L,
            tempK: physical.Teff, color: physical.color, cls: physical.cls, kind: physical.kind,
            flowC: .001 * Math.sqrt(2 * MU_S * physical.mass / 1000), flowSink: radius * K };
        stars.set(id, star); trim(stars, FOREIGN_LIMITS.cachedStars);
    }
    stars.delete(id); stars.set(id, star);
    return updateForeignStar(star, t);
}
export function foreignStarById(id, t = 0) {
    checkSeed();
    return materialize(id, t);
}
export function sampleForeignStars(world, t = 0, limit = FOREIGN_LIMITS.starsPerQuery) {
    checkSeed();
    // Edited stars can leave their original galaxy. Keep at most 64 records
    // outside the LRU, including on seeks, re-entry and checkpoint restore.
    if (exceptionRevision !== journalRevision()) {
        exceptions.clear();
        for (const id of journalStarIds()) { const star = foreignStarById(id, t); if (star) exceptions.set(id, star); }
        exceptionRevision = journalRevision();
    }
    const radius = FOREIGN_LIMITS.radiusPc, g = galaxyAt(world, t, radius, false);
    const ranked = [];
    for (const star of exceptions.values()) {
        updateForeignStar(star, t);
        const d2 = (star.x - world[0]) ** 2 + (star.y - world[1]) ** 2 + (star.z - world[2]) ** 2;
        if (d2 <= (radius * PC_KM) ** 2) ranked.push({ id: star.id, star, d2: d2 / (PC_KM * PC_KM) });
    }
    if (g) {
        const birth = rotation(galaxyLocalPc(g.id, world, t), -t);
        const size = FOREIGN_LIMITS.cellPc, c = birth.map(v => Math.floor(v / size));
        for (let x = c[0] - 2; x <= c[0] + 2; x++) for (let y = c[1] - 2; y <= c[1] + 2; y++) for (let z = c[2] - 2; z <= c[2] + 2; z++) {
            // Reject whole birth cells before synthesizing their stars.
            const dx = Math.max(0, Math.abs((x + .5) * size - birth[0]) - size / 2);
            const dy = Math.max(0, Math.abs((y + .5) * size - birth[1]) - size / 2);
            const dz = Math.max(0, Math.abs((z + .5) * size - birth[2]) - size / 2);
            if (dx * dx + dy * dy + dz * dz > radius * radius) continue;
            for (const source of cellRecords(g, x, y, z)) {
                const p = source.local;
                const d2 = (p[0] - birth[0]) ** 2 + (p[1] - birth[1]) ** 2 + (p[2] - birth[2]) ** 2;
                if (d2 <= radius * radius && !exceptions.has(source.id)) ranked.push({ id: source.id, source, d2 });
            }
        }
    }
    ranked.sort((a, b) => a.d2 - b.d2 || a.id.localeCompare(b.id));
    const rows = [], cap = Math.min(limit, FOREIGN_LIMITS.starsPerQuery);
    for (const row of ranked) {
        if (rows.length >= cap) break;
        const star = row.star ?? materialize(row.id, t, row.source);
        if (star) rows.push(star);
    }
    return rows;
}
export function foreignProviderStats() { return { cells: cells.size, stars: stars.size, editedStars: exceptions.size, editedStarLimit: JOURNAL_LIMITS.stars, ...FOREIGN_LIMITS }; }
