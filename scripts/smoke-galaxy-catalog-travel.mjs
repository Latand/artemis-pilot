// Exercise the production worker, including the transfer to the main thread.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { handleBuild } from '../src/workers/galaxyPopulationWorker.js';
import { galaxyHit } from '../src/render/galaxyPicking.js';
import { PC_KM } from '../src/universe/coords.js';
import { cosmicTimeGyr, scaleFactorAt, GYR_S } from '../src/universe/cosmicExpansion.js';
import { evolutionAt, evolutionTable, mergerLuminosity } from '../src/universe/galaxyEvolution.js';
import { eraModulation } from '../src/universe/cosmicEra.js';
import * as R from '../src/universe/galaxyRegistry.js';
import * as F from '../src/universe/foreignStars.js';
import * as J from '../src/universe/universeJournal.js';
import { getSeed, setSeed } from '../src/universe/galaxy.js';

globalThis.window = {};
const A = await import('../src/universe/activeStars.js');
const P = await import('../src/universe/planetarySystem.js');
const E = await import('../src/universe/exploredSystem.js');
const S = await import('../src/universe/galaxySnapshot.js');
const { syncGalacticFrame } = await import('../src/universe/galacticClock.js');
const { G } = await import('../src/state.js');
const close = (x, y, eps) => assert(Math.abs(x - y) <= eps, x + ' vs ' + y);
const xyz = s => [s.x, s.y, s.z];
const velocity = s => [s.vx, s.vy, s.vz];
const names = g => g.map(r => r.name);
const point = (g, t) => R.galaxyWorldKm(g.id, R.galaxyEntryPc(g), t);
const before = JSON.stringify(G);
const snapshot = { focus: 'galaxy:g61' };

assert.equal(await S.resolveCatalogGalaxies(snapshot), false);
assert.equal(await S.resolveCatalogGalaxies({ focus: 'galaxy:m31' }), true);
R.beginGalaxyCatalog();
const failed = S.resolveCatalogGalaxies(snapshot);
R.failGalaxyCatalog();
assert.equal(await failed, false, 'Worker failure releases preflight');
R.beginGalaxyCatalog();
const waiting = R.galaxyCatalogReady();
assert.equal(await S.resolveCatalogGalaxies(snapshot, 1), false, 'A stalled worker cannot block camera restoration');
assert.equal(await S.resolveCatalogGalaxies({ focus: 'earth' }), true, 'A local save does not need the worker');
const result = await handleBuild({}, async path => new Response(await readFile(new URL('../public' + path, import.meta.url))));
const { catalog, chunks } = structuredClone(result, { transfer: result.transfer });
const lg = chunks[0], base = lg.delta.slice();
const m31 = lg.gid.findIndex(id => catalog.names[catalog.name[id]] === 'Andromeda');
const m31Base = Array.from(base.subarray(3 * m31, 3 * m31 + 3));
const rides = lg.gid.map((_, k) => Number(Math.hypot(...m31Base.map((v, j) => v - base[3 * k + j])) < .3));
R.publishGalaxyCatalog(catalog, chunks, { base, rides, m31, m31Base });
assert.equal(await waiting, true, 'The same worker can publish after another caller timed out');
assert.equal(await S.resolveCatalogGalaxies(snapshot), true, 'A later load can use the late catalog');
assert.equal(await S.resolveCatalogGalaxies({ focus: 'galaxy:g99999999' }), false);
assert.equal(R.galaxyById('g' + lg.gid[m31]), null, 'M31 has exactly one identity');
assert.equal(R.galaxyById('g0'), null, 'MW has exactly one identity');
assert.equal(R.galaxyIdForRow(lg.gid[m31]), 'm31');
assert.equal(R.galaxyIdForRow(catalog.mwIndex), 'mw');
// Two face-on disks at one Mpc. Both have point-source peak 1, but the
// three-pixel disk spreads its light below the shader's .5 cutoff.
{
    const row = { count: 2, gid: [lg.gid[m31], catalog.mwIndex], t: [204,104],
        phot: [4.83,0,3,.1, 4.83,0,.01,.25], shape: [0,0,1,.1, 0,0,1,.1],
        unit: [0,0,0, 0,0,0], delta: [0,0,-1, .002,0,-1] };
    const mesh = { visible: true, userData: { source: row },
        material: { uniforms: { uCamRel: { value: { x: 0, y: 0, z: 0 } } } } };
    const shared = { uWorldToView: { value: { elements: [1,0,0, 0,1,0, 0,0,1] } },
        uBeta: { value: 0 }, uBoostDirView: { value: null }, uAObs: { value: 1 },
        uPxScale: { value: 1000 }, uGainExposure: { value: 4 * Math.PI * 1e6 * 3.5343 },
        uMwLum: { value: 1 }, uMwKeep: { value: 1 }, uMwDiskKeep: { value: 1 },
        uDebrisMix: { value: 1 }, uPairGas: { value: { x: 0, y: 0 } },
        uM31DiskKeep: { value: 1 }, uCull: { value: .5 } };
    const pick = () => galaxyHit([mesh], shared, [0,0], 1, { elements: [1,0,0,0,0,1,0,0,0,0] }, 500,500,1000,1000);
    assert.equal(pick(), 'mw', 'The culled disk cannot steal a click from the visible neighbor');
    shared.uMwKeep.value = 0;
    assert.equal(pick(), null, 'Neither disk is visible');
    row.phot[2] = .01;
    assert.equal(pick(), 'm31', 'The brighter compact disk is selectable');
    shared.uM31DiskKeep.value = .05;
    assert.equal(pick(), null, 'Resolved debris must not leave a bright selectable disk');
    shared.uDebrisMix.value = 0;
    shared.uCull.value = 1.2;
    assert.equal(pick(), null);
    shared.uPairGas.value.y = 1;
    assert.equal(pick(), 'm31', 'Unresolved young light contributes to selection');
}
assert.deepEqual(names(R.searchGalaxies('M33')), ['Triangulum']);
assert.deepEqual(names(R.searchGalaxies('large magellanic')), ['LMC']);
assert.equal(R.searchGalaxies('NGC253')[0].name, 'NGC 253');
assert.equal(R.searchGalaxies('G170000')[0].gid, 170000);
assert.equal(R.searchGalaxies('G99999999').length, 0);

