// Pure numerical checks. The separate Playwright test exercises the live
// light-cone positions, renderer, touch UI and draw budget.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DARK_MATTER, MU_S, PC_KM, SEC_YEAR } from '../src/constants.js';
import { darkMatterEnclosedMassSolar, darkMatterRelativeAccel, LOCAL_GROUP_MASS_SOLAR } from '../src/cosmology.js';
import { vCirc } from '../src/universe/astroConstants.js';
import { decodeLocalVolume } from '../src/universe/galaxyCatalogs.js';
import { buildGalaxyPopulation } from '../src/universe/galaxyPopulation.js';
import { MERGER, mergerDebugState, mergerSeparationKpcAt, onMergerTable } from '../src/universe/localGroupOrbit.js';
import { LOCAL_GROUP_TOTALS, haloProfile, haloPotentialDepth, mergerComparison, rotationComparison } from '../src/universe/darkHalos.js';

const close = (a, b, tolerance = 1e-8) => assert(Math.abs(a - b) <= tolerance, `${a} vs ${b}`);
const lv = decodeLocalVolume(JSON.parse(readFileSync(new URL('../public/data/local-volume.json', import.meta.url))));
const catalog = buildGalaxyPopulation(lv, { count:0 }, { maxGalaxies:3000, surveyRadiusMpc:2, webRadiusMpc:2 });
const mw = haloProfile('Milky Way');
assert.equal(mw.mass, DARK_MATTER.HALO_MASS_SOLAR);
assert.equal(mw.inferred, false);
assert.equal(mw.radiusPc, DARK_MATTER.VIRIAL_RADIUS_PC);
assert.equal(mw.rsPc, DARK_MATTER.SCALE_RADIUS_PC);
assert.equal(haloProfile('unknown', -15), null);
assert.equal(haloProfile('LMC', null), null);
assert.equal(haloProfile('LMC', -100), null);
const profiles = [mw];
for (const [name, total] of Object.entries(LOCAL_GROUP_TOTALS)) {
    const id = catalog.name.indexOf(catalog.names.indexOf(name));
    assert(id >= 0 && catalog.unit[id] === catalog.localGroupUnit);
    const p = haloProfile(name, catalog.MV[id]);
    assert.equal(p.inferred, true);
    close(p.mass + p.stars, total, .001);
    close((p.radiusPc / mw.radiusPc) ** 3, p.mass / mw.mass);
    profiles.push(p);
}
for (const p of profiles) {
    let last = Infinity;
    for (let i = 0; i <= 500; i++) {
        const d = haloPotentialDepth(p, i * p.radiusPc / 500);
        assert(d < last && d >= 0 && Number.isFinite(d));
        last = d;
    }
    close(last, 0);
    assert.equal(haloPotentialDepth(p, 2 * p.radiusPc), 0);
}
console.log('Local Group profiles', profiles.map(p => [p.name, p.stars, p.mass, p.radiusPc]));

// The depth gradient must reproduce the unsuppressed force law, without
// adding either the Local Group binding floor or the merger's MW mass.
for (const r of [100, 5000, 8178, 25000, 100000, 210000]) {
    const dr = r * 1e-5;
    const diff = haloPotentialDepth(mw, r - dr) - haloPotentialDepth(mw, r + dr);
    const impliedMass = diff * r ** 2 * PC_KM / (2 * dr * MU_S);
    close(impliedMass / darkMatterEnclosedMassSolar(r), 1, 1e-7);
}
assert.equal(LOCAL_GROUP_MASS_SOLAR, 3.2e12);
assert(darkMatterRelativeAccel(135 * PC_KM, 0, 0).every(x => x === 0));
assert(darkMatterRelativeAccel(1e7 * PC_KM, 0, 0).some(x => Math.abs(x) > 0));

assert.equal(rotationComparison(0), null);
assert.equal(rotationComparison(25.1), null);
for (let i = 0; i <= 200; i++) {
    const r = 5 + i / 10, { on, off } = rotationComparison(r);
    assert(on > off && off > 0);
    assert.equal(on, vCirc(r));
    close(on ** 2 - off ** 2, MU_S * darkMatterEnclosedMassSolar(r * 1000) / (r * 1000 * PC_KM));
}
const m31 = profiles.find(p => p.name === 'Andromeda');
assert.equal(m31.mass + m31.stars, MERGER.massM31Msun);
let builds = 0;
onMergerTable(() => builds++);
const path = mergerComparison(m31.stars);
assert.equal(builds, 0, 'counterfactual orbit cannot notify the live merger listener');
assert.equal(path(10.1), null);
assert.deepEqual(path(0), { on:785, off:785 });
assert.equal(builds, 1);
const forward = Array.from({ length:1001 }, (_, i) => path(i / 100));
const reverse = mergerComparison(m31.stars);
for (let i = 1000; i >= 0; i--) {
    assert.deepEqual(reverse(i / 100), forward[i]);
    const { on, off } = forward[i];
    close(on, mergerSeparationKpcAt((i / 100) * 1e9 * SEC_YEAR));
    assert(Number.isFinite(on + off));
}
assert.equal(builds, 1);
close(mergerDebugState().firstPassageGyr, 4.046);
close(mergerDebugState().mergedGyr, 7.104);
close(path(4).on, 40.224806978, 1e-5);
assert(path(4).off > 330 && path(4).off < 350);
assert(path(10).off > 450 && path(10).on < 50);
console.log('Rotation at 25 kpc (km/s)', rotationComparison(25));
console.log('Separation at 4/10 Gyr (kpc)', path(4), path(10));
console.log('PASS Local Group budgets, NFW gradient, bound suppression, rotation, live orbit and deterministic reverse sampling');
