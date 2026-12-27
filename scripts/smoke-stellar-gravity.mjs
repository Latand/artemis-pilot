import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publishRiverSourcePositions } from '../src/riverSourceCache.js';
import { AU_KM, K, LY_KM, MU_S, PC_KM, SEC_YEAR, STARS } from '../src/constants.js';
import { catalogEvalTime, catalogMotionFor, catalogPositionAt } from '../src/universe/catalogMotion.js';
import { createStellarGravity } from '../src/universe/stellarGravity.js';
import { syncGalacticFrame } from '../src/universe/galacticClock.js';

const xyz = star => [star.x, star.y, star.z];
const minus = (a, b) => a.map((x, i) => x - b[i]);
const norm = v => Math.hypot(...v);
const center = (a, b) => xyz(a).map((x, i) => x + (xyz(b)[i] - x) * b.mu / (a.mu + b.mu));
const named = name => STARS.find(s => s.name === name);

// Field stars without companions experience the attraction of the other
// stars in the initial catalog. Compare to an independent first-order kick.
const barnard = named('BARNARD');
syncGalacticFrame(0);
const epoch = STARS.map(xyz);
const time = catalogEvalTime(100 * SEC_YEAR);
syncGalacticFrame(time);
const delta = minus(xyz(barnard), catalogPositionAt(catalogMotionFor(barnard), time));
assert(norm(delta) > 1, 'Barnard should depart from the independent Galactic guide orbit');
const kick = [0, 0, 0];
for (const [i, star] of STARS.entries()) {
    if (star.bh || star === barnard) continue;
    const r = minus(epoch[i], epoch[STARS.indexOf(barnard)]);
    for (let k = 0; k < 3; k++) kick[k] += .5 * time ** 2 * star.mu * r[k] / norm(r) ** 3;
}
assert(norm(minus(delta, kick)) < .01 * norm(kick), 'First kick agrees with the initial Newtonian force within 1%');

// The former co-located components must orbit on the actual clock, including
// time steps smaller than a catalog bucket. Measure the relative acceleration.
for (const [name, years, e] of [['ALPHA CEN', 79.762, .51947], ['61 CYGNI', 707.1, .4424]]) {
    const a = named(name + ' A'), b = named(name + ' B');
    const period = years * SEC_YEAR, axis = Math.cbrt((a.mu + b.mu) * (period / (2 * Math.PI)) ** 2);
    const relative = t => { syncGalacticFrame(t); return minus(xyz(b), xyz(a)); };
    const r = relative(0), dt = 30 * 86400;
    assert(norm(r) > axis * (1 - e) && norm(r) < axis * (1 + e), name + ' components are resolved');
    const before = relative(-dt), after = relative(dt);
    assert(norm(minus(center(a, b), catalogPositionAt(catalogMotionFor(a), 0))) < 1,
        name + ' shares the same catalog-bucket barycentre as ordinary stars');
    const measured = r.map((x, i) => (before[i] + after[i] - 2 * x) / dt ** 2);
    const expected = r.map(x => -(a.mu + b.mu) * x / norm(r) ** 3);
    assert(norm(minus(measured, expected)) < 1e-4 * norm(expected), name + ' has Newtonian relative acceleration');
    assert(norm(minus(relative(period), r)) < 1, name + ' closes a relative orbit within one km');
}

// Isolate a pair of independent guide orbits. Removing either source must
// suppress the other's reaction. Use non-collinear drift to exercise all axes.
const guide = (t, out) => out.set([0, 2*t, -t, PC_KM + 6*t, -PC_KM, .5*PC_KM]);
const makePair = () => createStellarGravity([MU_S, 3*MU_S], guide);
const pair = makePair();
const kicks = pair(time);
assert(kicks[0] > 0 && kicks[1] < 0 && kicks[2] > 0);
assert.equal(createStellarGravity([0, 3*MU_S], guide)(time)[3], 0);
assert.equal(createStellarGravity([MU_S, 0], guide)(time)[0], 0);
const ordered = [1e9, -1e9, 83927, -4819793, 128, -128, 0, 1e9, 1e15];
for (const years of ordered) {
    const t = years * SEC_YEAR;
    const offsets = pair(t);
    assert.deepEqual(offsets, makePair()(t), 'Warm and cold signed seeks are identical');
    assert(offsets.every(Number.isFinite));
    for (let i = 0; i < 3; i++) {
        assert(Math.abs(offsets[i] + 3 * offsets[i + 3]) < 1e-11 * Math.max(1, norm(offsets)),
            'Unequal masses exchange opposite momentum');
    }
}
assert.deepEqual(createStellarGravity([MU_S, MU_S], (_, p) => p.fill(0))(1e9 * SEC_YEAR),
    new Float64Array(6), 'Coincident guides stay finite and symmetric');