let indexBytes = catalog.chunkId.byteLength + catalog.rowId.byteLength;
for (const c of chunks) indexBytes += c.travelBounds?.byteLength || 0;
assert(indexBytes < 6 * catalog.count);
for (let i = 0; i < catalog.count; i++) {
    const c = chunks[catalog.chunkId[i]], k = catalog.rowId[i];
    assert.equal(c.gid[k], i);
    assert.equal(R.galaxyById(R.galaxyIdForRow(i))?.id, R.galaxyIdForRow(i));
}
const m33 = R.galaxyById('g61');
const old = R.galaxyCenterKm(m33.id, 0);
lg.delta.fill(0); // Emission-time GPU writes must never affect the physical frame.
assert.deepEqual(R.galaxyCenterKm(m33.id, 0), old);
for (const t of [0, GYR_S * 4, -GYR_S, 0]) {
    const a = R.galaxyCenterKm(m33.id, t), b = R.galaxyCenterKm('m31', t);
    a.forEach((value, j) => close((value - b[j]) / PC_KM, (old[j] - R.galaxyCenterKm('m31', 0)[j]) / PC_KM, 1e-7));
    const g = R.galaxyById('g213'), c = chunks[catalog.chunkId[g.gid]], k = catalog.rowId[g.gid];
    const gc = R.galaxyCenterKm('mw', t), scale = scaleFactorAt(cosmicTimeGyr(t));
    R.galaxyCenterKm(g.id, t).forEach((v, j) => close((v - gc[j]) / PC_KM / 1e6,
        scale * (c.center[j] + c.unit[3 * k + j]) + c.delta[3 * k + j], 1e-12));
}

