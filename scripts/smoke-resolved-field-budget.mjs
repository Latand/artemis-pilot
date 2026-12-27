// Exercise the production field controller with delayed, deterministic bins.
// The WebGL volume is the only renderer dependency that needs a DOM.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Scene } from 'three';
import { MYR_S, generationState } from '../src/universe/galaxyDynamics.js';
import { FAMILY_DISK, REC, makeSelectionOut, selectBox } from '../src/universe/resolvedField.js';

const hooks = registerHooks({
    load(url, context, next) {
        if (url.endsWith('/render/galaxyVolume.js')) {
            return { format: 'module', shortCircuit: true, source: 'export const galaxyMapTexture = () => ({});' };
        }
        return next(url, context);
    },
});
const field = await import('../src/render/resolvedFieldStars.js');
hooks.deregister();

let pending = null;
globalThis.Worker = class {
    postMessage(msg) {
        assert.equal(pending, null, 'only one outstanding selection');
        pending = msg;
    }
};
globalThis.location = { search: '?fieldbudget=100' };
field.initResolvedField(new Scene(), { mobile: true });
const { state } = field.resolvedFieldDebug();
const ceiling = 130;
let overflows = 0, peak = 0;

function deliver() {
    const { family, bin, params, gen } = pending;
    pending = null;
    // Every individual bin fits. Multiple magnitude bins across overlapping
    // epochs exceed the combined ceiling at a faint limit.
    const count = family === FAMILY_DISK && bin >= 20 && bin <= 22 ? (params.magLimit > 7 ? 50 : 16) : 0;
    const overflow = count > params.maxStars, n = overflow ? 0 : count;
    if (overflow) overflows++;
    state.worker.onmessage({ data: {
        family, bin, gen, n, overflow, ref: params.ref, ms: 0, cached: 0,
        pos: new Float32Array(3 * n), color: new Float32Array(3 * n), evo: new Float32Array(2 * n),
        teff: new Float32Array(n), absMag: new Float32Array(n),
    } });
    const live = field.resolvedFieldStatus().stars;
    let staged = 0;
    if (state.staging) for (const res of state.staging.values()) staged += res.n;
    peak = Math.max(peak, live, staged);
    assert(peak <= ceiling, `field exceeded combined ceiling: live=${live}, staged=${staged}`);
}
function update(t) {
    field.updateResolvedField({ camWorldKm: [0, 0, 0], tSec: t * MYR_S });
}
function settle(t) {
    for (let i = 0; i < 2000; i++) {
        update(t);
        if (pending) deliver();
        if (field.resolvedFieldStatus().idle) break;
    }
    const status = field.resolvedFieldStatus();
    assert(status.idle && !status.staging && status.mLim <= 7);
    assert.equal(status.stars, 3 * 16 * status.epochs.length);
    const { gens } = generationState(t * MYR_S);
    for (const mesh of state.meshes.values()) {
        assert.deepEqual(mesh.material.uniforms.uGenShape.value.toArray(), gens.flatMap(g => [g.twist, g.bend4]));
    }
}
settle(-500);
assert(overflows > 0);
// Seek past a pending disk response. It must not repopulate a retired
// epoch, even between animation frames.
for (let i = 0; i < 200; i++) {
    update(125);
    if (pending?.family === FAMILY_DISK && pending.bin === 20) break;
    if (pending) deliver();
}
assert.equal(pending?.bin, 20);
const retired = pending.params.epoch;
update(1000);
deliver();
assert(![...state.meshes.values()].some(mesh => mesh.userData.e === retired));
settle(1000);
settle(-500);

// A densely populated box should stop immediately after the overflow marker.
const out = makeSelectionOut();
selectBox({ n: 128, rec: new Float32Array(128 * REC), ox: 10, oy: 0, oz: 0 },
    { cam: [0, 0, 0], ref: [0, 0, 0], maxStars: 3 }, out);
assert.equal(out.n, 4);
console.log(`PASS bounded live and staged stars, delayed epoch rejection, recovery and shader phases (peak ${peak}/${ceiling})`);