globalThis.window = {};
const active = await import('../src/universe/activeStars.js');
active.refreshActiveStars(0, 0, 0, -1, 0);
const companion = active.ACTIVE_STARS.find(s => s.companionOf && s.periodDays < 365.25 * 1000);
assert(companion, 'Seeded binary fixture');
const main = active.activeStarById(companion.companionOf);
const com = center(main, companion), first = xyz(main), second = xyz(companion);
const t1 = 3 * SEC_YEAR;
syncGalacticFrame(t1);
assert(norm(minus(xyz(main), first)) > .01 * AU_KM && norm(minus(xyz(companion), second)) > .01 * AU_KM,
    'Both generated components move between catalog buckets');
assert(norm(minus(com, center(main, companion))) < 1, 'Opposite motion keeps the common guide centre fixed');
assert.deepEqual(xyz(active.proceduralStarById(main.id, t1)), xyz(main), 'Lookup and retained primary agree');
const separation = norm(minus(xyz(main), xyz(companion)));
assert(Math.abs(2 * Math.PI * Math.sqrt(separation ** 3 / (main.mu + companion.mu)) / 86400 / companion.periodDays - 1) < 1e-7,
    'Generated period uses clamped separation and current masses');

const sibling = xyz(companion);
assert.deepEqual(xyz(active.proceduralStarById(companion.id, t1)), sibling);
assert.deepEqual(active.restorePinnedProceduralStars([companion.id]), [companion.id], 'Restoring a companion retains its identity');
assert(active.serializePinnedProceduralStars().includes(main.id));
assert(!active.serializePinnedProceduralStars().includes(companion.id), 'One pin for the entire binary');
for (const t of [t1, -t1, 1e6 * SEC_YEAR, t1]) {
    active.refreshActiveStars(0, 0, 0, active.proceduralFocusValue(companion), t, 2e6 * SEC_YEAR);
    const focus = active.activeStarForFocus(active.proceduralFocusValue(companion));
    assert(active.GRAVITY_STARS.includes(focus), 'Resolved companion is a live gravity source');
    assert.deepEqual(xyz(focus), xyz(active.proceduralStarById(companion.id, t)));
    if (t === t1) assert.deepEqual(xyz(focus), sibling, 'Pinned orbit returns to the same exact phase');
}
// Exercise the live orbit independently of the frozen renderer diagnostic.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/river-radiance-proxima.json', import.meta.url)));
const proxima = named('PROXIMA');
for (const advance of [0, 1e6 * SEC_YEAR / 60]) {
    active.refreshActiveStars(0, 0, 0, 'star:0', fixture.time, advance);
    const source = active.ACTIVE_STARS.find(s => s.name === proxima.name);
    assert.equal(source, proxima);
    assert(active.GRAVITY_STARS.includes(source));
    assert.equal(source._posSimT, fixture.activeTime);
    const target = { x: proxima.x * K, y: proxima.z * K, z: -proxima.y * K };
    const flow = { starX: [], starY: [], starZ: [], starC: [source.flowC] };
    const body = { set(x, y, z) { this.residual = [x, y, z]; } };
    publishRiverSourcePositions([source], 1, K, flow, [body], 0, target);
    assert.deepEqual(body.residual, [0, 0, 0]);
    const archived = fixture.sources.find(s => s.name === source.name);
    assert(norm(minus(xyz(source), xyz(archived))) > fixture.distLy * LY_KM,
        'The historical renderer pose would miss the live camera target');
}
console.log('Stellar gravity: mutual deflection, signed seek replay, resolved orbits and pinned source identity passed');
