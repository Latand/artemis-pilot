// Draws the tidal debris of the Milky Way - Andromeda merger
// (universe/mergerTides.js): the disk stars the tide has pulled off their
// orbits, as smoothed light, in the same photometry as the galaxy sprites
// (render/galaxyPopulationRender.js) and the volumetric Milky Way.
//
// Each particle is a Gaussian blob carrying a fixed share of its disk's V
// light, with a kernel width that follows the local spacing of the debris
// (adaptive smoothing), widened by the same point-spread function as the
// galaxies, so the summed light is a smooth surface-brightness field: tails,
// bridges, shells and finally the remnant's envelope. Undisturbed disk stars
// carry weight 0 here and are drawn by the smooth models; the keep factors
// exported below remove exactly the light the debris took over.
//
// Observer time: the Milky Way's particles are shown at the retarded time of
// the Galactic centre, Andromeda's at the retarded time of Andromeda (the
// same epochs its sprite and the volume use). Both the narrow and broad passes
// use the same oriented 3-D density, including for observers inside it.
import * as THREE from "three";
import { linearFrame, tidalFloatTargets } from "./linearFrame.js";
import { LinearTidalPass } from "./linearTidalPass.js";
import { addBackgroundHook } from "../scene.js";
import { sampleDebrisShapes } from "./debrisShape.js";
import { K, PC_KM } from "../constants.js";
import { encounterGeometry, encounterLayer } from "./encounterKernels.js";
import { debrisDetail } from "../universe/galaxyEncounter.js";
import { keepAt, sampleParticles, encounterLightAt, MW_BIN_COUNT } from "../universe/mergerTides.js";
import { PERF, markPerf } from "../perf.js";

const KPC_SCENE = PC_KM * 1000 * K;
// ?tidesgain=N scales the debris light (inspection only; 1 = photometric)
const DEBUG_GAIN = (() => { try { return Number(new URLSearchParams(location.search).get("tidesgain")) || 1; } catch { return 1; } })();

const state = {
    group: null, shared: null, worker: null, started: false, model: null, error: null, ms: null,
    linearScene: null, broadScene: null, direct: null, fine: null, broad: null, pass: null,
    uniforms: null, pos: null, ws: null, stretch: null, young: null, keep: { mwBins: new Float32Array(MW_BIN_COUNT), mwTotal: 1, m31: 1 },
    lastT: [NaN, NaN], visible: 0, youngCount: 0,
};

// `shared`: the galaxy layer's shared uniforms (view matrix, pixel scale,
// gain x exposure, depth tier, relativistic view) -- one exposure for both.
export function initMergerTides(parent, shared) {
    if (state.group || !parent || !shared) return;
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
    if (q.get("tides") === "0") return;
    state.group = new THREE.Group();
    state.group.name = "mergerTides";
    parent.add(state.group);
    state.shared = shared;
    addBackgroundHook(renderMergerTides);
}

// Start the simulation once the Local Group photometry is known.
// opts: { m31HKpc }
export function startMergerTides(opts = {}) {
    if (!state.group || state.started) return;
    state.started = true;
    try {
        state.worker = new Worker(new URL("../workers/mergerTidesWorker.js", import.meta.url), { type: "module" });
        state.worker.onmessage = e => onDone(e.data);
        state.worker.onerror = err => { state.error = String(err?.message || err); console.warn("merger tides worker failed:", state.error); };
        state.worker.postMessage({ type: "simulate", id: 1, options: { m31HKpc: opts.m31HKpc } });
    } catch (err) {
        state.error = String(err?.message || err);
    }
}

function onDone(m) {
    state.worker?.terminate();
    state.worker = null;
    if (m.type !== "done") { state.error = m.message || "simulation failed"; console.warn("merger tides:", state.error); return; }
    const model = m.model;
    state.model = model;
    state.ms = m.ms;
    const n = model.n;
    state.pos = new Float32Array(n * 3);
    state.ws = new Float32Array(n * 2);
    state.stretch = new Float32Array(n * 4);
    state.young = new Float32Array(n);
    const g = encounterGeometry(model.nMW, state.pos, state.ws, state.stretch, state.young);
    const s = state.shared;
    const u = state.uniforms = {
        uWorldToView: s.uWorldToView, uPxScale: s.uPxScale, uGainExposure: s.uGainExposure,
        uDepthRange: s.uDepthRange, uViewport: s.uViewport,
        uBeta: s.uBeta, uBoostDirView: s.uBoostDirView, uStretch: s.uStretch,
        uCamKpc: { value: new THREE.Vector3() }, uKpcScene: { value: KPC_SCENE },
        uLum: { value: 1 }, uPack: { value: 1 }, uRed: { value: 0 },
        uLp: { value: new THREE.Vector2() }, uBV: { value: new THREE.Vector2(.68, .8) },
    };
    state.linearScene = new THREE.Scene();
    state.broadScene = new THREE.Scene();
    state.direct = encounterLayer(state.group, g, u, false);
    state.fine = encounterLayer(state.linearScene, g, u, true);
    state.broad = encounterLayer(state.broadScene, g, u, true, true);
}

// Keep factors of the smooth models at the given epochs, or null while the
// simulation is still running (callers fall back to the scalar ramp).
export function mergerKeepAt(tMwGyr, tM31Gyr) {
    if (!state.model) return null;
    return keepAt(state.model, tMwGyr, tM31Gyr, state.keep);
}
export function mergerTidesModel() { return state.model; }