// makeShared() constructs this same table before the population worker
// publishes. Record its one-time cost separately from travel discovery.
const setup = performance.now();
evolutionTable();
const evolutionSetupMs = performance.now() - setup;
const times = [], visited = new Set();
for (const gid of [61, 1, 10, 11, 213, 1150, 20000, catalog.prov.indexOf(3), catalog.prov.indexOf(4), 170000, catalog.count - 1]) {
    const g = R.galaxyById(R.galaxyIdForRow(gid));
    visited.add(g.provenance);
    for (const t of [0, -1e13, 1e15, 0]) {
        const p = point(g, t);
        assert.equal(R.galaxyAt(p, t)?.id, g.id);
        R.galaxyLocalPc(g.id, p, t).forEach((v, j) => close(v, R.galaxyEntryPc(g)[j], 1e-6));
        const start = performance.now(), rows = F.sampleForeignStars(p, t);
        times.push(performance.now() - start);
        assert(rows.length > 0 && rows.length <= F.FOREIGN_LIMITS.starsPerQuery, g.name);
        assert(rows.every(s => s.galaxyId === g.id && s._foreignT === t));
        assert.equal(new Set(rows.map(s => s.id)).size, rows.length);
    }
}
assert.deepEqual([...visited].sort(), [1, 2, 3, 4, 5]);
assert.equal(F.sampleForeignStars(old.map(x => x * .5), 0).length, 0, 'No fictitious intergalactic stars');
const home = point(m33, 0);
// Same-time edits must invalidate both the fast path and the broad physics
// cache. The unpinned source exits and re-enters without changing the view.
A.refreshActiveStars(...home, 'free', 0);
const neighbor = A.GRAVITY_STARS.find(s => s.galaxyId === m33.id);
assert(neighbor);
J.recordStarImpulse(neighbor.id, -GYR_S, [30, 0, 0]);
A.refreshActiveStars(...home, 'free', 0);
assert(!A.ACTIVE_STARS.some(s => s.id === neighbor.id));
assert(!A.GRAVITY_STARS.some(s => s.id === neighbor.id));
assert(J.undoStarImpulse(neighbor.id));
A.refreshActiveStars(...home, 'free', 0);
assert(A.GRAVITY_STARS.some(s => s.id === neighbor.id));
const star = F.sampleForeignStars(home, 0).find(s => P.generateSystem(s).planets.length);
const id = star.id, initial = xyz(star), initialV = velocity(star), focus = A.proceduralFocusValue(star);
const system = E.getExploredSystem(focus), params = JSON.stringify(system.planets);
const child = P.planetFocusValue(0, system);
for (const t of [20 * GYR_S, 200 * GYR_S, -GYR_S, 0]) {
    const s = F.foreignStarById(id, t);
    close(s.lumSolar, s.referenceLumSolar * evolutionAt(m33.type, cosmicTimeGyr(t)).L, 1e-12);
    assert.equal(JSON.stringify(P.generateSystem(s).planets), params, 'First visit at another epoch must preserve planet architecture');
    const legacy = F.foreignStarById('gx:m31:2654435769:1249:0:-1:28', t);
    close(legacy.galaxyLight, mergerLuminosity(eraModulation(t), evolutionAt(4, cosmicTimeGyr(t))), 1e-12);
}
assert.deepEqual(S.requiredCatalogGalaxies({ focus: child }), [m33.id]);
assert.deepEqual(S.requiredCatalogGalaxies({ procStars: [id] }), [m33.id]);
A.refreshActiveStars(...home, focus, 0);
assert.equal(A.GRAVITY_STARS.filter(s => s.id === id).length, 1);
const dv = m33.frame.n.map(v => 100);
J.recordStarImpulse(id, 0, dv);
syncGalacticFrame(0);
assert.deepEqual(xyz(star), initial);
velocity(star).forEach((v, i) => close(v, initialV[i] + dv[i], 1e-7));
const saved = JSON.parse(JSON.stringify(J.serializeUniverseJournal()));
assert.deepEqual(S.requiredCatalogGalaxies({ universeJournal: saved }), [m33.id]);
assert(J.undoStarImpulse(id));
assert(!J.undoStarImpulse(id));
syncGalacticFrame(0);
assert.deepEqual(velocity(star), initialV);
assert(J.restoreUniverseJournal(saved));
const epoch = 1e15;
syncGalacticFrame(epoch);
const ejected = xyz(star);
assert(F.sampleForeignStars(ejected, epoch).some(s => s.id === id));
A.refreshActiveStars(...ejected, 'free', epoch);
assert(A.GRAVITY_STARS.some(s => s.id === id));
for (const t of [-1e13, epoch, 0]) {
    syncGalacticFrame(t);
    assert.equal(JSON.stringify(E.getExploredSystem(child, null, t).planets), params);
    assert.equal(A.activeStarForFocus(focus)._foreignT, t);
    if (t === 0) assert.deepEqual(xyz(star), initial);
    if (t === epoch) assert.deepEqual(xyz(star), ejected);
}

// The edited exception, selected host and normal CPU caches have separate
// lifetimes. Flush the latter without changing the universe clock or seed.
for (let i = 0; i < 20; i++) {
    const g = R.galaxyById('g' + (5000 + i));
    F.sampleForeignStars(point(g, 0), 0);
}
const stats = F.foreignProviderStats();
assert(stats.cells <= stats.cachedCells && stats.stars <= stats.cachedStars);
assert.deepEqual(xyz(F.foreignStarById(id, epoch)), ejected);
assert.equal(JSON.stringify(P.generateSystem(F.foreignStarById(id)).planets), params);
assert.equal(F.foreignStarById(id.replace('g61', 'g99999999')), null);
const seed = getSeed();
setSeed(seed + 1);
assert.equal(F.foreignStarById(id), null);
setSeed(seed);
assert.deepEqual(xyz(F.foreignStarById(id, 0)), initial);
assert.equal(JSON.stringify(G), before);
const benchmark = (p, n) => {
    const ms = [];
    for (let i = 0; i < n; i++) {
        const start = performance.now();
        F.sampleForeignStars(p, i);
        ms.push(performance.now() - start);
    }
    return metrics(ms);
};
function metrics(ms) {
    ms.sort((a, b) => a - b);
    return { queries: ms.length, medianMs: ms[Math.floor(ms.length / 2)], p95Ms: ms[Math.ceil(.95 * ms.length) - 1], maxMs: ms.at(-1) };
}
console.log(JSON.stringify({ pass: true, galaxies: catalog.count, indexBytes, evolutionSetupMs, editedStar: id, provenance: [...visited],
    discovery: metrics(times), empty: benchmark([0, 0, 0], 100), warm: benchmark(home, 100) }, null, 2));