/**
 * Per frame, after updateGalaxyPopulation (whose shared uniforms it uses).
 * f: { tMwGyr, tM31Gyr (retarded epochs, Gyr from now), gcScene [x,y,z],
 *      lum (stellar-population factor), red (0..1 colour quench),
 *      phot: { mwL, m31L (V Lsun of the disk light the particles carry), mwBV, m31BV } }
 */
export function updateMergerTides(camera, f) {
    const { model, shared, uniforms: u } = state;
    if (!model) return;
    const t0 = PERF.enabled ? performance.now() : 0;
    const p = camera.position;
    const cx = (p.x - f.gcScene[0]) / KPC_SCENE, cy = -(p.z - f.gcScene[2]) / KPC_SCENE, cz = (p.y - f.gcScene[1]) / KPC_SCENE;
    const detail = debrisDetail(Math.hypot(cx, cy, cz), u.uPxScale.value);
    shared.uDebrisMix.value = detail;
    shared.uPairGas.value.set(encounterLightAt(model, f.tMwGyr, 0) * (f.phot?.mwDiskShare ?? 1),
        encounterLightAt(model, f.tM31Gyr, 1));
    const first = model.times[0];
    const active = (f.tMwGyr >= first || f.tM31Gyr >= first) && detail > 0;
    if (!active) {
        setVisible(false, false);
        return;
    }
    u.uCamKpc.value.set(cx, cy, cz);
    u.uLum.value = (f.lum ?? 1) * detail;
    u.uRed.value = f.red ?? 0;
    if (f.phot) {
        u.uLp.value.set(f.phot.mwL / model.nMW * DEBUG_GAIN, f.phot.m31L / model.nM31 * DEBUG_GAIN);
        u.uBV.value.set(f.phot.mwBV, f.phot.m31BV);
    }
    if (f.tMwGyr !== state.lastT[0] || f.tM31Gyr !== state.lastT[1]) {
        sampleParticles(model, f.tMwGyr, 0, model.nMW, state.pos, state.ws, state.young);
        sampleParticles(model, f.tM31Gyr, model.nMW, model.n, state.pos, state.ws, state.young);
        sampleDebrisShapes(state.pos, state.ws, model.neighbours, state.stretch);
        state.lastT[0] = f.tMwGyr; state.lastT[1] = f.tM31Gyr;
        state.visible = state.youngCount = 0;
        for (let i = 0; i < model.n; i++) {
            if (state.ws[i * 2] >= .001) state.visible++;
            if (state.young[i] >= .001) state.youngCount++;
        }
        const a = state.direct.debris.geometry.attributes;
        a.aCenter.needsUpdate = a.aWS.needsUpdate = a.aStretch.needsUpdate = a.aYoung.needsUpdate = true;
    }
    setVisible(state.visible > 0, state.youngCount > 0);
    if (PERF.enabled) markPerf("galaxies.tides", performance.now() - t0, { visible: state.visible });
}

function setVisible(debris, young) {
    state.direct.debris.visible = state.fine.debris.visible = state.broad.debris.visible = debris;
    state.direct.tracers.visible = state.fine.tracers.visible = state.broad.tracers.visible = debris;
    state.direct.young.visible = state.fine.young.visible = state.broad.young.visible = young;
    linearFrame.requested = debris || young;
}

// Called before depth tiers; local foreground bodies still occlude the
// result. XR retains the prior direct path until its per-eye pass is tested.
const savedDepth = new THREE.Vector2();
export function renderMergerTides(renderer, camera) {
    if (!linearFrame.requested || !state.fine) return;
    if (renderer.xr.isPresenting) {
        // This can also be a second draw without a new simulation update.
        setVisible(state.fine.debris.visible, state.fine.young.visible);
        return;
    }
    if (!state.pass) state.pass = new LinearTidalPass();
    const depth = state.shared.uDepthRange.value;
    savedDepth.copy(depth); depth.set(0, 1e38);
    try {
        const pack = tidalFloatTargets(renderer) ? 1 : 8;
        state.uniforms.uPack.value = pack;
        state.pass.render(renderer, state.linearScene, camera, state.shared.uStretch.value, null, state.broadScene, pack);
        // Do not draw a second, display-encoded copy in the far tier.
        state.direct.debris.visible = state.direct.young.visible = state.direct.tracers.visible = false;
    } finally { depth.copy(savedDepth); }
}

export function mergerTidesStatus() {
    return { started: state.started, ready: !!state.model, error: state.error, ms: state.ms, visible: state.fine?.debris.visible ? state.visible : 0, young: state.fine?.young.visible ? state.youngCount : 0, particles: state.model?.n || 0, linearPass: state.pass?.stats() || null, linearFrame: { ...linearFrame } };
}

// Debug/test introspection (smokes).
export function mergerTidesDebug() {
    const m = state.direct?.debris;
    if (!m) return null;
    const u = m.material.uniforms, out = {};
    for (const [k, v] of Object.entries(u)) {
        const x = v.value;
        out[k] = x && x.toArray ? x.toArray() : (x && x.elements ? Array.from(x.elements) : x);
    }
    const n = state.model.n;
    let wSum = 0, rMax = 0, sig = 0, nv = 0;
    for (let p = 0; p < n; p++) {
        const w = state.ws[p * 2];
        if (w > 0.004) { wSum += w; nv++; sig += state.ws[p * 2 + 1]; rMax = Math.max(rMax, Math.hypot(state.pos[p * 3], state.pos[p * 3 + 1], state.pos[p * 3 + 2])); }
    }
    return { uniforms: out, visible: state.fine.debris.visible || m.visible, parentVisible: m.parent?.visible, wSum, nv, meanSigma: nv ? sig / nv : 0, rMax, lastT: state.lastT.slice(), p0: Array.from(state.pos.slice(0, 6)) };
}
