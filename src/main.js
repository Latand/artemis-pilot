import { WARP, stepWarp, stopWarp, resetWarp, steerWarp } from './warpBubble.js';
import { initWarpControls, updateWarpControls } from './warpControls.js';
import { pacedFrameTime } from './render/adaptiveQuality.js';
import { installQualityControls } from './render/qualityControls.js';
import { withinStartupBudget } from './render/startupBudget.js';
import { observerLabelAllowed } from './universe/observerLabels.js';
import { aimExplorationCamera } from './universe/cameraNavigation.js';
import { prepareSystemCameraAnchor, systemAnchor } from './render/systemPrecision.js';
import { approachGalaxy, galaxyFocusPosition } from './galaxyTravel.js';
import { resolveCatalogGalaxies } from './universe/galaxySnapshot.js';
import { initForeignStarField, updateForeignStarField, foreignCameraStars } from './render/foreignStarField.js';
import { presentationExposureSeconds } from './render/orbitalExposureMath.js';
import { updateVisibleTrajectories, hideVisibleTrajectories } from './render/visibleTrajectories.js';
import { updateOrbitalExposure, hideOrbitalExposure, applyOrbitalExposureMarkers } from './render/orbitalExposure.js';
import { initShipVisuals, updateShipVisuals, shipVisuals, BUBBLE_VIEW_RADIUS } from "./shipVisuals.js";
import { initRiverStyles } from "./riverStyles.js";
import { updateGravityInspector } from "./gravityInspector.js";
import { updateLargeScaleFlow } from "./render/largeScaleFlow.js";
import * as THREE from "three";
import {
    R_EARTH, R_MOON, A_MOON, R_SUN, SUN_RADIUS, PL, K, SOI_M, BH_MAX,
    MAIN_A, RCS_A, BOOST, ROT_RATE, MU_E, MU_M, MU_S, DARK_MATTER, LY_SCENE, LY_KM, STARS, PC_KM,
    OMEGA_EARTH, FUEL_DV0, warpLabel, AU_KM, MPC_KM, C_LIGHT, SEC_YEAR,
} from "./constants.js";
import {
    G, WORLD, keys, BH, resetShip, destroyBody, isBodyDestroyed, addGhost, rebaseBHEvents, setSimTime,
} from "./state.js";
import { eph, moonState, planetVel, sunVel, resetEphem } from "./ephemeris.js";
import { initPhysicsHooks, advance, snapLanded, orbitInfo, sampleAero, followMovingStars } from "./physics.js";
import { stepWorld, WORLD_STEP } from "./worldStep.js";
import { fmtMET, fmtKm, fmtDist, clamp01, smooth01, speedColor } from "./format.js";
import { loadAllMaps, dotTexture } from "./textures.js";
import {
    scene, camera, composer, renderer, bloomPass, cam, applyCamera, viewportSize, put, projectTo, lastPtr, ownsSinglePointer,
    renderQuality, renderContext, renderFrameGate, sampleRenderPerformance, setQualityMode, bindQualityControls, hideLabel, setLabelDisplay, setRenderLoadShed, ensurePostProcessing,
    farTierGroup, renderSceneTiered, registerNearTierOnly, setCamRoll, applyCameraRoll, addBackgroundHook,
} from "./scene.js";
import {
    buildBodies, sunPos, sunLight, sunCore, sunGlow, sunCorona, sky, skyStars, earth, earthG, clouds, earthAtmo, earthOrbitRing, moon, moonOrbitRing, moonSoiRing,
    plGroups, plSurfaces, plGlows, plOrbitRings, plLabels, galaxyBackdrop, sunDirW, updateBodyShaders, scheduleDeferredRealSkyLoad, requestEarthNightTexture,
    moonGroups, moonSurfaces, moonGlows, moonLabels, updateSunView,
} from "./bodies.js";
import { MOONS, moonOffset, moonFocusValue, moonFocusIndex, MOON_LABEL_DIST } from "./moons.js";
import { addStarVisual, buildStars, updateStars, updateHoleBeacons, starVisualAlpha, syncActiveProceduralPoints } from "./stars.js";
import { cockpitScene, cockpitCam, look, updateCockpit, setCockpitAspect, mfdScreens, setLeverThrottle } from "./cockpit.js";
import { updateInstruments, mfdTextures } from "./instruments.js";
import { AP, apStep, apOff, targetState } from "./autopilot.js";
import { REL, relCancel } from "./relTravel.js";
import {
    shipG, craft, dot, flame, plasma, updateHeadingArrow,
    exhaust,
    XPN, xpPos, xpVel, xpLife, xpCol, xpPosAttr, xpColAttr, xpMat, explosion, xpFlash, xp, triggerExplosion,
} from "./ship.js";
import {
    pushTrail, pushJourney, setJourneyOpacity, clearTrail, computePrediction,
    computeBodyPrediction, clearBodyPrediction, useBoundedCoastPrediction, gravityPredictionNote, gravityPredictionActive, initInspectionPredictionHooks, syncInspectionPrediction,
    arrPos, arrAttr, arrow, flArrPos, flArrAttr, flowArrow, deArrPos, deArrAttr, darkEnergyArrow, tipV, tipF, tipDE,
    haloArrPos, haloArrAttr, haloArrow, tipHalo,
} from "./trails.js";
import { flowCtx, flowVel } from "./flowfield.js";
import { initRiver, updateRiver, updateShells, river, warmRiverCompute, resetRiverContext } from "./river.js";
import { initCosmicLayer, updateCosmicLayer, cycleCosmicScale, mergerDebugState, mergerDisruptFractionAt, andromedaOffsetMpc } from "./cosmic.js";
import { initGalaxyPopulation, updateGalaxyPopulation, galaxyPopulationStatus, galaxySharedUniforms, mergerParticipants, pickGalaxy } from "./render/galaxyPopulationRender.js";
import { initMergerTides, startMergerTides, updateMergerTides, mergerKeepAt, mergerTidesStatus } from "./render/mergerTidesRender.js";
import { MW_DISK_OF_TOTAL, TIDES, keepAtRadius } from "./universe/mergerTides.js";
import { stellarExposure } from "./render/stellarAppearance.js";
import { galacticCenterScene } from "./universe/starfield.js";
import { evolutionAt, mergerLuminosity } from "./universe/galaxyEvolution.js";
import { cosmicTimeGyr } from "./universe/cosmicExpansion.js";
import { updateGalaxyVolume, renderGalaxyVolume, setGalaxyVolumeMagLimit, galaxyVolumeStats, galaxyVolumeExposureCap, resetGalaxyVolumeHistory } from "./render/galaxyVolume.js";
import { initCatalogStars, updateCatalogStars, setCatalogStarsFade, refreshCatalogResiduals } from "./render/catalogStars.js";
import { initResolvedField, updateResolvedField, resolvedFieldMagLimit, resolvedFieldStatus } from "./render/resolvedFieldStars.js";
import { starViewUniforms } from "./render/starPointMaterial.js";
import { eraModulation } from "./universe/cosmicEra.js";
import { MIN_HOLE_OBSERVER_RS } from "./render/holeAppearance.js";
import { initBHHooks, updateBHVisuals, addBlackHole, isBHPlacementMode } from "./blackholes.js";
import { thrustGain, boom, updateDriveAudio } from "./audio.js";
import { DRIVE, stepDrive, sampleDriveGradient } from "./curvatureDrive.js";
import { shipPresentation } from "./shipPresentation.js";
const driveAcceleration = new Float64Array(3);
// Guided framing keeps the physical field visible without burying the subjects.
const GUIDED_RIVER_PRESENTATION = Object.freeze({ occludeBodies: true, opacityGain: .22 });
import { initAmbient, updateAmbient } from "./ambientAudio.js";
import { award, toast, renderObjectives } from "./achievements.js";
import {
    showBanner, hideBanner, updateHUD, updateEscapeTracker, updateScaleLadder, hideHelp, toggleHelp,
    fFlow, fDark, fHalo, lblE, lblM, lblO, lblS,
    setText as setHudText, systemSummary,
} from "./hud.js";
import { initInput, setFocus, blackHoleFocusIndex, starFocusIndex } from "./input.js";
import { cancelPendingLoad } from "./saves.js";
import { initNavigator, openNavigator } from "./navigator.js";
import { initLog, noteBody, noteNotable, noteStar, updateRecords as updateDiscoveryRecords } from "./discoveryLog.js";
import * as cinematic from "./cinematic.js";
import { initQuickControls } from "./quickControls.js";
import { initScenarios } from "./scenarios.js";
import { exitScenarioPlayback, scenarioPlaybackActive, tickScenarioPlayback, settleScenarioPlayback, updateScenarioCamera, scenarioCameraRevision } from "./scenarioPlayback.js";
import { initHints, hintTick } from "./hints.js";
import { VR, initVR, vrPoll, vrUpdateRigs, renderVRFrame, vrHaptics } from "./vr.js";
import {
    ACTIVE_STARS, activeStarFocusValue, activeStarForFocus, hygCatalogFocusId, hygCatalogFocusValue, hygCatalogStats, nearestActiveStar, proceduralFocusId, activeNeighbourhood,
    refreshActiveStars, getCachedPhysicalSystem,
} from "./universe/activeStars.js";
import { getExploredSystem, serializeExploredSystem, restoreExploredSystem } from "./universe/exploredSystem.js";
import { initSystemRender, updateSystemRender, planetScenePosition, moonScenePosition } from "./render/systemBodies.js";
import { updateNebulae, nebulaScenePos, nebulaHudSummary, nebulaViewRadius, clearFormingNebulae } from "./render/nebulae.js";
import { NEBULAE, preparePausedGas } from "./universe/nebulaeData.js";
import { moonWorldState, planetFocusIndex, planetMoonFocusIndex, planetWorldState } from "./universe/planetarySystem.js";
import {
    darkEnergySpeedKmS, darkEnergyVisibleFractionKm, darkMatterRelativeAccel, darkMatterVisibleFractionPc,
} from "./cosmology.js";
import { worldKmToGal, worldKmToGalInto } from "./universe/coords.js";
import { initTier1, updateTier1, refreshResiduals as refreshTier1Residuals, tier1Stats, setTier1Fade } from "./universe/athygTier1.js";
import { setObserver } from "./universe/observerTime.js";
import { getOrigin, maybeRebase, worldToResidualArr } from "./universe/renderOrigin.js";
import { getSeed } from "./universe/galaxy.js";
import { createCometTailPair, createMinorBodyRenderers, updateCometTail } from "./render/minorBodiesRender.js";
import { PERF, markPerf, sampleRendererInfo, sampleMemory } from "./perf.js";
import { initXrPerf, tickXrPerf, shouldGateBloom } from "./render/xrPerf.js";
import { initMobileControls, updateMobileControls } from "./mobileControls.js";
import { initAttitude, drawAttitude } from "./attitude.js";
import { updateRelView, initRelViewOverride } from "./relView.js";
import { generateSwarms, propagateInto, propagateOne } from "./universe/minorBodies.js";
import { initExplorerUI, moveExplorerCamera, updateExplorerUI } from "./explorerUI.js";
import { initUiMode, setXrPresenting } from "./uiMode.js";
import { cancelTimeJump, noteFrameDelivery, setExternalTimeDriver, settleTimeJump, setWarp, tickJump } from "./timeCtl.js";
import { initTimeDock, renderTimeDock, sampleTimeDock } from "./timeDock.js";
import { classifyContact } from "./universe/contactMath.js";
import { initEvents, noteEvent, updateEvents } from "./events.js";

// ============================ WIRING ============================
bindQualityControls(installQualityControls(renderQuality, setQualityMode));
// Milky Way stellar-disk diameter (~30 kpc) in scene units: sets the
// volume -> galaxy-population handoff by angular size.
const MW_DIAMETER_SCENE = 30000 * PC_KM * K;
const MAX_POINT_PX = (() => { try { const gl = renderer.getContext(); return gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64; } catch { return 64; } })();
const m31Mpc = [0, 0, 0];
const _mwEvo = {};
const GYR_S = 1e9 * SEC_YEAR;
const _camGalPc = [0, 0, 0];
let tidesPhot = null;
const ambientPos = { wx: 0, wy: 0, wz: 0 };
const query = new URLSearchParams(location.search);
const bloomParam = query.get("bloom");
const bloomRequested = bloomParam !== "0" && (bloomParam === "1" || bloomParam === "legacy" || query.get("fastbloom") === "0");
const bloomForced = bloomRequested;
const bloomDisabled = !bloomRequested;
// Whole-universe warmup is a profiling opt-in. Compile only visible materials
// on demand by default, especially with a software renderer.
const skipSceneCompile = renderQuality.software || renderQuality.mobile ||
    (query.get("compile") !== "1" && query.get("warmcompile") !== "1");
window.__startupStatus = { compile: 'skipped' };
const galaxyBackdropForced = query.get("galaxy") === "1";
// WP18: sets foveation + primes the framebuffer scale factor before any XR
// session is requested; tickXrPerf() below self-inits if this is skipped, but
// calling it explicitly here means foveation is live from the very first frame.
initXrPerf(renderer);
// WP10 decision: the floating origin stays pinned at (0,0,0) this wave — every
// legacy render path (bodies, stars.js, realSky, cosmic) still assumes origin
// 0 and doesn't consume renderOrigin (that's WP16). Rebasing it now would
// offset tier-1 stars relative to everything else, so maybeRebase is only
// exercised behind this experimental flag until WP16/17 make the rest of the
// scene origin-aware too.
const tier1RebaseEnabled = query.get("rebase") === "1";
let lensingPass = { enabled: false };
let updateLensingImpl = null;
let renderLensedImpl = null;
let lensingReady = null;
const lensPrecheckV = new THREE.Vector3();
function perfStart() { return PERF.enabled ? performance.now() : 0; }
// Merger keep factor of the Milky Way disk at the camera's galactocentric
// radius (the procedural resolved stars thin out as the debris takes over).
function localDiskKeep(xKm, yKm, zKm) {
    const tk = mergerKeepAt(G.t / GYR_S, G.t / GYR_S);
    if (!tk) return 1 - Math.max(0, Math.min(1, mergerDisruptFractionAt(G.t) || 0));
    worldKmToGalInto(xKm, yKm, zKm, _camGalPc);
    return keepAtRadius(tk.mwBins, TIDES.mwBinEdgesKpc, Math.hypot(_camGalPc[0], _camGalPc[1]) / 1000);
}
function perfEnd(name, start, detail = null) {
    if (PERF.enabled) markPerf(name, performance.now() - start, detail);
}
function focusLightTarget() {
    const target = G.focus === "ship" || G.focus === "free" ? null : targetState(G.focus);
    if (!target) return null;
    return {
        distKm: Math.hypot(G.x - target.x, G.y - target.y, G.z - target.z),
        name: target.name,
    };
}
function lensCandidateCouldBeVisible(wx, wy, wz, rsU, camera) {
    lensPrecheckV.set(wx, wy, wz).applyMatrix4(camera.matrixWorldInverse);
    if (lensPrecheckV.z > -1e-9) return false;
    const d = lensPrecheckV.length();
    if (d < rsU * 1.5) return false;
    const f = 1 / Math.tan(camera.fov * Math.PI / 360);
    const t = Math.min(f * Math.tan(Math.min(Math.sqrt(2 * rsU / d), .6)), .55);
    if (t < .004) return false;
    const cx = f * (lensPrecheckV.x / -lensPrecheckV.z);
    const cy = f * (lensPrecheckV.y / -lensPrecheckV.z);
    return Math.hypot(cx, cy) <= 4;
}
function lensingCouldBeVisible(camera) {
    for (let i = 0; i < BH.n; i++) {
        if (lensCandidateCouldBeVisible((eph.earthX + BH.x[i]) * K, BH.z[i] * K, -(eph.earthY + BH.y[i]) * K, BH.rs[i] * K, camera)) return true;
    }
    for (const s of ACTIVE_STARS) {
        if (s.bh && lensCandidateCouldBeVisible(s.x * K, (s.z || 0) * K, -s.y * K, s.rs * K, camera)) return true;
    }
    return false;
}
function ensureLensingModule() {
    if (!lensingReady) {
        lensingReady = import("./lensing.js").then(mod => {
            lensingPass = mod.lensingPass;
            updateLensingImpl = mod.updateLensing;
            renderLensedImpl = mod.renderLensed;
            // a bloom composer carries the pass; without one the lens bends
            // the direct render (renderFrame)
            return composer || bloomPass.enabled ? ensurePostProcessing(lensingPass).then(() => mod) : mod;
        }).catch(err => {
            console.warn("lensing load skipped", err);
            lensingReady = null;
            return null;
        });
    }
    return lensingReady;
}
function updateLensingLazy(camera, aspect) {
    if (renderQuality.minimal || !lensingCouldBeVisible(camera)) {
        // The loaded pass also restores the holes' own optics after a previous
        // composer frame. Minimal removes the screen warp, never the holes.
        if (renderQuality.minimal && updateLensingImpl) updateLensingImpl(camera, aspect);
        lensingPass.enabled = false;
        return false;
    }
    if (!updateLensingImpl) {
        lensingPass.enabled = false;
        ensureLensingModule();
        return false;
    }
    return updateLensingImpl(camera, aspect);
}
let catalogSearchHooks = null;
let catalogSearchReady = null;
function ensureCatalogSearch() {
    if (!catalogSearchReady) {
        catalogSearchReady = import("./catalogSearch.js").then(mod => {
            if (catalogSearchHooks) mod.initCatalogSearch(catalogSearchHooks);
            return mod;
        });
    }
    return catalogSearchReady;
}
function openCatalogSearchLazy(seed = "") {
    ensureCatalogSearch()
        .then(mod => mod.openCatalogSearch(seed))
        .catch(err => toast(err?.message || String(err)));
}
function die(reason, swallowed) {
    if (G.dead) return;
    G.dead = true; G.deadReason = reason;
    G.deathT = G.t;
    G.deathRt = performance.now();
    G.observerMode = false;
    if (!swallowed) { // black-hole loss suppresses the explosion effect
        const cd = camera.position.distanceTo(shipG.position);
        const cs = Math.min(2.4, Math.max(.012, cd * .02));
        triggerExplosion(G.x * K, G.z * K, -G.y * K, cs);
        boom();
    }
    showBanner("VEHICLE LOST", reason + " · MET " + fmtMET(G.t) + " · max Earth distance " + fmtKm(G.maxRE) + " · Δv used " + Math.round(G.dvUsed) + " m/s", "R TO REBUILD SHIP");
}
function restart() {
    cancelPendingLoad();
    exitScenarioPlayback();
    cancelTimeJump("restart");
    resetEphem();
    resetShip();
    clearFormingNebulae();
    if (isNebulaTarget(G.focus)) G.focus = "earth";
    rebaseBHEvents(); // clock rewound to 0: surviving holes count as long-established
    clearTrail();
    hideBanner();
    explosion.visible = false; xpFlash.visible = false; xp.t = -1;
    pushTrail(true);
    computePrediction();
}
initPhysicsHooks({ die, award: id => { if (!scenarioPlaybackActive()) award(id); }, banner: showBanner, hideBanner });
initBHHooks({
    toast, predict: computePrediction,
    // swallowed whole (no flare): `mode` carries the physical reason
    cataclysm(target, rs, mode, bi = -1) {
        const name = markBodyDestroyed(target, mode + " by r_s " + fmtKm(rs), true, false);
        if (!scenarioPlaybackActive()) award("bh");
        if (bi >= 0) focusBlackHole(bi);
        if (name) {
            const label = name + " " + mode + " · r_s now " + fmtKm(rs);
            toast(label);
            noteEvent(label);
        }
    },
    // blackholes.js carries the mass through phantom → hole event → ghost,
    // so the BH paths skip the generic destruction ghost
    disrupt(target, rs, mode, bi = -1) {
        const name = markBodyDestroyed(target, mode + " by r_s " + fmtKm(rs), false, false) || bodyName(target);
        if (!scenarioPlaybackActive()) award("bh");
        if (bi >= 0) focusBlackHole(bi);
        if (name) {
            const label = name + " is being tidally shredded";
            toast(label);
            noteEvent(label);
        }
        return name;
    },
    absorbed(target, rs, bi = -1) {
        const name = markBodyDestroyed(target, "mass absorbed by r_s " + fmtKm(rs), false, false) || bodyName(target);
        if (bi >= 0) focusBlackHole(bi);
        const label = (name || "Body") + " mass absorbed · r_s now " + fmtKm(rs);
        toast(label);
        noteEvent(label);
    },
    event: noteEvent,
});
initInput({ restart, openCatalogSearch: openCatalogSearchLazy });
initScenarios({ restart });
initHints();
initVR({ restart });
renderer.xr.addEventListener("sessionstart", () => setXrPresenting(true));
renderer.xr.addEventListener("sessionend", () => setXrPresenting(false));
initMobileControls({
    restart,
    cycleFocus() {
        setFocus(G.focus === "ship" ? "moon" : G.focus === "moon" ? "earth" : G.focus === "earth" ? "sun" : "ship");
        unlockBodyPrediction();
    },
    cycleScale: cycleCosmicScale,
    openCatalogSearch: openCatalogSearchLazy,
    openNavigator,
});
initNavigator({ flyTo: flyFocus });
initLog();
cinematic.bindCinematic({ camera, cam, G, renderer, setCamRoll, applyCameraRoll });
cinematic.initCine();
initQuickControls();
initRiverStyles();
initShipVisuals();
initWarpControls();
initTimeDock();
initEvents({ mergerState: mergerDebugState });
initUiMode();
initForeignStarField(scene);
initExplorerUI({flyTo: flyFocus, openNavigator, openCatalog: openCatalogSearchLazy, toggleHelp, toggleGravityPrediction, gravityPredictionNote:()=>gravityPredictionNote(G.focus), gravityPredictionActive:()=>gravityPredictionActive(G.focus)});

// Camera/share-state must be applied before renderer warmup; otherwise startup
// compiles the default low-orbit view, then immediately renders a different
// restored or URL-selected view on the first live frame.
async function applyStartupCameraState() {
    let restoredCamera = false;
    let persistCamera = query.get("safestart") !== "1";
    try {
        const saved = persistCamera ? JSON.parse(localStorage.getItem("ap_cam") || "null") : null;
        if (saved && !(await resolveCatalogGalaxies(saved, 4000))) {
            // Keep the last successful camera for the next launch if the
            // catalog is slow or unavailable during this one.
            persistCamera = false;
            console.warn("Saved galaxy unavailable. Keeping the previous camera for the next launch.");
        } else if (saved && isFinite(saved.dist)) {
            restoredCamera = true;
            cam.dist = saved.dist;
            cam.yaw = saved.yaw ?? cam.yaw;
            cam.pitch = saved.pitch ?? cam.pitch;
            const restoredFocus = restoreExploredSystem(saved.exploredSystem, saved.focus);
            if (saved.focus !== undefined && saved.focus !== "free") G.focus = restoredFocus;
            if (isFinite(saved.warp) && saved.warp >= 1) setWarp(saved.warp, "startup");
        }
    } catch (e) { }

    const q = new URLSearchParams(location.search);
    if (!restoredCamera && G.uiMode === "observe" && !q.has("focus") && !q.has("dist")) {
        setFocus("earth");
        G.gr = false;
    }
    initRelViewOverride(q);
    if (q.get("bh")) for (const s of q.get("bh").split(";")) {
        const [bx, by, brs] = s.split(":").map(Number);
        if (isFinite(bx) && isFinite(by) && brs > 0) addBlackHole(bx, by, brs);
    }
    if (q.get("vmul")) { const m = +q.get("vmul"); G.vx *= m; G.vy *= m; G.vz *= m; }
    if (q.get("z")) G.z = +q.get("z");
    if (q.get("vz")) G.vz = +q.get("vz");
    if (q.get("simt")) {
        const target = +q.get("simt");
        let guard = 0;
        while (G.t < target && !G.dead && !G.landed && guard++ < 4000) {
            advance(Math.min(21600, target - G.t), 0, 0, 0, 0);
            pushTrail(false); pushJourney();
        }
        computePrediction();
    }
    if (q.get("warp")) setWarp(+q.get("warp"), "startup");
    if (q.get("focus")) {
        const f = q.get("focus");
        if (await resolveCatalogGalaxies({ focus: f }, 4000)) G.focus = /^\d+$/.test(f) ? +f : f;
    }
    if (q.get("dist")) cam.dist = +q.get("dist");
    if (q.get("yaw")) cam.yaw = +q.get("yaw");
    if (q.get("pitch")) cam.pitch = +q.get("pitch");
    if (q.get("hidehelp")) hideHelp();
    if (q.get("probe")) setInterval(() => {
        const bhD = [];
        for (let i = 0; i < BH.n; i++) bhD.push(Math.round(Math.hypot(BH.x[i], BH.y[i])));
        document.getElementById("hint").textContent = "PROBE " + JSON.stringify({
            t: Math.round(G.t), rE: Math.round(Math.hypot(G.x, G.y, G.z)),
            z: +G.z.toFixed(4), vz: +G.vz.toFixed(6),
            v: +Math.hypot(G.vx, G.vy, G.vz).toFixed(4), dv: Math.round(G.dvUsed),
            dead: G.dead, bhRE: bhD, bhN: BH.n,
        });
    }, 400);
    return persistCamera;
}

function installCameraPersistence() {
    const saveCam = () => {
        if (scenarioPlaybackActive()) return; // Excursions must not become the next startup camera.
        try {
            localStorage.setItem("ap_cam", JSON.stringify({ dist: cam.dist, yaw: cam.yaw, pitch: cam.pitch, focus: G.focus, warp: G.warp, exploredSystem: serializeExploredSystem() }));
        } catch (e) { }
    };
    setInterval(saveCam, 2500);
    window.addEventListener("beforeunload", saveCam);
}

function observerHasStellarDetail() {
    // An independent free camera may approach a photosphere while its orbit
    // target stays light-years away. Detail follows the observer, not cam.dist.
    const x = camera.position.x / K, y = -camera.position.z / K, z = camera.position.y / K;
    const close = star => Math.hypot(star.x - x, star.y - y, (star.z || 0) - z) < LY_KM * .2;
    return ACTIVE_STARS.some(close) || foreignCameraStars().some(close);
}

function primeStartupBodyLod() {
    const cosmicView = cam.dist > LY_SCENE * .2 && !observerHasStellarDetail();
    const detailShed = renderQuality.mobile || G.warp > 600;
    const distantShipView = detailShed && G.focus === "ship" && cam.dist > 1000;
    if (!cosmicView && !distantShipView) return { cosmicView, detailShed, primed: false };
    earth.visible = false;
    clouds.visible = false;
    if (earthAtmo) earthAtmo.visible = false;
    moon.visible = false;
    sunCore.visible = false;
    sunCorona.visible = false;
    for (let i = 0; i < PL.length; i++) plSurfaces[i].visible = false;
    return { cosmicView, detailShed, primed: true };
}

// ============================ INIT ============================
const mapsT0 = perfStart();
const maps = await loadAllMaps();
perfEnd("startup.loadMaps", mapsT0);
const bodiesT0 = perfStart();
buildBodies(maps);
initSystemRender(scene);
// WP17 multi-frustum tiering (scene.js): sky dome / star sprites / galaxy
// backdrop are camera-attached, but their shell radii (sky ~4.0e6, skyStars
// ~5.9e6, galaxyBackdrop ~3.3e6 units) sit well inside TIER_SPLIT_UNITS
// (~1.89e8), i.e. near-tier scale, not "at infinity". Parenting them under
// `farTierGroup` was tried here but renderSceneTiered hides that whole group
// for the near pass (scene.js:renderSceneTiered) while their own radii get
// clipped out of the far pass's near plane, so they never drew in either
// pass -- an empty sky from anywhere inside the near tier (i.e. almost
// always). bodies.js already adds them straight to `scene`, which renders
// correctly in the near pass; leave them there.
perfEnd("startup.buildBodies", bodiesT0);
const starsT0 = perfStart();
buildStars();
perfEnd("startup.buildStars", starsT0);
const cosmicInitT0 = perfStart();
// initCosmicLayer/initTier1 just call `.add()` on whatever parent they're
// given (verified in cosmic.js/athygTier1.js — neither relies on Scene-only
// behavior), so handing them `farTierGroup` instead of `scene` buckets the
// entire cosmic layer (catalog/procedural galaxy clouds, Local Group) and
// the whole tier-1 streaming field into the far tier for free.
initCosmicLayer(farTierGroup);
addBackgroundHook(renderGalaxyVolume);
window.__volStatus = galaxyVolumeStats; // debug/testing handle
// Real stars (HYG catalog + curated destinations) at every camera distance,
// one shared photometry with tier 1, the Sun and the active stars.
initCatalogStars(scene);
// Procedural resolved stars (the model Galaxy's individual stars the catalogs
// don't hold), partitioned with the volumetric light by one resolve limit.
initResolvedField(scene, { seed: getSeed(), mobile: renderQuality.mobile });
window.__fieldStatus = resolvedFieldStatus; // debug/testing handle
// Every other galaxy (Local Group, Local Volume, 2MRS, the statistical
// universe beyond) and the Milky Way once it is small: one population, one
// shader (render/galaxyPopulationRender.js). Built in a worker at startup.
initGalaxyPopulation(farTierGroup);
window.__galaxyStatus = galaxyPopulationStatus; // debug/testing handle
// Tidal debris of the Milky Way - Andromeda merger (restricted N-body in a
// worker, started once the Local Group photometry is known).
initMergerTides(farTierGroup, galaxySharedUniforms());
window.__tidesStatus = mergerTidesStatus; // debug/testing handle
perfEnd("startup.initCosmicLayer", cosmicInitT0);
// Tier-1 AT-HYG streaming star layer (WP9/WP10): fetches its manifest and
// streams tiles over ~25 minutes, so it's fired without an `await` to avoid
// gating app startup on the network; self-gates on `?tier1=0`. frame() drives
// it every tick via updateTier1 below. Exposed for the live gate probe.
initTier1({ scene: farTierGroup }).catch(err => console.error("athygTier1: init failed:", err?.message || err));
window.__tier1Stats = tier1Stats; // debug/testing handle
const minorSwarms = generateSwarms(getSeed());
const minorRenderers = createMinorBodyRenderers({ scene, farTierGroup, swarms: minorSwarms });
const minorTailPairs = [
    createCometTailPair(scene),
    createCometTailPair(scene),
];
// hook the live instrument textures onto the cockpit MFD screens
mfdScreens.forEach((scr, i) => {
    scr.material.map = mfdTextures[i];
    scr.material.color.set(0xffffff);
    scr.material.needsUpdate = true;
});
const plPosArr = plGroups.map(g => g.position);
const clock = new THREE.Clock();
const riverInitT0 = perfStart();
initRiver();
window.addEventListener("ap:releaseflightinput", () => {
    if (thrustGain) thrustGain.gain.value = 0;
});
renderer.domElement.addEventListener("webglcontextrestored", () => {
    clock.getDelta();
    resetGalaxyVolumeHistory();
    resetRiverContext();
});
perfEnd("startup.initRiver", riverInitT0);
resetEphem();
resetShip();
renderObjectives();
pushTrail(true);
const predictionInitT0 = perfStart();
computePrediction();
perfEnd("startup.computePrediction", predictionInitT0);
const persistCamera = await applyStartupCameraState();
if (persistCamera) installCameraPersistence();

async function warmRendererStartup() {
    const t0 = PERF.enabled ? performance.now() : 0;
    try {
        applyCamera();
        const bodyWarmT0 = PERF.enabled ? performance.now() : 0;
        const warmLod = primeStartupBodyLod();
        if (PERF.enabled) markPerf("startup.primeBodyLod", performance.now() - bodyWarmT0, warmLod);
        const warmBloom = !bloomDisabled && (bloomForced || !renderQuality.mobile);
        if (!warmBloom) bloomPass.enabled = false;
        const sceneCompileT0 = PERF.enabled ? performance.now() : 0;
        if (skipSceneCompile) {
            if (PERF.enabled) markPerf("startup.compileScene", performance.now() - sceneCompileT0, { skipped: true });
        } else if (renderer.compileAsync) {
            const result = await withinStartupBudget(() => renderer.compileAsync(scene, camera));
            window.__startupStatus.compile = result.status;
            if (PERF.enabled) markPerf("startup.compileScene", performance.now() - sceneCompileT0, result);
            if (result.status !== 'ready') return;
        } else {
            // No synchronous fallback: a timer cannot interrupt a blocking
            // driver compile on this thread. First-use compilation is enough.
            window.__startupStatus.compile = 'unsupported';
            return;
        }
        const riverWarmT0 = PERF.enabled ? performance.now() : 0;
        const riverWarmed = warmRiverCompute();
        if (PERF.enabled) markPerf("startup.warmRiverCompute", performance.now() - riverWarmT0, { warmed: riverWarmed });
        const composerT0 = PERF.enabled ? performance.now() : 0;
        // EffectComposer fullscreen passes compile on first render; only warm it
        // when the first live frame is expected to use post-processing.
        const warmComposer = !!(bloomPass.enabled || lensingPass.enabled);
        if (warmComposer && composer) composer.render();
        else renderSceneTiered(renderer, scene, camera);
        if (PERF.enabled) markPerf("startup.warmComposer", performance.now() - composerT0, {
            composer: warmComposer,
            bloom: !!bloomPass.enabled,
            fastBloom: !!bloomPass.isFastBloomPass,
            lensing: !!lensingPass.enabled,
        });
    } catch (err) {
        console.warn("renderer warmup skipped", err);
    }
    if (PERF.enabled) markPerf("startup.warmRenderer", performance.now() - t0, {
        async: !!renderer.compileAsync,
        bloom: !!bloomPass.enabled,
        dpr: renderQuality.dpr,
        compile: !skipSceneCompile,
    });
}
// Mobile shader compilation happens on demand. Warming the entire universe
// before entry competes with touch handling and can stall Safari's GPU queue.
if (!skipSceneCompile) await warmRendererStartup();

let cockpitWarmupStarted = false;
let cockpitWarmed = false;
function warmCockpitRenderTarget(label = "startup.warmCockpitOffscreen") {
    const t0 = PERF.enabled ? performance.now() : 0;
    let rt = null;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    try {
        rt = new THREE.WebGLRenderTarget(96, 96, {
            depthBuffer: true,
            stencilBuffer: false,
            samples: 0,
        });
        renderer.setRenderTarget(rt);
        renderer.autoClear = true;
        renderer.clear(true, true, true);
        renderer.render(cockpitScene, cockpitCam);
    } catch (err) {
        console.warn("cockpit render warmup skipped", err);
    } finally {
        renderer.setRenderTarget(prevTarget);
        renderer.autoClear = prevAutoClear;
        rt?.dispose?.();
    }
    if (PERF.enabled) markPerf(label, performance.now() - t0);
}
function compileCockpitNow(label = "startup.compileCockpitFirstUse") {
    if (cockpitWarmed) return;
    cockpitWarmupStarted = true;
    const t0 = PERF.enabled ? performance.now() : 0;
    try {
        renderer.compile(cockpitScene, cockpitCam);
        cockpitWarmed = true;
    } catch (err) {
        console.warn("cockpit compile skipped", err);
    }
    if (PERF.enabled) markPerf(label, performance.now() - t0);
}
function scheduleCockpitWarmup(delayMs = 0) {
    if (cockpitWarmupStarted || cockpitWarmed) return;
    cockpitWarmupStarted = true;
    const start = async () => {
        const t0 = PERF.enabled ? performance.now() : 0;
        try {
            if (renderer.compileAsync) await renderer.compileAsync(cockpitScene, cockpitCam);
            else renderer.compile(cockpitScene, cockpitCam);
            const warmOi = orbitInfo();
            for (let i = 0; i < 3; i++) updateInstruments(warmOi, eph);
            updateCockpit(1 / 60, sunDirW, G.heading, 0, false,
                { AP: AP.mode !== "off", ALT: false, FUEL: false, WARP: G.warp > 600 }, 0);
            warmCockpitRenderTarget();
            cockpitWarmed = true;
        } catch (err) {
            console.warn("cockpit warmup skipped", err);
        }
        if (PERF.enabled) markPerf("startup.compileCockpitIdle", performance.now() - t0);
    };
    const queueIdle = () => {
        if (typeof requestIdleCallback === "function") requestIdleCallback(start, { timeout: 1200 });
        else setTimeout(start, 250);
    };
    if (delayMs > 0) setTimeout(queueIdle, delayMs);
    else queueIdle();
}

const BODY_NONE = -99, BODY_EARTH = -3, BODY_MOON = -2, BODY_SUN = -1;
let hoverBodyTarget = BODY_NONE, lockedBodyTarget = BODY_NONE, labelHoverTarget = BODY_NONE, labelPtr = null;
let bodyPredHiddenForPredictOff = true;
initInspectionPredictionHooks({clearBodyLock:unlockBodyPrediction});
const labelPtrPos = [0, 0];
function bodyScenePos(target) {
    return target === BODY_EARTH ? earthG.position : target === BODY_MOON ? moon.position : target === BODY_SUN ? sunCore.position : target >= 0 ? plGroups[target].position : null;
}
function bodyName(target) {
    const st = stellarTarget(target);
    return target === "earth" || target === BODY_EARTH ? "Earth" :
        target === "moon" || target === BODY_MOON ? "Moon" :
            target === "sun" || target === BODY_SUN ? "Sun" :
                st ? st.name :
                typeof target === "number" && target >= 0 ? PL[target].name : "";
}
function bodyKey(target) {
    return target === BODY_EARTH ? "earth" :
        target === BODY_MOON ? "moon" :
            target === BODY_SUN ? "sun" : target;
}
function isTargetDestroyed(target) { return isBodyDestroyed(bodyKey(target)); }
function lockBodyPrediction(target) {
    if (isTargetDestroyed(target)) return;
    const minTrackDist = target === BODY_EARTH ? R_EARTH * K * 80 : target === BODY_MOON ? R_MOON * K * 80 : target === BODY_SUN ? SUN_RADIUS * 12 : PL[target].R * K * 65;
    cam.dist = Math.max(cam.dist, minTrackDist);
    unlockBodyPrediction();
    lockedBodyTarget = target;
    bodyPredHiddenForPredictOff = !G.predict;
    if (G.predict) computeBodyPrediction(target, true);
}
function focusAndLockBody(target, focusValue) {
    const keepDist = cam.dist;
    setFocus(focusValue);
    cam.dist = Math.max(cam.dist, keepDist);
    lockBodyPrediction(target);
}
function toggleGravityPrediction(){
    const active=gravityPredictionActive(G.focus);useBoundedCoastPrediction(active?null:G.focus);G.predict=!active;
    const target=G.focus==='earth'?-3:G.focus==='moon'?-2:G.focus==='sun'?-1:typeof G.focus==='number'?G.focus:BODY_NONE;
    if(!G.predict){computePrediction();unlockBodyPrediction();return;}
    if(target!==BODY_NONE){computePrediction();lockedBodyTarget=target;bodyPredHiddenForPredictOff=false;computeBodyPrediction(target,true);}
    else {unlockBodyPrediction();computePrediction();}
}
function unlockBodyPrediction() {
    lockedBodyTarget = BODY_NONE;
    bodyPredHiddenForPredictOff = true;
    clearBodyPrediction();
}
function bodyPhys(target) {
    const key = bodyKey(target);
    if (key === "earth") return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mu: MU_E, R: R_EARTH };
    if (key === "moon") return { x: eph.moonX, y: eph.moonY, z: 0, vx: eph.moonVx, vy: eph.moonVy, vz: 0, mu: MU_M, R: R_MOON };
    if (key === "sun") return { x: eph.sunX, y: eph.sunY, z: 0, vx: eph.sunVx, vy: eph.sunVy, vz: 0, mu: MU_S, R: R_SUN };
    if (typeof key === "number") return { x: eph.plX[key], y: eph.plY[key], z: 0, vx: eph.plVx[key], vy: eph.plVy[key], vz: 0, mu: PL[key].mu, R: PL[key].R };
    return null;
}
function markBodyDestroyed(target, reason, refocus = true, ghost = true) {
    const key = bodyKey(target);
    if (isBodyDestroyed(key)) return "";
    // the news that the mass is gone expands outward at c; far regions keep
    // feeling the old field until the front reaches them
    const phys = ghost ? bodyPhys(target) : null;
    destroyBody(key);
    if (phys) addGhost(phys.x, phys.y, phys.z, phys.vx, phys.vy, phys.vz, phys.mu, phys.R, G.t);
    const name = bodyName(target);
    if (lockedBodyTarget !== BODY_NONE && bodyKey(lockedBodyTarget) === key) unlockBodyPrediction();
    if (G.landed && ((key === "earth" && G.landed.body === "earth") ||
        (key === "moon" && G.landed.body === "moon") ||
        (typeof key === "number" && G.landed.body === "planet" && G.landed.i === key))) {
        G.landed = null;
        die("Surface body destroyed: " + name + " · " + reason, true);
    }
    if (refocus && ((G.focus === "earth" && key === "earth") || (G.focus === "moon" && key === "moon") ||
        (G.focus === "sun" && key === "sun") || (typeof G.focus === "number" && G.focus === key))) {
        setTimeout(() => focusNearestSurvivor(), 0);
    }
    return name;
}
const _focusOrigin = new THREE.Vector3(), _focusPos = new THREE.Vector3();
const _bhFocusPos = new THREE.Vector3(), _bhLabelPos = new THREE.Vector3();
const _starFocusPos = new THREE.Vector3(), _starLabelPos = new THREE.Vector3();
const _moonOff = { x: 0, y: 0 };
const bhFocusValue = i => "bh:" + i;
const starFocusValue = i => "star:" + i;
function bhScenePos(i, out = _bhFocusPos) {
    return out.set((eph.earthX + BH.x[i]) * K, BH.z[i] * K, -(eph.earthY + BH.y[i]) * K);
}
function starScenePos(i, out = _starFocusPos) {
    return out.set(STARS[i].x * K, (STARS[i].z || 0) * K, -STARS[i].y * K);
}
function activeStarScenePos(star, out = _starFocusPos) {
    return out.set(star.x * K, (star.z || 0) * K, -star.y * K);
}
function nebulaFocusIndex(focus) {
    const m = typeof focus === "string" && focus.match(/^neb:(\d+)$/);
    return m ? Number(m[1]) : -1;
}
function isBHTarget(target) { return blackHoleFocusIndex(target) >= 0; }
function isNebulaTarget(target) { return nebulaFocusIndex(target) >= 0; }
function targetBHIndex(target) { return blackHoleFocusIndex(target); }
function isStarTarget(target) { return starFocusIndex(target) >= 0; }
function targetStarIndex(target) { return starFocusIndex(target); }
function isDynamicStarTarget(target) { return !!(proceduralFocusId(target) || hygCatalogFocusId(target) || activeStarForFocus(target)?.formedStar); }
function stellarTarget(target) {
    const si = targetStarIndex(target);
    if (si >= 0 && si < STARS.length) return STARS[si];
    return activeStarForFocus(target);
}
function stellarScenePos(target, out = _starFocusPos) {
    const si = targetStarIndex(target);
    if (si >= 0 && si < STARS.length) return starScenePos(si, out);
    const st = activeStarForFocus(target);
    return st ? activeStarScenePos(st, out) : null;
}
function velocityForTarget(target, out) {
    if (isBHTarget(target)) {
        const bi = targetBHIndex(target);
        out.vx = eph.earthVx + BH.vx[bi];
        out.vy = eph.earthVy + BH.vy[bi];
    } else if (stellarTarget(target)) {
        const star=stellarTarget(target);
        out.vx = star.formedStar || star.galaxyId ? star.vx || 0 : 0;
        out.vy = star.formedStar || star.galaxyId ? star.vy || 0 : 0;
    } else hoverVelocity(target, out);
    return out;
}
// smooth fly-in: keep the focus glide, but animate the zoom distance toward the
// framing distance setFocus() chose, so picking a body approaches it instead of
// snapping. Used by taps and the navigator.
function reaimForeignTarget(focus, goal) {
    const star = activeStarForFocus(focus);
    const moon = planetMoonFocusIndex(focus), planet = moon?.planetIndex ?? planetFocusIndex(focus);
    const system = planet >= 0 ? getExploredSystem(focus, null, G.t) : null;
    const anchor = star?.galaxyId
        ? { origin: new THREE.Vector3(star.x * K, star.z * K, -star.y * K), offset: new THREE.Vector3() }
        : systemAnchor(system, planet, moon?.moonIndex, G.t);
    if (!anchor) return false;
    aimExplorationCamera(cam, camera, anchor, goal);
    return true;
}
function flyFocus(fv) {
    if (typeof fv === "string" && fv.startsWith("galaxy:")) {
        if (approachGalaxy(fv.slice(7))) unlockBodyPrediction();
        return;
    }
    const from = cam.dist;
    setFocus(fv);
    unlockBodyPrediction();
    const to = cam.dist;
    if (reaimForeignTarget(fv, to)) return;
    cam.dist = from;
    cam.distTarget = to;
}
function focusTarget(target, approach = false) {
    const from = cam.dist;
    if (isBHTarget(target)) focusBlackHole(targetBHIndex(target));
    else if (isNebulaTarget(target)) { setFocus(target); unlockBodyPrediction(); }
    else if (moonFocusIndex(target) >= 0) { setFocus(target); unlockBodyPrediction(); }
    else if (stellarTarget(target)) { setFocus(target); unlockBodyPrediction(); }
    else if (approach) { setFocus(target === BODY_EARTH ? "earth" : target === BODY_MOON ? "moon" : target === BODY_SUN ? "sun" : target); unlockBodyPrediction(); }
    else focusAndLockBody(target, target === BODY_EARTH ? "earth" : target === BODY_MOON ? "moon" : target === BODY_SUN ? "sun" : target);
    const to = cam.dist;
    if (reaimForeignTarget(G.focus, to)) return;
    if (to !== from) { cam.dist = from; cam.distTarget = to; }
}
function focusNearestSurvivor() {
    const sx = (eph.earthX + G.x) * K, sy = G.z * K, sz = -(eph.earthY + G.y) * K;
    _focusOrigin.set(sx, sy, sz);
    let bestName = "", bestTarget = BODY_NONE, bestFocus = BODY_NONE, bestBH = -1, bestD = Infinity;
    const scanBody = (target, focus, pos) => {
        if (isTargetDestroyed(target)) return;
        const d = pos.distanceTo(_focusOrigin);
        if (d < bestD) { bestD = d; bestName = bodyName(target); bestTarget = target; bestFocus = focus; bestBH = -1; }
    };
    scanBody(BODY_EARTH, "earth", earthG.position);
    scanBody(BODY_MOON, "moon", moon.position);
    scanBody(BODY_SUN, "sun", sunCore.position);
    for (let i = 0; i < PL.length; i++) scanBody(i, i, plGroups[i].position);
    for (let i = 0; i < BH.n; i++) {
        bhScenePos(i, _focusPos);
        const d = _focusPos.distanceTo(_focusOrigin);
        if (d < bestD) { bestD = d; bestName = "Black hole"; bestBH = i; }
    }
    if (bestD === Infinity) return null;
    if (bestBH >= 0) focusBlackHole(bestBH);
    else focusAndLockBody(bestTarget, bestFocus);
    return bestName;
}
function focusBlackHole(i) {
    if (i < 0 || i >= BH.n) return;
    G.focus = bhFocusValue(i);
    cam.tgt.copy(bhScenePos(i));
    // keep the player's zoom level; only push out far enough to stay outside
    // the hole (clamping the distance down reset the view scale on every
    // absorption/disruption event)
    cam.dist = Math.max(cam.dist, Math.max(80, BH.rs[i] * K * 12));
    unlockBodyPrediction();
}
function enterObserverMode() {
    if (!G.dead || G.observerMode) return;
    G.observerMode = true;
    hideBanner();
    const name = focusNearestSurvivor();
    toast("Observer mode" + (name ? " · watching " + name : "") + " · R rebuilds the ship");
}
function bindBodyLabel(el, target, onClick) {
    el.onclick = onClick;
    const setLabelPointer = e => {
        labelHoverTarget = target;
        labelPtrPos[0] = e.clientX;
        labelPtrPos[1] = e.clientY;
        labelPtr = labelPtrPos;
    };
    el.addEventListener("pointerenter", setLabelPointer);
    el.addEventListener("pointermove", setLabelPointer);
    el.addEventListener("pointerleave", () => { if (labelHoverTarget === target) { labelHoverTarget = BODY_NONE; labelPtr = null; } });
}

// label click → camera focus + body prediction lock
bindBodyLabel(lblE, BODY_EARTH, () => focusAndLockBody(BODY_EARTH, "earth"));
bindBodyLabel(lblM, BODY_MOON, () => focusAndLockBody(BODY_MOON, "moon"));
bindBodyLabel(lblS, BODY_SUN, () => focusAndLockBody(BODY_SUN, "sun"));
lblO.onclick = () => { setFocus("ship"); unlockBodyPrediction(); };
plLabels.forEach((sp, i) => { bindBodyLabel(sp, i, () => focusAndLockBody(i, i)); });
moonLabels.forEach((sp, i) => { sp.onclick = () => flyFocus(moonFocusValue(i)); });
const bhLabels = Array.from({ length: BH_MAX }, (_, i) => {
    const el = document.createElement("span");
    el.className = "lbl bhLbl";
    el.style.color = "#c9b6ff";
    el.textContent = "BH " + (i + 1);
    document.getElementById("root").appendChild(el);
    bindBodyLabel(el, bhFocusValue(i), () => focusBlackHole(i));
    return el;
});
const starLabels = [];
let starLabelsVisible = false;
function ensureStarLabel(i) {
    if (starLabels[i]) return starLabels[i];
    const star = STARS[i];
    if (!star) return null;
    const el = document.createElement("span");
    el.className = "lbl starLbl";
    el.style.color = "#" + star.color.toString(16).padStart(6, "0");
    el.textContent = star.name;
    document.getElementById("root").appendChild(el);
    bindBodyLabel(el, starFocusValue(i), () => { setFocus(starFocusValue(i)); unlockBodyPrediction(); });
    starLabels[i] = el;
    return el;
}
function hideStarLabels() {
    if (!starLabelsVisible) return;
    for (let i = 0; i < starLabels.length; i++) if (starLabels[i]) hideLabel(starLabels[i]);
    starLabelsVisible = false;
}
// Star labels persist through the cosmic-mode transition (the old code hid
// them wholesale in the cosmicView branch, causing the orphaned glyph cliff at
// 1.89e9): full to 40 ly, faded out by 140 ly, where the named-star sprites
// stop reading as markers and become ordinary star-field content.
// WP-L2 declutter: each cadence tick walks ALL named stars (81 at boot, hard
// cap 209 with runtime promotions — a full pass costs less than one sprite
// blit) in a static nearest-first order, and each visible label claims a
// 72 px screen bin, blocking ±2 bins sideways / ±1 vertically (name tags are
// wide, not tall). The static order means the same star wins its bin every
// frame — no round-robin flicker. Past 1 ly at most STAR_LABEL_MAX labels
// survive; the navigator stays the find-anything tool, and the focused star
// is placed first so it never loses the cap lottery.
const STAR_BIN_PX = 72;
const STAR_LABEL_MAX = 14;
const starBins = new Set();
const _starBinP = [0, 0];
let starOrder = [];
function starOrderSorted() {
    if (starOrder.length !== STARS.length) {
        starOrder = STARS.map((_, i) => i).sort((a, b) =>
            (STARS[a].dLy - STARS[b].dLy) ||
            (STARS[a].name < STARS[b].name ? -1 : STARS[a].name > STARS[b].name ? 1 : 0));
    }
    return starOrder;
}
function claimStarBin(x, y) {
    const bx = Math.floor(x / STAR_BIN_PX), by = Math.floor(y / STAR_BIN_PX);
    for (let dx = -2; dx <= 2; dx++)
        for (let dy = -1; dy <= 1; dy++)
            if (starBins.has((bx + dx) * 4096 + by + dy)) return false;
    starBins.add(bx * 4096 + by);
    return true;
}
let starLabelsFarClass = false;
function updateStarLabels(w, h) {
    const focusStar = targetStarIndex(G.focus);
    const activeStarFocus = focusStar >= 0 && focusStar < STARS.length;
    const starLabelFade = 1 - smooth01(LY_SCENE * 40, LY_SCENE * 140, cam.dist);
    const showStarLabels = !renderQuality.mobile && starLabelFade > 0.05 &&
        (cam.dist > LY_SCENE * .001 || activeStarFocus);
    const farLabels = cam.dist > LY_SCENE;
    if (starLabelsFarClass !== farLabels) {
        document.body.classList.toggle("star-labels-far", farLabels);
        starLabelsFarClass = farLabels;
    }
    if (!showStarLabels) { hideStarLabels(); return { showStarLabels, starLabelsDue: false, starLabelBatch: 0 }; }
    const starLabelsDue = !starLabelsVisible || frameNo % starLabelCadence() === 0;
    let starLabelBatch = 0;
    if (starLabelsDue) {
        // Cosmic frames skip the near-field renderer. Refresh named markers
        // only while labels are requested, at their existing bounded cadence.
        if (cam.dist > LY_SCENE * .2) updateStars(camera, 0);
        // names step back to half strength across the 0.2 -> 1 ly transition
        // so at interstellar zoom text sits below the star dots it names
        const dim = 1 - .5 * smooth01(LY_SCENE * .2, LY_SCENE, cam.dist);
        const maxLabels = farLabels ? STAR_LABEL_MAX : Infinity;
        starBins.clear();
        const tryPlace = i => {
            const star = STARS[i];
            // companion components (ALPHA CEN B, GUNIIBUU B...) overprint their
            // primary at survey zoom and made the pair's label appear to rename
            // itself; past 3e8 (sub-~15 px separation) only the primary labels.
            // Built-in companions carry a `companion` field; runtime-promoted
            // binary components (GUNIIBUU B) only carry the " B" name suffix.
            if ((star.companion || / B$/.test(star.name)) && cam.dist > 3e8) return false;
            const pos = starScenePos(i, _starLabelPos);
            if (!observerLabelAllowed(camera.position.distanceTo(pos) / K, "stellar", activeStarFocus && i === focusStar)) return false;
            const p = projectTo(pos, w, h, _starBinP);
            if (!p || p[0] < 0 || p[0] > w || p[1] < 0 || p[1] > h) return false;
            const op = activeStarFocus && i === focusStar ? starLabelFade * dim
                : Math.min(starLabelFade * dim, starVisualAlpha(star));
            if (op < .02) return false;
            // Invisible candidates must not reserve space ahead of visible ones.
            if (starLabelBatch >= maxLabels || !claimStarBin(p[0], p[1])) return false;
            const el = ensureStarLabel(i);
            if (!el) return false;
            put(el, pos, -8, w, h, op >= 1 ? "1" : (Math.floor(op * 100) / 100).toFixed(2));
            starLabelBatch++;
            return true;
        };
        if (activeStarFocus && !tryPlace(focusStar) && starLabels[focusStar]) hideLabel(starLabels[focusStar]);
        const order = starOrderSorted();
        for (let n = 0; n < order.length; n++) {
            const i = order[n];
            if (activeStarFocus && i === focusStar) continue;
            if (!tryPlace(i) && starLabels[i]) hideLabel(starLabels[i]);
        }
        starLabelsVisible = true;
    }
    return { showStarLabels, starLabelsDue, starLabelBatch };
}
// Near-field label declutter: labels claim screen slots in priority order
// (EARTH > SUN > MOON > planets > SHIP > moons > holes). Compare the
// actual text position, including its offset. Ship callouts can try another
// offset so a co-located hull never erases Earth from an overview.
const labelSlots = [];
const _slotP = [0, 0];
function putUnlessCrowded(el, v3, dy, w, h) {
    if (!observerLabelAllowed(camera.position.distanceTo(v3) / K)) { hideLabel(el); return false; }
    const p = projectTo(v3, w, h, _slotP);
    if (!p) { hideLabel(el); return false; }
    const sx = p[0] + 10, sy = p[1] + dy;
    if (sy < 2 || sy > h - 18) { hideLabel(el); return false; }
    for (let k = 0; k < labelSlots.length; k += 2) {
        const dx = sx - labelSlots[k], dyy = sy - labelSlots[k + 1];
        if (dx * dx + dyy * dyy < 26 * 26) { hideLabel(el); return false; }
    }
    labelSlots.push(sx, sy);
    put(el, v3, dy, w, h);
    return true;
}
function starLabelCadence() {
    if (renderQuality.mobile) return 8;
    return G.warp > 600 ? 6 : G.warp > 60 ? 3 : 2;
}
catalogSearchHooks = {
    toast,
    getActiveOrigin() {
        return { wx: eph.earthX + G.x, wy: eph.earthY + G.y, wz: G.z, focus: G.focus };
    },
    onPromote(i, star, existing, reason = "promote") {
        addStarVisual(star);
        ensureStarLabel(i);
        if (reason === "restore") return;
        setFocus(starFocusValue(i));
        unlockBodyPrediction();
        computePrediction();
        toast((existing ? "HYG destination focused · " : "HYG destination promoted · ") + star.name + " · " + star.dLy.toFixed(2) + " ly");
    },
    onFocusCatalog(index, star) {
        addStarVisual(star);
        setFocus(hygCatalogFocusValue(index));
        unlockBodyPrediction();
        computePrediction();
        toast("HYG destination focused · " + star.name + " · " + star.dLy.toFixed(2) + " ly");
    },
    onFocusActive(focus, star, row) {
        addStarVisual(star);
        setFocus(focus);
        unlockBodyPrediction();
        computePrediction();
        toast(row.source + " focused · " + star.name + " · " + (row.dKm / LY_KM).toFixed(2) + " ly");
    },
};
const initialHygQuery = new URLSearchParams(location.search).get("hyg");
if (initialHygQuery) {
    const openInitialHyg = () => ensureCatalogSearch().catch(err => toast(err?.message || String(err)));
    if (window.requestIdleCallback) window.requestIdleCallback(openInitialHyg, { timeout: 900 });
    else setTimeout(openInitialHyg, 0);
}

let pickDown = null;
const pickProject = [0, 0], hoverProject = [0, 0];
const _pickProbePos = new THREE.Vector3(), _hoverProbePos = new THREE.Vector3(), _hoverBestPos = new THREE.Vector3();
function targetPickRadius(target, pos) {
    const d = camera.position.distanceTo(pos);
    if (isBHTarget(target)) return Math.max(24, Math.min(64, BH.rs[targetBHIndex(target)] * K / Math.max(1e-9, d) * 1200 + 30));
    if (stellarTarget(target)) return 22;
    const r = target === BODY_EARTH ? R_EARTH * K : target === BODY_MOON ? R_MOON * K : target === BODY_SUN ? SUN_RADIUS : PL[target].R * K;
    return Math.max(target === BODY_SUN ? 52 : 24, Math.min(target === BODY_SUN ? 92 : 54, r / Math.max(1e-9, d) * 1500 + 18));
}
function screenDistance(pos, x, y, w, h, out, kind = "local") {
    // At galaxy distances perspective division alone can put a star behind
    // the eye on top of a visible disk. Match the guide's observer reach
    // and test the forward half-space before the lossy NDC depth check.
    if (G.uiMode === "observe") {
        if (!observerLabelAllowed(camera.position.distanceTo(pos) / K, kind)) return Infinity;
        const e = camera.matrixWorld.elements, c = camera.position;
        if ((pos.x - c.x) * e[8] + (pos.y - c.y) * e[9] + (pos.z - c.z) * e[10] >= 0) return Infinity;
    }
    const pr = projectTo(pos, w, h, out);
    return pr ? Math.hypot(pr[0] - x, pr[1] - y) : Infinity;
}
function starPickRadius() { return 22; }
function pickSceneTarget(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    const w = rect.width || 1, h = rect.height || 1;
    let best = BODY_NONE, bestD = Infinity;
    let d;
    if (!WORLD.earthDestroyed) {
        d = screenDistance(earthG.position, x, y, w, h, pickProject);
        if (d < targetPickRadius(BODY_EARTH, earthG.position) && d < bestD) { best = BODY_EARTH; bestD = d; }
    }
    if (!WORLD.sunDestroyed) {
        d = screenDistance(sunCore.position, x, y, w, h, pickProject, "stellar");
        if (d < targetPickRadius(BODY_SUN, sunCore.position) && d < bestD) { best = BODY_SUN; bestD = d; }
    }
    if (!WORLD.moonDestroyed) {
        d = screenDistance(moon.position, x, y, w, h, pickProject);
        if (d < targetPickRadius(BODY_MOON, moon.position) && d < bestD) { best = BODY_MOON; bestD = d; }
    }
    for (let i = 0; i < PL.length; i++) if (!WORLD.plDestroyed[i]) {
        const pos = plGroups[i].position;
        d = screenDistance(pos, x, y, w, h, pickProject);
        if (d < targetPickRadius(i, pos) && d < bestD) { best = i; bestD = d; }
    }
    for (let i = 0; i < MOONS.length; i++) {
        if (WORLD.plDestroyed[MOONS[i].p] || !moonGroups[i].visible) continue;
        const pos = moonGroups[i].position;
        d = screenDistance(pos, x, y, w, h, pickProject);
        const rad = Math.max(renderQuality.mobile ? 22 : 14, Math.min(46, MOONS[i].R * K / Math.max(1e-9, camera.position.distanceTo(pos)) * 1500 + 12));
        if (d < rad && d < bestD) { best = moonFocusValue(i); bestD = d; }
    }
    for (let i = 0; i < BH.n; i++) {
        const pos = bhScenePos(i, _pickProbePos);
        const target = bhFocusValue(i);
        d = screenDistance(pos, x, y, w, h, pickProject, "stellar");
        if (d < targetPickRadius(target, pos) && d < bestD) { best = target; bestD = d; }
    }
    if (cam.dist > LY_SCENE * .001) {
        for (let i = 0; i < STARS.length; i++) {
            d = screenDistance(starScenePos(i, _pickProbePos), x, y, w, h, pickProject, "stellar");
            if (d < starPickRadius() && d < bestD) { best = starFocusValue(i); bestD = d; }
        }
        for (const star of [...ACTIVE_STARS, ...foreignCameraStars()]) if (star.procedural || star.activeCatalog || star.formedStar) {
            d = screenDistance(activeStarScenePos(star, _pickProbePos), x, y, w, h, pickProject, "stellar");
            if (d < starPickRadius() && d < bestD) { best = activeStarFocusValue(star); bestD = d; }
        }
    }
    return best;
}
renderer.domElement.addEventListener("pointerdown", e => {
    // The second contact cancels the entire tap, even if either finger
    // moves less than the click threshold before release.
    pickDown = e.button === 0 && ownsSinglePointer(e.pointerId)
        ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null;
});
renderer.domElement.addEventListener("pointerup", e => {
    if (!pickDown || pickDown.id !== e.pointerId || !ownsSinglePointer(e.pointerId) || e.button !== 0 || G.cabin) {
        pickDown = null;
        return;
    }
    const moved = Math.hypot(e.clientX - pickDown.x, e.clientY - pickDown.y);
    const shortClick = moved < 7 && performance.now() - pickDown.t < 420;
    pickDown = null;
    if (!shortClick) return;
    const target = pickSceneTarget(e.clientX, e.clientY);
    if (target !== BODY_NONE) focusTarget(target, renderQuality.mobile);
    else if (G.uiMode === "observe" && cam.dist > LY_SCENE * .2) {
        const rect = renderer.domElement.getBoundingClientRect();
        const id = pickGalaxy(camera, e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
        if (id) flyFocus("galaxy:" + id);
    }
});

function contactBody(target, name, R, mu) {
    return { target, name, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, R, mu, rho: mu / Math.max(1, R * R * R), rocheMax: R * 60 };
}
const CONTACT_SOURCES = [
    contactBody("earth", "Earth", R_EARTH, MU_E),
    contactBody("moon", "Moon", R_MOON, MU_M),
    contactBody("sun", "Sun", R_SUN, MU_S),
    ...PL.map((p, i) => contactBody(i, p.name, p.R, p.mu)),
];
const CONTACT_BODIES = new Array(CONTACT_SOURCES.length);
const CONTACT_RESULT = { kind: "none", dKm: 0, relKmS: 0, rocheKm: 0, escKmS: 0 };
function setContactBody(slot, x, y, z, vx, vy, vz) {
    slot.x = x; slot.y = y; slot.z = z;
    slot.vx = vx; slot.vy = vy; slot.vz = vz;
    return slot;
}
function bodyContactList() {
    let n = 0;
    if (!WORLD.earthDestroyed) CONTACT_BODIES[n++] = setContactBody(CONTACT_SOURCES[0], 0, 0, 0, 0, 0, 0);
    if (!WORLD.moonDestroyed) CONTACT_BODIES[n++] = setContactBody(CONTACT_SOURCES[1], eph.moonX, eph.moonY, eph.moonZ, eph.moonVx, eph.moonVy, eph.moonVz);
    if (!WORLD.sunDestroyed) CONTACT_BODIES[n++] = setContactBody(CONTACT_SOURCES[2], eph.sunX, eph.sunY, eph.sunZ, eph.sunVx, eph.sunVy, eph.sunVz);
    for (let i = 0; i < PL.length; i++) {
        if (WORLD.plDestroyed[i]) continue;
        const src = CONTACT_SOURCES[3 + i];
        CONTACT_BODIES[n++] = setContactBody(src, eph.plX[i], eph.plY[i], eph.plZ[i], eph.plVx[i], eph.plVy[i], eph.plVz[i]);
    }
    return n;
}
function checkBodyContacts() {
    const count = bodyContactList();
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
        const a = CONTACT_BODIES[i], b = CONTACT_BODIES[j];
        const big = a.mu >= b.mu ? a : b;
        const small = big === a ? b : a;
        const contact = classifyContact(a, b, CONTACT_RESULT);
        if (contact.kind === "impact" || contact.kind === "impact-both") {
            const smallName = markBodyDestroyed(small.target, "impact with " + big.name);
            if (smallName) {
                const label = smallName + " destroyed by impact with " + big.name + " · " + contact.relKmS.toFixed(2) + " km/s";
                toast(label);
                noteEvent(label);
            }
            if (contact.kind === "impact-both") {
                const bigName = markBodyDestroyed(big.target, "high-energy impact with " + small.name);
                if (bigName) {
                    const label = bigName + " destroyed by high-energy impact · " + contact.relKmS.toFixed(2) + " km/s";
                    toast(label);
                    noteEvent(label);
                }
            }
            return;
        }
        if (contact.kind === "roche") {
            const smallName = markBodyDestroyed(small.target, "tidal disruption near " + big.name);
            if (smallName) {
                const label = smallName + " torn apart near " + big.name + " · Roche " + fmtKm(contact.rocheKm);
                toast(label);
                noteEvent(label);
            }
            return;
        }
    }
}

// ---- hover: body velocity readout + direction arrow ----
const hoverTipEl = document.getElementById("hoverTip");
const flModeEl = document.getElementById("flMode");
const fSystem = document.getElementById("fSystem");
const navReadEl = document.getElementById("navRead");
initAttitude(document.getElementById("attCanvas"));
const cabinHudEl = document.getElementById("cabinHud");
const hovLinePos = new Float32Array(6);
const hovLineGeom = new THREE.BufferGeometry();
const hovLineAttr = new THREE.BufferAttribute(hovLinePos, 3);
hovLineAttr.setUsage(THREE.DynamicDrawUsage);
hovLineGeom.setAttribute("position", hovLineAttr);
const hovLine = new THREE.Line(hovLineGeom, new THREE.LineBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: .9, depthTest: false }));
hovLine.frustumCulled = false; hovLine.renderOrder = 6; hovLine.visible = false;
const hovCone = new THREE.Mesh(new THREE.ConeGeometry(1, 2.6, 10), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: .9, depthTest: false }));
hovCone.frustumCulled = false; hovCone.renderOrder = 6; hovCone.visible = false;
scene.add(hovLine, hovCone);
const focusVelPos = new Float32Array(6);
const focusVelGeom = new THREE.BufferGeometry();
const focusVelAttr = new THREE.BufferAttribute(focusVelPos, 3);
focusVelAttr.setUsage(THREE.DynamicDrawUsage);
focusVelGeom.setAttribute("position", focusVelAttr);
const focusVelLine = new THREE.Line(focusVelGeom, new THREE.LineBasicMaterial({ color: 0xffc778, transparent: true, opacity: .86, depthTest: false }));
focusVelLine.frustumCulled = false; focusVelLine.renderOrder = 6; focusVelLine.visible = false;
const focusVelCone = new THREE.Mesh(new THREE.ConeGeometry(1, 2.6, 12), new THREE.MeshBasicMaterial({ color: 0xffc778, transparent: true, opacity: .9, depthTest: false }));
focusVelCone.frustumCulled = false; focusVelCone.renderOrder = 6; focusVelCone.visible = false;
scene.add(focusVelLine, focusVelCone);
// WP17 multi-frustum tiering: these are always ship/cockpit-scale content
// (never meaningfully at galactic distance) but opt out of frustum culling
// to survive camera-relative repositioning, so without this they'd cost one
// wasted (fully clipped, invisible) draw call in the far pass every frame.
// River visuals register themselves; prediction trails still pay one
// clipped extra draw because this module does not own those objects.
registerNearTierOnly(
    shipG, dot, flame, plasma, exhaust, explosion, xpFlash,
    arrow, flowArrow, darkEnergyArrow, haloArrow, tipV, tipF, tipDE, tipHalo,
    hovLine, hovCone, focusVelLine, focusVelCone,
);
const _hv = { vx: 0, vy: 0 };
const _planetWorld = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
const upHover = new THREE.Vector3(0, 1, 0);
const hovDir = new THREE.Vector3();
const focusVel = { vx: 0, vy: 0 };
const focusVelDir = new THREE.Vector3();
// candidates: negative indices are Earth/Moon/Sun; 0..6 are planets
function hoverVelocity(idx, out) {
    if (idx === BODY_EARTH) { out.vx = eph.earthVx; out.vy = eph.earthVy; }
    else if (idx === BODY_SUN) { sunVel(out); out.vx += eph.earthVx; out.vy += eph.earthVy; }
    else if (idx === BODY_MOON) { moonState(G.t, _m); out.vx = eph.earthVx + _m.vmx; out.vy = eph.earthVy + _m.vmy; }
    else { planetVel(idx, G.t, out); out.vx += eph.earthVx; out.vy += eph.earthVy; }
    return out;
}
// A velocity arrow keeps a constant on-screen length, so it says something
// only while it is not much longer than the radius of the path its body moves
// along: faded out as it grows from 2.5x to 10x that radius (at solar-system
// scale an arrow of tens of AU stood over Earth's 1 AU orbit). Paths (km): a
// planet's orbit, the Earth's, the Moon's and a hole's distance from the Sun,
// the Sun's reflex orbit about the barycentre (~1 solar radius).
function velocityGuideFade(target, lenU) {
    let pathKm = R_SUN;
    if (isBHTarget(target)) {
        const bi = targetBHIndex(target);
        pathKm = Math.hypot(BH.x[bi] - eph.sunX, BH.y[bi] - eph.sunY, BH.z[bi] - (eph.sunZ || 0));
    } else if (target === BODY_EARTH || target === BODY_MOON) pathKm = Math.hypot(eph.sunX, eph.sunY, eph.sunZ || 0);
    else if (target >= 0 && target < PL.length) pathKm = PL[target].a;
    return smooth01(.1, .4, pathKm * K / Math.max(1e-9, lenU));
}
function updateHover(w, h) {
    let best = BODY_NONE, bestD = 18, bestPos = null;
    const ptr = labelPtr || lastPtr;
    if (labelHoverTarget !== BODY_NONE && (isBHTarget(labelHoverTarget) ? targetBHIndex(labelHoverTarget) < BH.n :
        stellarTarget(labelHoverTarget) ? true : !isTargetDestroyed(labelHoverTarget))) {
        best = labelHoverTarget;
        bestPos = isBHTarget(best) ? bhScenePos(targetBHIndex(best), _bhFocusPos) :
            stellarTarget(best) ? stellarScenePos(best, _starFocusPos) : bodyScenePos(best);
    } else if (lastPtr) {
        let d;
        if (!WORLD.earthDestroyed) {
            d = screenDistance(earthG.position, lastPtr[0], lastPtr[1], w, h, hoverProject);
            if (d < bestD) { bestD = d; best = BODY_EARTH; bestPos = _hoverBestPos.copy(earthG.position); }
        }
        if (!WORLD.sunDestroyed) {
            d = screenDistance(sunCore.position, lastPtr[0], lastPtr[1], w, h, hoverProject, "stellar");
            if (d < bestD) { bestD = d; best = BODY_SUN; bestPos = _hoverBestPos.copy(sunCore.position); }
        }
        if (!WORLD.moonDestroyed) {
            d = screenDistance(moon.position, lastPtr[0], lastPtr[1], w, h, hoverProject);
            if (d < bestD) { bestD = d; best = BODY_MOON; bestPos = _hoverBestPos.copy(moon.position); }
        }
        for (let i = 0; i < PL.length; i++) if (!WORLD.plDestroyed[i]) {
            const pos = plGroups[i].position;
            d = screenDistance(pos, lastPtr[0], lastPtr[1], w, h, hoverProject);
            if (d < bestD) { bestD = d; best = i; bestPos = _hoverBestPos.copy(pos); }
        }
        for (let i = 0; i < BH.n; i++) {
            const pos = bhScenePos(i, _hoverProbePos);
            d = screenDistance(pos, lastPtr[0], lastPtr[1], w, h, hoverProject, "stellar");
            if (d < bestD) { bestD = d; best = bhFocusValue(i); bestPos = _hoverBestPos.copy(pos); }
        }
        if (cam.dist > LY_SCENE * .001) {
            for (let i = 0; i < STARS.length; i++) {
                const pos = starScenePos(i, _hoverProbePos);
                d = screenDistance(pos, lastPtr[0], lastPtr[1], w, h, hoverProject, "stellar");
                if (d < bestD) { bestD = d; best = starFocusValue(i); bestPos = _hoverBestPos.copy(pos); }
            }
            for (const star of [...ACTIVE_STARS, ...foreignCameraStars()]) if (star.procedural || star.activeCatalog || star.formedStar) {
                const pos = activeStarScenePos(star, _hoverProbePos);
                d = screenDistance(pos, lastPtr[0], lastPtr[1], w, h, hoverProject, "stellar");
                if (d < bestD) { bestD = d; best = activeStarFocusValue(star); bestPos = _hoverBestPos.copy(pos); }
            }
        }
    }
    if (best === BODY_NONE || !bestPos) {
        hoverBodyTarget = BODY_NONE;
        hoverTipEl.style.display = "none";
        hovLine.visible = false; hovCone.visible = false;
        return;
    }
    hoverBodyTarget = best;
    if (isBHTarget(best)) {
        const bi = targetBHIndex(best);
        _hv.vx = eph.earthVx + BH.vx[bi];
        _hv.vy = eph.earthVy + BH.vy[bi];
    } else if (stellarTarget(best)) {
        velocityForTarget(best, _hv);
    } else hoverVelocity(best, _hv);
    const v = Math.hypot(_hv.vx, _hv.vy);
    const st = stellarTarget(best);
    const name = isBHTarget(best) ? "BH " + (targetBHIndex(best) + 1) :
        st ? st.name :
        best === BODY_EARTH ? "EARTH" : best === BODY_SUN ? "SUN" : best === BODY_MOON ? "MOON" : PL[best].name;
    let txt = name + " — " + v.toFixed(2) + " km/s";
    if (best >= 0) txt += " · helio " + Math.hypot(_hv.vx - (eph.earthVx + eph.sunVx), _hv.vy - (eph.earthVy + eph.sunVy)).toFixed(2) + " km/s";
    if (st) txt += " · " + st.dLy.toFixed(2) + " ly";
    if (isBHTarget(best)) txt += " · r_s " + fmtKm(BH.rs[targetBHIndex(best)]);
    if (lockedBodyTarget === best) txt += " · LOCKED";
    if (G.focus === best) txt += " · FOCUS";
    hoverTipEl.textContent = txt;
    hoverTipEl.style.display = "block";
    hoverTipEl.style.left = (ptr[0] + 16) + "px";
    hoverTipEl.style.top = (ptr[1] + 12) + "px";
    // direction arrow: where the body is heading in this frame
    const dCam = camera.position.distanceTo(bestPos);
    const len = dCam * .15;
    const guide = velocityGuideFade(best, len);
    if (v < 1e-9 || guide < .03) {
        hovLine.visible = false; hovCone.visible = false;
        return;
    }
    hovLine.material.opacity = hovCone.material.opacity = .9 * guide;
    hovDir.set(_hv.vx, 0, -_hv.vy).normalize();
    hovLinePos[0] = bestPos.x; hovLinePos[1] = bestPos.y; hovLinePos[2] = bestPos.z;
    hovLinePos[3] = bestPos.x + hovDir.x * len; hovLinePos[4] = bestPos.y; hovLinePos[5] = bestPos.z + hovDir.z * len;
    hovLineAttr.needsUpdate = true;
    hovCone.position.set(hovLinePos[3], hovLinePos[4], hovLinePos[5]);
    hovCone.scale.setScalar(dCam * .006);
    hovCone.quaternion.setFromUnitVectors(upHover, hovDir);
    hovLine.visible = true; hovCone.visible = true;
}
function focusTargetValue() {
    const bi = blackHoleFocusIndex(G.focus);
    if (bi >= 0 && bi < BH.n) return G.focus;
    if (planetFocusIndex(G.focus) >= 0 || planetMoonFocusIndex(G.focus)) return G.focus;
    const si = starFocusIndex(G.focus);
    if (si >= 0 && si < STARS.length) return G.focus;
    if (activeStarForFocus(G.focus)) return G.focus;
    if (G.focus === "earth") return BODY_EARTH;
    if (G.focus === "moon") return BODY_MOON;
    if (G.focus === "sun") return BODY_SUN;
    if (typeof G.focus === "number" && G.focus >= 0 && G.focus < PL.length && !WORLD.plDestroyed[G.focus]) return G.focus;
    return BODY_NONE;
}
function updateFocusVelocityVector(alpha = 1) {
    const target = focusTargetValue();
    if (target === BODY_NONE || stellarTarget(target)) {
        focusVelLine.visible = false; focusVelCone.visible = false;
        return;
    }
    const pos = isBHTarget(target) ? bhScenePos(targetBHIndex(target), _bhFocusPos) : bodyScenePos(target);
    if (!pos) {
        focusVelLine.visible = false; focusVelCone.visible = false;
        return;
    }
    velocityForTarget(target, focusVel);
    const v = Math.hypot(focusVel.vx, focusVel.vy);
    const dCam = camera.position.distanceTo(pos);
    const len = Math.min(dCam * .48, Math.max(dCam * .13, dCam * .018 * v));
    alpha *= velocityGuideFade(target, len);
    if (v < 1e-9 || alpha <= .03) {
        focusVelLine.visible = false; focusVelCone.visible = false;
        return;
    }
    focusVelDir.set(focusVel.vx, 0, -focusVel.vy).normalize();
    focusVelPos[0] = pos.x; focusVelPos[1] = pos.y; focusVelPos[2] = pos.z;
    focusVelPos[3] = pos.x + focusVelDir.x * len; focusVelPos[4] = pos.y; focusVelPos[5] = pos.z + focusVelDir.z * len;
    focusVelAttr.needsUpdate = true;
    focusVelCone.position.set(focusVelPos[3], focusVelPos[4], focusVelPos[5]);
    focusVelCone.scale.setScalar(dCam * .009);
    focusVelCone.quaternion.setFromUnitVectors(upHover, focusVelDir);
    focusVelLine.material.opacity = .74 * alpha;
    focusVelCone.material.opacity = .88 * alpha;
    focusVelLine.visible = alpha > .03; focusVelCone.visible = alpha > .03;
}

// ============================ MAIN LOOP ============================
const earthV = new THREE.Vector3(), moonV = new THREE.Vector3(), velV = new THREE.Vector3(), upV = new THREE.Vector3(0, 1, 0), dirV = new THREE.Vector3();
const _moonRingN = new THREE.Vector3();
const moonBeacon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: dotTexture("rgba(220,230,245,1)", "rgba(150,170,200,0)"),
    color: 0xaeb9c8, transparent: true, opacity: .5, depthWrite: false,
}));
moonBeacon.name = "Moon selection beacon";
moonBeacon.visible = false;
scene.add(moonBeacon);
const camPrevTgt = new THREE.Vector3(), camDelta = new THREE.Vector3();
const cabinEye = new THREE.Vector3(), cabinLook = new THREE.Vector3();
const tier1CamDirScene = new THREE.Vector3();
const tier1CamDirWorld = { x: 0, y: 0, z: 1 };
let camPrevFocus = null, lastScenarioCameraRevision = 0;
const _m = { mx: 0, my: 0, vmx: 0, vmy: 0, ang: 0 };
const minorSunWorld = [0, 0, 0];
const minorTailBody = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
const minorBeltStep = { start: 0, count: 0, nextIdx: 0 };
const minorKuiperStep = { start: 0, count: 0, nextIdx: 0 };
const minorCuratedStep = { start: 0, count: 0, nextIdx: 0 };
const minorOortStep = { start: 0, count: 0, nextIdx: 0 };
let beltCursor = 0, kuiperCursor = 0;
const arrC = [0, 0, 0];
const fv = [0, 0, 0];
const WARP_HULL_VIEW = .042, WARP_HULL_MAX = 2.4;
// Closest camera distance float64 scene coordinates allow far from home.
let warpCamFloor = 0;
// The warp hull keeps one readable screen size while the camera rides close
// and stops growing at the same 2.4-unit bound as ordinary flight (or at the
// size that stays readable from the precision floor). Zoomed out to a system
// view it then shrinks below a few pixels and hands over to the marker.
function warpHullCap() { return Math.max(WARP_HULL_MAX, warpCamFloor * WARP_HULL_VIEW); }
// Grows smoothly with the bubble's presence, so enabling warp keeps the hull steady.
function warpHullScale(dist, normal) {
    const blend = WARP.enabled ? shipVisuals.bubble.presence : 0;
    return normal + (Math.min(warpHullCap(), Math.max(.012, dist * WARP_HULL_VIEW)) - normal) * blend;
}
// R follows the drawn hull, so it shares the hull's bound.
function warpRadiusCap() { return warpHullCap() * BUBBLE_VIEW_RADIUS / WARP_HULL_VIEW; }
let placed = false, frameNo = 0, grB = 0, hudReady = false, nearLabelsReady = false, nearVisualReady = false;
let hudLastFocus, hudLastMode, hudLastWarp, hudLastPaused;
const DIR_FADE_START_KMS = 55, DIR_FADE_END_KMS = 90;
let prevHeadingVis = null, prevVelAngleVis = null;
function angleDelta(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
}
function expansionSpeedLabel(kmps) {
    if (kmps >= 1) return kmps.toFixed(2) + " km/s";
    if (kmps >= .001) return kmps.toFixed(4) + " km/s";
    const mps = kmps * 1000;
    return mps >= .001 ? mps.toFixed(3) + " m/s" : mps.toExponential(2) + " m/s";
}
function accelerationLabel(kmps2) {
    const ms2 = Math.max(0, kmps2 * 1000);
    if (ms2 >= 1e-8) return (ms2 * 1e9).toFixed(2) + " nm/s²";
    return ms2.toExponential(2) + " m/s²";
}
function sceneVecFromKm(x, y, z, out) {
    out[0] = x * K;
    out[1] = z * K;
    out[2] = -y * K;
    return out;
}
function uploadMinorResiduals(group, startIdx, count) {
    const start = Math.max(0, startIdx | 0);
    const end = Math.min(group.capacity, start + Math.max(0, count | 0));
    const pos = group.geometry.attributes.position;
    for (let i = start; i < end; i++) {
        const j = i * 3;
        worldToResidualArr(group.worldKm[j], group.worldKm[j + 1], group.worldKm[j + 2], pos.array, j, K);
    }
    if (end <= start) return;
    pos.addUpdateRange(start * 3, (end - start) * 3);
    pos.needsUpdate = true;
    group.geometry.setDrawRange(0, Math.max(group.geometry.drawRange.count || 0, end));
}
function advanceMinorSwarm(swarm, group, cursor, chunk, res) {
    propagateInto(swarm, G.t, group.worldKm, minorSunWorld, cursor, chunk, res);
    uploadMinorResiduals(group, res.start, res.count);
    return res.nextIdx;
}
// Minor-body swarms are representative structure guides (fixed-pixel points,
// not photometric bodies): each fades in as the camera clears its region and
// fades out as the whole structure shrinks below ~12-40 px, instead of
// switching at fixed distances and piling up into a bright additive blob.
const MINOR_GUIDE_RADIUS_AU = { belt: 2.8, kuiper: 42, curated: 30, oort: 8000 };
function setMinorSwarm(key, fade) {
    const r = minorRenderers[key];
    r.mesh.visible = fade > .01;
    r.mesh.material.uniforms.uFade.value = fade;
}
function setMinorVisible(solarDistAu) {
    if (WORLD.sunDestroyed) {
        for (const key of ["belt", "kuiper", "curated", "oort"]) minorRenderers[key].mesh.visible = false;
        return;
    }
    const pxPerAu = AU_KM * K * viewportSize.pxScale / Math.max(1e-9, camera.position.distanceTo(sunPos));
    const shrink = key => smooth01(12, 40, MINOR_GUIDE_RADIUS_AU[key] * pxPerAu);
    setMinorSwarm("belt", smooth01(.25, .45, solarDistAu) * shrink("belt"));
    setMinorSwarm("kuiper", smooth01(3.5, 6, solarDistAu) * shrink("kuiper"));
    setMinorSwarm("curated", smooth01(.25, .45, solarDistAu) * shrink("curated"));
    setMinorSwarm("oort", smooth01(350, 650, solarDistAu) * shrink("oort"));
}
const cosmoDEVec = [0, 0, 0];
const cosmoDMVec = [0, 0, 0];
const cosmoDMAcc = [0, 0, 0];
function setLineVector(pos, attr, x0, y0, z0, vx, vy, vz, lenScale, maxLen) {
    const mag = Math.hypot(vx, vy, vz);
    if (mag <= 1e-18) return false;
    const len = Math.min(maxLen, lenScale * mag) / mag;
    pos[0] = x0; pos[1] = y0; pos[2] = z0;
    pos[3] = x0 + vx * len; pos[4] = y0 + vy * len; pos[5] = z0 + vz * len;
    attr.needsUpdate = true;
    return true;
}
function hideCosmologyArrows() {
    darkEnergyArrow.visible = false; tipDE.visible = false;
    haloArrow.visible = false; tipHalo.visible = false;
}
function updateCosmologyVectors(oriX, oriY, oriZ, earthX, earthZ, cd, alpha = 1) {
    const rKm = Math.hypot(G.x, G.y, G.z);
    const maxLen = Math.max(cd * .14, LY_SCENE * .02);
    const lenScale = Math.max(cd * .035, LY_SCENE * .003);
    let any = false;
    if (G.darkEnergy) {
        const fade = darkEnergyVisibleFractionKm(rKm);
        const vx = (oriX - earthX) * fade;
        const vy = oriY * fade;
        const vz = (oriZ - earthZ) * fade;
        if (fade > .01 && setLineVector(deArrPos, deArrAttr, oriX, oriY, oriZ, vx, vy, vz, lenScale, maxLen)) {
            darkEnergyArrow.material.opacity = Math.min(.95, .18 + .72 * fade) * alpha;
            darkEnergyArrow.visible = true;
            tipDE.visible = true;
            tipDE.position.set(deArrPos[3], deArrPos[4], deArrPos[5]);
            tipDE.scale.setScalar(Math.max(cd * .01, LY_SCENE * .004));
            tipDE.material.opacity = darkEnergyArrow.material.opacity;
            any = true;
        } else {
            darkEnergyArrow.visible = false; tipDE.visible = false;
        }
    } else {
        darkEnergyArrow.visible = false; tipDE.visible = false;
    }
    if (G.darkMatter) {
        darkMatterRelativeAccel(G.x, G.y, G.z, eph.earthX, eph.earthY, 0, cosmoDMAcc);
        sceneVecFromKm(
            cosmoDMAcc[0] * DARK_MATTER.ARROW_SECONDS,
            cosmoDMAcc[1] * DARK_MATTER.ARROW_SECONDS,
            cosmoDMAcc[2] * DARK_MATTER.ARROW_SECONDS,
            cosmoDMVec,
        );
        const [gx, gy, gz] = worldKmToGal(eph.earthX + G.x, eph.earthY + G.y, G.z);
        const [ex, ey, ez] = worldKmToGal(eph.earthX, eph.earthY, 0);
        const fade = darkMatterVisibleFractionPc(Math.hypot(gx - ex, gy - ey, gz - ez));
        if (fade > .01 && setLineVector(haloArrPos, haloArrAttr, oriX, oriY, oriZ, cosmoDMVec[0], cosmoDMVec[1], cosmoDMVec[2], lenScale, maxLen)) {
            haloArrow.material.opacity = Math.min(.9, .16 + .7 * fade) * alpha;
            haloArrow.visible = true;
            tipHalo.visible = true;
            tipHalo.position.set(haloArrPos[3], haloArrPos[4], haloArrPos[5]);
            tipHalo.scale.setScalar(Math.max(cd * .01, LY_SCENE * .004));
            tipHalo.material.opacity = haloArrow.material.opacity;
            any = true;
        } else {
            haloArrow.visible = false; tipHalo.visible = false;
        }
    } else {
        haloArrow.visible = false; tipHalo.visible = false;
    }
    return any;
}
function hideNearFieldLabels() {
    nearLabelsReady = false;
    hideLabel(lblE); hideLabel(lblM); hideLabel(lblS); hideLabel(lblO);
    for (let i = 0; i < PL.length; i++) hideLabel(plLabels[i]);
    for (let i = 0; i < MOONS.length; i++) hideLabel(moonLabels[i]);
    for (let i = 0; i < BH_MAX; i++) { setLabelDisplay(bhLabels[i], "none"); hideLabel(bhLabels[i]); }
}
function nearestStarInfo() {
    const wx = eph.earthX + G.x, wy = eph.earthY + G.y, wz = G.z;
    const nearest = nearestActiveStar(wx, wy, wz);
    return { star: nearest.star, d: nearest.d };
}
let cabinModeApplied = false;
let cabinHudHtml = "";
function updateCabinHUD(cosmicView, oi) {
    const cabinActive = G.cabin && !G.dead && !cosmicView;
    if (cabinModeApplied !== cabinActive) {
        const cabinDomT0 = perfStart();
        cabinModeApplied = cabinActive;
        document.body.classList.toggle("mode-cabin", cabinActive);
        if (cabinHudEl) cabinHudEl.setAttribute("aria-hidden", cabinActive ? "false" : "true");
        if (cabinActive) {
            hideNearFieldLabels();
            hideStarLabels();
        } else cabinHudHtml = "";
        perfEnd("cockpit.modeDom", cabinDomT0, PERF.enabled ? { cabin: cabinActive } : null);
    }
    // glass HUD: the always-readable line the 3D panels can't show at a glance
    if (cabinActive && frameNo % 5 === 0) {
        const apOn = AP.mode !== "off";
        const html =
            '<span class="chMain">T+ ' + fmtMET(G.t) +
            ' · ⏩ ' + warpLabel(G.warp) + (G.paused ? " ❚❚" : "") +
            ' · VEL ' + Math.hypot(G.vx, G.vy, G.vz).toFixed(2) + " km/s" +
            ' · ALT ' + fmtDist(Math.max(0, oi.r - oi.R)) + " · " + oi.body +
            (apOn ? ' · <span class="chAp">AP ' + AP.mode.toUpperCase() + "</span>" : "") +
            "</span><br><span class=\"chHint\">DRAG TO LOOK · J EXTERNAL VIEW</span>";
        if (cabinHudEl && html !== cabinHudHtml) {
            cabinHudHtml = html;
            cabinHudEl.innerHTML = html;
        }
    }
    return cabinActive;
}
function hudCadence(cabinActive, aMag) {
    if (cabinActive || aMag > 0) return 1;
    if (renderQuality.mobile) return G.warp <= 60 ? 2 : 3;
    if (G.warp <= 60) return 2;
    return G.warp > 600 ? 6 : 2;
}
function nearLabelCadence() {
    // This is the bounded local-body list, not the star catalog. Positions
    // must follow every rendered body/camera frame, especially after focus
    // changes and at high warp; setLabelState avoids unchanged DOM writes.
    return 1;
}
const BODY_SURFACE_MIN_PX_DESKTOP = 1.35, BODY_SURFACE_MIN_PX_MOBILE = 2.0;
const BODY_DETAIL_MIN_PX = 10;
function screenRadiusPx(pos, radiusScene) {
    const d = Math.max(1e-6, camera.position.distanceTo(pos));
    return radiusScene / d * viewportSize.pxScale;
}
function screenRadiusAtLeast(pos, radiusScene, minPx, pxScale) {
    const limit = radiusScene * pxScale / Math.max(1e-6, minPx);
    return camera.position.distanceToSquared(pos) <= limit * limit;
}
function hideBodySurfaces() {
    earth.visible = false;
    clouds.visible = false;
    if (earthAtmo) earthAtmo.visible = false;
    moon.visible = false;
    sunCore.visible = false;
    sunCorona.visible = false;
    for (let i = 0; i < PL.length; i++) plSurfaces[i].visible = false;
}
function updateBodySurfaceLod(cosmicView, detailShed) {
    if (cosmicView) { hideBodySurfaces(); return; }
    if (!detailShed) {
        earth.visible = !WORLD.earthDestroyed;
        clouds.visible = !WORLD.earthDestroyed;
        if (earthAtmo) earthAtmo.visible = !WORLD.earthDestroyed;
        moon.visible = !WORLD.moonDestroyed;
        sunCore.visible = !WORLD.sunDestroyed;
        sunCorona.visible = !WORLD.sunDestroyed;
        for (let i = 0; i < PL.length; i++) plSurfaces[i].visible = !WORLD.plDestroyed[i];
        return;
    }
    const minPx = renderQuality.mobile ? BODY_SURFACE_MIN_PX_MOBILE : BODY_SURFACE_MIN_PX_DESKTOP;
    const pxScale = viewportSize.pxScale;
    const earthSurface = !WORLD.earthDestroyed && screenRadiusAtLeast(earthG.position, R_EARTH * K, minPx, pxScale);
    const earthDetails = earthSurface && screenRadiusAtLeast(earthG.position, R_EARTH * K, BODY_DETAIL_MIN_PX, pxScale);
    earth.visible = earthSurface;
    clouds.visible = earthDetails;
    if (earthAtmo) earthAtmo.visible = earthDetails;

    if (!WORLD.moonDestroyed) moon.visible = screenRadiusAtLeast(moon.position, R_MOON * K, minPx, pxScale);

    sunCore.visible = !WORLD.sunDestroyed && screenRadiusAtLeast(sunCore.position, SUN_RADIUS, minPx, pxScale);
    sunCorona.visible = !WORLD.sunDestroyed && screenRadiusAtLeast(sunCore.position, SUN_RADIUS, BODY_DETAIL_MIN_PX, pxScale);

    for (let i = 0; i < PL.length; i++) {
        plSurfaces[i].visible = !WORLD.plDestroyed[i] && screenRadiusAtLeast(plGroups[i].position, PL[i].R * K, minPx, pxScale);
    }
}
let bodyLodReady = false, bodyLodLastDist = 0, bodyLodLastFocus = null, bodyLodLastCosmic = false, bodyLodLastDetail = false;

let renderSubmissionSerial = 0;
function renderFrame(showCockpit) {
    applyOrbitalExposureMarkers(moonBeacon, { earth: lblE, moon: lblM, planets: plLabels, moons: moonLabels });
    if (renderContext.isLost()) return;
    if (VR.active) { renderVRFrame(showCockpit && VR.mode === "ship"); return; }
    const renderT0 = perfStart();
    const worldRenderT0 = perfStart();
    if (bloomPass.enabled && composer) composer.render();
    else if (lensingPass.enabled && renderLensedImpl) renderLensedImpl(renderer, scene, camera);
    else renderSceneTiered(renderer, scene, camera);
    perfEnd("render.world", worldRenderT0, PERF.enabled ? {
        bloom: !!bloomPass.enabled,
        lensing: !!lensingPass.enabled,
    } : null);
    if (showCockpit) {
        compileCockpitNow();
        const cockpitRenderT0 = perfStart();
        // interior composited over the world: depth cleared, color kept, no bloom
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(cockpitScene, cockpitCam);
        renderer.autoClear = true;
        perfEnd("render.cockpit", cockpitRenderT0);
    }
    perfEnd("render.frame", renderT0, PERF.enabled ? {
        calls: renderer.info.render.calls,
        points: renderer.info.render.points,
        triangles: renderer.info.render.triangles,
        lines: renderer.info.render.lines,
        bloom: !!bloomPass.enabled,
        bloomScale: renderQuality.bloomScale,
        lensing: !!lensingPass.enabled,
        dpr: renderQuality.dpr,
        loadShed: renderQuality.loadShed,
    } : null);
    sampleRendererInfo(renderer);
    sampleMemory();
    renderSubmissionSerial++;
    if (!window.__AP_FIRST_FRAME) {
        window.__AP_FIRST_FRAME = true;
        window.dispatchEvent(new Event("artemis:first-frame"));
    }
}

function finishFramePerf(start, dtR, rawDtR, dtRCap, cosmicView, cabinActive) {
    perfEnd("frame.total", start, PERF.enabled ? {
        dtR,
        rawDtR,
        dtRCap,
        warp: G.warp,
        cosmicView,
        cabin: cabinActive,
        mobile: renderQuality.mobile,
        loadShed: renderQuality.loadShed,
    } : null);
}

function noteLandedDiscovery(oi) {
    if (!G.landed) return;
    if (G.landed.body === "sysplanet" || G.landed.body === "sysmoon") {
        if (!G.landed.discoveryId) {
            const sys = getCachedPhysicalSystem();
            if (!sys || sys.starId !== G.landed.starId) return;
            const planetIndex = G.landed.body === "sysplanet" ? G.landed.i : G.landed.planetIndex;
            const planet = sys.planets?.[planetIndex];
            const body = G.landed.body === "sysplanet" ? planet : planet?.moons?.[G.landed.moonIndex];
            if (!body) return;
            const provenance = body.real === true ? "catalog" : "generated";
            G.landed.discoveryId = provenance + ":" + G.landed.starId + ":" + planetIndex +
                (G.landed.body === "sysmoon" ? ":" + G.landed.moonIndex : "");
        }
        noteBody(G.landed.body, G.landed.discoveryId, oi.body || String(G.landed.body).toUpperCase());
        return;
    }
    noteBody(G.landed.body, G.landed.i ?? 0, oi.body || String(G.landed.body).toUpperCase());
}

let lastMobileFrame = -Infinity;
// Keep the stable frame entry point used by XR and deterministic app QA.
// A context-loss exception must not kill Three's next-frame scheduling.
function frame() {
    // Three supplies a timestamp for live callbacks. Explicit frame() calls
    // are the deterministic QA entry point; those callers serialize/read back
    // their own draws. XR owns its separate submission and pacing policy.
    const scheduled = Number.isFinite(arguments[0]) && !VR.active;
    if (scheduled && !document.hidden && document.getElementById("intro").style.display === "none" &&
        !renderContext.isLost() && !renderFrameGate.ready(performance.now())) {
        // A diagnosed stall holds simulation time rather than accumulating a
        // wall-clock catch-up step when the GPU or user restart recovers.
        if (renderFrameGate.stats.stalled) clock.getDelta();
        return;
    }
    const beforeRender = renderSubmissionSerial;
    try {
        frameStep();
        // Place the fence after river compute, world/lens/bloom and cockpit
        // passes, including cosmic early-return frames. No inactive-frame fence.
        if (scheduled && renderSubmissionSerial !== beforeRender) renderFrameGate.submitted(performance.now());
    } catch (error) {
        if (renderContext.isLost()) return;
        // Diagnostics must never replace the original render error, including
        // when the deterministic frame entry is exercised outside the browser.
        if (typeof window !== "undefined" && !window.__AP_FIRST_FRAME &&
            typeof window.CustomEvent === "function") {
            try {
                window.dispatchEvent(new window.CustomEvent("artemis:startup-error", { detail: error }));
            } catch { /* Preserve the original render error below. */ }
        }
        throw error;
    }
}
function frameStep() {
    // Keep the welcome screen and background tabs responsive without advancing
    // physics or submitting GPU work. Drain the clock so resuming cannot jump.
    if (renderContext.isLost() || document.hidden || document.getElementById("intro").style.display !== "none") {
        clock.getDelta();
        sampleRenderPerformance(performance.now(), false);
        lastMobileFrame = -Infinity;
        return;
    }
    const now = performance.now();
    const renderHz = renderQuality.mobile || renderQuality.minimal || renderFrameGate.stats.fallback ? 30 : 0;
    const pacedTime = pacedFrameTime(now, lastMobileFrame, VR.active ? 0 : renderHz);
    if (pacedTime === null) return;
    lastMobileFrame = pacedTime;
    sampleRenderPerformance(now, !VR.active);
    const frameT0 = perfStart();
    const rawDtR = clock.getDelta();
    tickXrPerf(renderer, rawDtR * 1000);
    const highWarp = G.warp > 600;
    const dtRCap = highWarp ? (renderQuality.mobile ? 1 / 45 : 1 / 30) : .06;
    const dtR = Math.min(dtRCap, rawDtR);
    frameNo++;
    if (G.dead && !G.observerMode && performance.now() - G.deathRt >= 2000) enterObserverMode();
    // ---- input → attitude & thrust (keyboard merged with VR controllers) ----
    const vrIn = vrPoll(dtR);
    moveExplorerCamera(Math.min(rawDtR, .06));
    syncInspectionPrediction();
    const flightKeys = G.uiMode === "pilot" || VR.active;
    let rotIn = !flightKeys ? 0 : ((keys.has("KeyA") || keys.has("ArrowLeft")) ? 1 : 0) - ((keys.has("KeyD") || keys.has("ArrowRight")) ? 1 : 0);
    if (!rotIn) rotIn = vrIn.rot;
    if (rotIn) { G.hold = null; G.heading += rotIn * ROT_RATE * dtR; }
    if (!G.landed) {
        const vh = Math.hypot(G.vx, G.vy);
        if (G.hold === "pro") { G.heading = Math.atan2(G.vy, G.vx); G.pitch = Math.atan2(G.vz, vh); }
        else if (G.hold === "retro") { G.heading = Math.atan2(-G.vy, -G.vx); G.pitch = Math.atan2(-G.vz, vh); }
    }
    let mainIn = !flightKeys ? 0 : (keys.has("KeyW") || keys.has("ArrowUp")) ? 1 : ((keys.has("KeyS") || keys.has("ArrowDown")) ? -1 : 0);
    if (!mainIn) mainIn = vrIn.main;
    let latIn = !flightKeys ? 0 : (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0);
    if (!latIn) latIn = vrIn.lat;
    G.boost = (flightKeys && (keys.has("ShiftLeft") || keys.has("ShiftRight"))) || vrIn.boost;
    // the pilot always outranks the flight computer
    if ((rotIn || mainIn || latIn) && AP.mode !== "off") apOff("pilot override", toast);
    if ((rotIn || mainIn || latIn) && REL.active) relCancel("pilot override", toast);
    let atx = 0, aty = 0, atz = 0, aMag = 0;
    if (WARP.enabled && (AP.mode !== 'off' || REL.active || scenarioPlaybackActive() || cinematic.isPlaying())) resetWarp();
    const canThrust = !scenarioPlaybackActive() && !G.dead && !G.paused && G.warp > 0 && (G.infinite || G.fuel > 0);
    if (canThrust && !WARP.enabled && AP.mode !== "off" && !mainIn && !latIn) {
        const ap = apStep(dtR, dtR * G.warp, orbitInfo(), { toast });
        if (ap && ap.aMag > 0) { atx = ap.atx; aty = ap.aty; atz = ap.atz || 0; aMag = ap.aMag; mainIn = ap.mainIn; }
    }
    if (canThrust && !WARP.enabled && (mainIn || latIn) && aMag === 0) {
        const mult = G.boost ? BOOST : 1;
        const cp = Math.cos(G.pitch || 0), hx = cp * Math.cos(G.heading), hy = cp * Math.sin(G.heading), hz = Math.sin(G.pitch || 0);
        if (mainIn) { const a = MAIN_A * G.throttle * mult * mainIn; atx += a * hx; aty += a * hy; atz += a * hz; }
        if (latIn) { const a = RCS_A * mult * latIn; atx += -a * hy; aty += a * hx; }
        aMag = Math.hypot(atx, aty, atz);
        if (G.landed && mainIn > 0) {
            // liftoff: nudge off the surface along the full 3-D radial and
            // hand back to physics. Bodies carry real z since WP13/14 and
            // snapLanded preserves landing latitude — zeroing G.z here would
            // teleport a high-latitude ship back to the equatorial plane.
            let cx = 0, cy = 0, cz = 0;
            if (G.landed.body === "planet") { cx = eph.plX[G.landed.i]; cy = eph.plY[G.landed.i]; cz = eph.plZ ? eph.plZ[G.landed.i] : 0; }
            else if (G.landed.body === "sysplanet") {
                const sys = getCachedPhysicalSystem();
                if (sys?.starId === G.landed.starId && planetWorldState(sys, G.landed.i, sys.hostStar, G.t, _planetWorld)) {
                    cx = _planetWorld.x - eph.earthX; cy = _planetWorld.y - eph.earthY; cz = _planetWorld.z;
                }
            } else if (G.landed.body === "sysmoon") {
                const sys = getCachedPhysicalSystem();
                if (sys?.starId === G.landed.starId && moonWorldState(sys, G.landed.planetIndex, G.landed.moonIndex, sys.hostStar, G.t, _planetWorld)) {
                    cx = _planetWorld.x - eph.earthX; cy = _planetWorld.y - eph.earthY; cz = _planetWorld.z;
                }
            }
            else if (G.landed.body !== "earth") { moonState(G.t, _m); cx = _m.mx; cy = _m.my; cz = eph.moonZ || 0; }
            const rdx = G.x - cx, rdy = G.y - cy, rdz = G.z - cz;
            const rlen = Math.hypot(rdx, rdy, rdz) || 1;
            G.x += 0.03 * rdx / rlen; G.y += 0.03 * rdy / rlen; G.z += 0.03 * rdz / rlen;
            G.landed = null;
            hideBanner();
        }
    }
    // Commanded local potential -> its centre gradient -> the existing RK4
    // path. The same field state controls the envelope, river guide and sound.
    const warpAllowed = !G.dead && !G.paused && G.warp > 0 && !G.landed && !REL.active && !scenarioPlaybackActive() && !cinematic.isPlaying();
    if (WARP.enabled && (!warpAllowed && !G.paused || G.warp <= 0)) stopWarp(WARP);
    stepWarp(WARP, mainIn, G.throttle, G.boost, dtR, warpAllowed);
    // The bubble axis eases toward the hull heading: turns bend path and field smoothly.
    steerWarp(WARP, Math.cos(G.pitch||0)*Math.cos(G.heading), Math.cos(G.pitch||0)*Math.sin(G.heading), Math.sin(G.pitch||0), G.paused ? 0 : dtR);
    stepDrive(DRIVE, atx, aty, atz, dtR, canThrust && !WARP.enabled);
    if(frameNo % 6 === 0) updateWarpControls();
    sampleDriveGradient(driveAcceleration, 0, 0, 0, DRIVE.ax, DRIVE.ay, DRIVE.az);
    [atx, aty, atz] = driveAcceleration;
    aMag = DRIVE.magnitude;
    updateDriveAudio(DRIVE.level, dtR, G.muted || G.paused || G.dead);
    // ---- physics ----
    const physicsT0 = perfStart();
    let advanced = 0, activeStarsFresh = false;
    const scenarioFrame = tickScenarioPlayback(rawDtR, !!(rotIn || mainIn || latIn || AP.mode !== "off" || REL.active || cinematic.isPlaying() || VR.active));
    setExternalTimeDriver(cinematic.isPlaying() || REL.active || scenarioPlaybackActive() || WARP.enabled);
    const jumpFrame = tickJump(rawDtR, dtR, aMag > 0);
    const frameSimAdvance = scenarioFrame ? scenarioFrame.advanceSec : jumpFrame ? jumpFrame.advanceSec : dtR * G.warp;
    // one world step for every mode (flight, landed, dead, relativistic):
    // Sun evolution + engulfment, reverse guards, budgeted integration, and
    // the delivered time the jump runtime and Time Dock report
    if (!G.paused) {
        advanced = stepWorld(frameSimAdvance, atx, aty, atz, aMag, toast);
        activeStarsFresh = WORLD_STEP.activeStarsFresh;
    } else { preparePausedGas(G.t); noteFrameDelivery(0, 0); }
    const jumpSettlement = jumpFrame ? settleTimeJump(jumpFrame, advanced, aMag > 0) : null;
    if (jumpSettlement && Number.isFinite(jumpSettlement.syncTimeSec)) setSimTime(jumpSettlement.syncTimeSec);
    settleScenarioPlayback();
    snapLanded();
    const oi = orbitInfo();
    perfEnd("frame.physics", physicsT0, PERF.enabled ? { advanced, warp: G.warp, dtR, rawDtR, dtRCap } : null);
    sampleTimeDock();
    const cosmicView = cam.dist > LY_SCENE * .2 && !observerHasStellarDetail();
    const cosmicLod = cam.dist > LY_SCENE * 800000 ? 3 : cam.dist > LY_SCENE * 20000 ? 2 : cosmicView ? 1 : 0;
    const pixelLoadShed = renderQuality.mobile ? (G.warp > 600 && G.gr ? 2 : 0) :
        G.warp > 86400 && G.gr && cam.dist < LY_SCENE * .2 ? 1 : 0;
    setRenderLoadShed(pixelLoadShed);
    const nearFieldDue = cosmicLod === 0 || frameNo % (cosmicLod === 1 ? 6 : cosmicLod === 2 ? 18 : 45) === 0;
    const activeStarsDue = cosmicLod === 0 || frameNo % (cosmicLod === 1 ? 12 : cosmicLod === 2 ? 45 : 120) === 0;
    checkBodyContacts();
    // Guided excursions must not award progress to the flight they return to.
    if (!G.dead && !scenarioPlaybackActive()) {
        if (oi.domMoon) noteBody("moon", 0, "THE MOON");
        if (oi.domSun) noteBody("sun", 0, "THE SUN");
        if (oi.domPl && oi.pNear >= 0 && oi.pNearD < PL[oi.pNear].soi) noteBody("planet", oi.pNear, PL[oi.pNear].name);
        noteLandedDiscovery(oi);
        if (oi.domStar && oi.starId) noteStar(oi.starId, oi.star?.name || oi.starId);
        const notableStar = oi.star || oi.starNear;
        if (notableStar?.bh) noteNotable("bh", notableStar.name || "BLACK HOLE");
        if (notableStar?.pulsar) noteNotable("pulsar", notableStar.name || "PULSAR");
        if (G.leftHome) noteNotable("earthlike", "EARTH-LIKE WORLD: EARTH");
        if (frameNo % 30 === 0) updateDiscoveryRecords();
        if (!oi.domMoon && oi.E < 0 && oi.ra > 100000 + R_EARTH) award("highE");
        if (oi.rE > 400171) award("record");
        if (oi.rM < SOI_M) award("soi");
        if (oi.rM < R_MOON + 5000) award("flyby");
        if (oi.domMoon && oi.E < 0 && oi.ra < SOI_M) award("orbitM");
        if (oi.rE > 1e6) award("interplanetary");
        if (oi.domPl) award("planet");
        if (oi.rS < R_SUN * 3) award("sun");
    }
    // ---- scene positions ----
    const sceneT0 = perfStart();
    const sceneBodiesT0 = perfStart();
    const detailShed = renderQuality.mobile || G.warp > 600;
    const nearVisualEvery = detailShed ? (renderQuality.mobile ? 6 : 3) : 1;
    const nearVisualDue = nearFieldDue && (!nearVisualReady || nearVisualEvery <= 1 || frameNo % nearVisualEvery === 0);
    const earthX = eph.earthX * K, earthZ = -eph.earthY * K;
    earthV.set(earthX, 0, earthZ);
    if (nearFieldDue) {
        earthG.position.copy(earthV);
        moonOrbitRing.position.copy(earthV);
        // Orient the (illustrative, fixed-shape) lunar ring in the Moon's live
        // osculating plane: normal = r x v, scene axis map (x, z, -y).
        {
            const hx = eph.moonY * eph.moonVz - eph.moonZ * eph.moonVy;
            const hy = eph.moonZ * eph.moonVx - eph.moonX * eph.moonVz;
            const hz = eph.moonX * eph.moonVy - eph.moonY * eph.moonVx;
            const hl = Math.hypot(hx, hy, hz);
            if (hl > 0) moonOrbitRing.quaternion.setFromUnitVectors(upV, _moonRingN.set(hx / hl, hz / hl, -hy / hl));
        }
        moonState(G.t, _m);
        moonV.set((eph.earthX + _m.mx) * K, (eph.moonZ || 0) * K, -(eph.earthY + _m.my) * K);
        moon.position.copy(moonV);
        moon.rotation.y = _m.ang + Math.PI * .5;
        moonSoiRing.position.copy(moonV);
        moonBeacon.position.copy(moonV);
    }
    const earthVisible = !WORLD.earthDestroyed && !cosmicView;
    earthG.visible = earthVisible;
    if (!earthVisible) {
        earth.visible = false;
        clouds.visible = false;
        if (earthAtmo) earthAtmo.visible = false;
    } else if (!detailShed) {
        earth.visible = true;
        clouds.visible = true;
        if (earthAtmo) earthAtmo.visible = true;
    }
    const moonGuide = smooth01(6, 24, A_MOON * K * viewportSize.pxScale / Math.max(1e-9, camera.position.distanceTo(earthG.position)));
    moonOrbitRing.visible = !WORLD.earthDestroyed && !WORLD.moonDestroyed && moonGuide > .01;
    moonOrbitRing.material.opacity = .55 * moonGuide;
    const moonVisible = !WORLD.moonDestroyed && !cosmicView;
    if (!moonVisible) moon.visible = false;
    else if (!detailShed) moon.visible = true;
    // sun & planets follow the live ephemeris (cache refreshed by orbitInfo above)
    if (nearFieldDue) {
        sunPos.set((eph.earthX + eph.sunX) * K, (eph.sunZ || 0) * K, -(eph.earthY + eph.sunY) * K);
        sunCore.position.copy(sunPos);
        sunGlow.position.copy(sunPos);
        sunLight.position.copy(sunPos);
        sunCorona.position.copy(sunPos);
    }
    const sunVisible = !WORLD.sunDestroyed && !cosmicView;
    // The unresolved Sun is a star point at every scale (bodies.js updateSunView).
    sunGlow.visible = !WORLD.sunDestroyed;
    sunLight.visible = sunVisible;
    if (!sunVisible) {
        sunCore.visible = false;
        sunCorona.visible = false;
    } else if (!detailShed) {
        sunCore.visible = true;
        sunCorona.visible = true;
    }
    // shader sun direction (Earth-frame) + sidereal Earth spin, kept in [0, 2π)
    if (nearFieldDue) {
        sunDirW.set(sunPos.x - earthX, 0, sunPos.z - earthZ).normalize();
        earth.rotation.y = (OMEGA_EARTH * G.t) % (Math.PI * 2);
    }
    flowCtx.earthScX = earthX; flowCtx.earthScZ = earthZ;
    flowCtx.sunScX = sunPos.x; flowCtx.sunScZ = sunPos.z;
    if (nearFieldDue) {
        for (let i = 0; i < PL.length; i++) {
            const px = (eph.earthX + eph.plX[i]) * K, pz = -(eph.earthY + eph.plY[i]) * K;
            const py = (eph.plZ[i] || 0) * K; // real inclined orbits (ecliptic J2000 z)
            plGroups[i].position.set(px, py, pz);
            plGlows[i].position.set(px, py, pz);
            flowCtx.plScX[i] = px; flowCtx.plScZ[i] = pz;
            // Spin phase is cheap and must match this frame, even when
            // slower surface/detail bookkeeping is load-shed.
            plSurfaces[i].rotation.y = (PL[i].spin * G.t) % (Math.PI * 2);
            if (nearVisualDue) {
                plOrbitRings[i].position.copy(sunPos);
                plGroups[i].rotation.z = PL[i].visualTilt || 0;
            }
        }
        for (let i = 0; i < MOONS.length; i++) {
            const m = MOONS[i];
            moonOffset(m, G.t, _moonOff);
            const mx = (eph.earthX + eph.plX[m.p] + _moonOff.x) * K;
            const mz = -(eph.earthY + eph.plY[m.p] + _moonOff.y) * K;
            const my = (eph.plZ[m.p] || 0) * K;
            moonGroups[i].position.set(mx, my, mz);
            moonGlows[i].position.set(mx, my, mz);
            if (nearVisualDue) {
                const dCam = camera.position.distanceTo(moonGroups[i].position);
                // hold the beacon at a near-constant on-screen size so even tiny
                // moons (Phobos, Mimas) stay visible as dots; the true sphere
                // takes over once you close in
                moonGlows[i].scale.setScalar(Math.max(m.R * K * 1.4, dCam * .006));
                moonSurfaces[i].rotation.y = (G.t * 6e-6 * (m.retro ? -1 : 1)) % (Math.PI * 2);
            }
        }
        const bhVisualDue = BH.n > 0 || NEBULAE.some(n => n.formation) || isBHPlacementMode() || !nearVisualReady || frameNo % 12 === 0;
        if (bhVisualDue) updateBHVisuals(dtR, earthX, earthZ);
        minorSunWorld[0] = eph.earthX + eph.sunX;
        minorSunWorld[1] = eph.earthY + eph.sunY;
        minorSunWorld[2] = eph.sunZ || 0;
        beltCursor = advanceMinorSwarm(minorSwarms.belt, minorRenderers.belt, beltCursor, Math.ceil(minorRenderers.belt.capacity / 6), minorBeltStep);
        kuiperCursor = advanceMinorSwarm(minorSwarms.kuiper, minorRenderers.kuiper, kuiperCursor, Math.ceil(minorRenderers.kuiper.capacity / 6), minorKuiperStep);
        propagateInto(minorSwarms.curated, G.t, minorRenderers.curated.worldKm, minorSunWorld, 0, minorRenderers.curated.capacity, minorCuratedStep);
        uploadMinorResiduals(minorRenderers.curated, 0, minorRenderers.curated.capacity);
        for (let i = 0; i < minorTailPairs.length; i++) {
            propagateOne(minorSwarms.curated, i + 3, G.t, minorSunWorld, minorTailBody);
            updateCometTail(minorTailPairs[i], minorTailBody, minorSunWorld, minorTailBody);
        }
    }
    setMinorVisible(cam.dist / K / AU_KM);
    if (nearVisualDue) nearVisualReady = true;
    perfEnd("scene.bodies", sceneBodiesT0, PERF.enabled ? { nearFieldDue, nearVisualDue, cosmicView } : null);
    const sceneFocusT0 = perfStart();
    const sunCamDist = Math.max(1e-9, camera.position.distanceTo(sunPos));
    const earthOrbitGuide = smooth01(6, 24, AU_KM * K * viewportSize.pxScale / sunCamDist);
    earthOrbitRing.position.copy(sunPos);
    earthOrbitRing.visible = !WORLD.earthDestroyed && !WORLD.sunDestroyed && earthOrbitGuide > .01;
    earthOrbitRing.material.opacity = .5 * earthOrbitGuide;
    for (let i = 0; i < PL.length; i++) {
        plGroups[i].visible = !WORLD.plDestroyed[i] && !cosmicView;
        // Orbit rings and planet markers are guides: they fade out as the
        // orbit shrinks below ~6-24 px instead of stacking over the Sun.
        const guide = smooth01(6, 24, PL[i].a * K * viewportSize.pxScale / sunCamDist);
        plGlows[i].visible = !WORLD.plDestroyed[i] && !cosmicView && guide > .01;
        plGlows[i].userData.guideFade = guide;
        plOrbitRings[i].visible = !WORLD.plDestroyed[i] && !WORLD.sunDestroyed && guide > .01;
        plOrbitRings[i].material.opacity = .5 * guide;
    }
    const focusMoon = moonFocusIndex(G.focus);
    for (let i = 0; i < MOONS.length; i++) {
        const m = MOONS[i];
        const show = !WORLD.plDestroyed[m.p] && !cosmicView &&
            (focusMoon === i || camera.position.distanceTo(moonGroups[i].position) < m.a * K * 90);
        moonGroups[i].visible = show;
        moonGlows[i].visible = show;
    }
    const focusBH = blackHoleFocusIndex(G.focus);
    if (focusBH >= BH.n) setFocus("ship");
    const focusNeb = nebulaFocusIndex(G.focus);
    if (focusNeb >= NEBULAE.length) setFocus("ship");
    const focusStar = starFocusIndex(G.focus);
    if (focusStar >= STARS.length) setFocus("ship");
    // WP23-EXTENSION: the Sun rides its own galactic orbit under deep time —
    // bring the galactic anchor and Sgr A* to G.t every frame (a ship bound to
    // a moving star rides along; physics.followMovingStars).
    const retainedStarsT0 = perfStart();
    followMovingStars(false);
    perfEnd("stars.follow", retainedStarsT0);
    if (activeStarsDue) {
        const activeRefreshT0 = perfStart();
        if (proceduralFocusId(G.focus) && !activeStarForFocus(G.focus)) setFocus("ship");
        if (hygCatalogFocusId(G.focus) && hygCatalogStats().loaded && !activeStarForFocus(G.focus)) setFocus("ship");
        if (!activeStarsFresh) refreshActiveStars(eph.earthX + G.x, eph.earthY + G.y, G.z, G.focus, G.t, advanced);
        perfEnd("stars.refresh", activeRefreshT0);
    }
    const oriX = (eph.earthX + G.x) * K, oriY = G.z * K, oriZ = -(eph.earthY + G.y) * K;
    shipG.position.set(oriX, oriY, oriZ);
    shipG.visible = !G.dead && !cosmicView && !G.cabin && !(focusNeb >= 0 && NEBULAE[focusNeb]?.formation) && (G.uiMode !== "observe" || VR.active || scenarioPlaybackActive());
    clouds.rotation.y += dtR * .01;
    perfEnd("scene.focus", sceneFocusT0, PERF.enabled ? { activeStarsDue, activeStarsFresh, focus: String(G.focus) } : null);
    // ---- camera ----
    const sceneCameraT0 = perfStart();
    // "free" focus: the target stays wherever panning put it
    const activeBHFocus = focusBH >= 0 && focusBH < BH.n;
    const activeNebFocus = focusNeb >= 0 && focusNeb < NEBULAE.length;
    const activeStarFocus = focusStar >= 0 && focusStar < STARS.length;
    const activeMoonFocus = focusMoon >= 0;
    const activeDynamicFocus = activeStarForFocus(G.focus);
    const focusedSystem = getExploredSystem(G.focus, nearestActiveStar(eph.earthX + G.x, eph.earthY + G.y, G.z).star, G.t);
    const activePlanetFocus = planetFocusIndex(G.focus);
    const activePlanetMoonFocus = planetMoonFocusIndex(G.focus);
    updateNebulae(camera, dtR);
    {
        const cp = Math.cos(G.pitch || 0);
        dirV.set(cp * Math.cos(G.heading), Math.sin(G.pitch || 0), -cp * Math.sin(G.heading));
    }
    const tgt = galaxyFocusPosition(G.focus, G.t, _focusPos) || (activeBHFocus ? bhScenePos(focusBH) :
        activeNebFocus ? (nebulaScenePos(focusNeb, _focusPos) || shipG.position) :
        activePlanetMoonFocus ? (moonScenePosition(focusedSystem, activePlanetMoonFocus.planetIndex, activePlanetMoonFocus.moonIndex, G.t, _focusPos) || shipG.position) :
        activePlanetFocus >= 0 ? (planetScenePosition(focusedSystem, activePlanetFocus, G.t, _focusPos) || shipG.position) :
        activeStarFocus ? starScenePos(focusStar) :
        activeMoonFocus ? moonGroups[focusMoon].position :
        activeDynamicFocus ? activeStarScenePos(activeDynamicFocus) :
        G.focus === "free" ? cam.tgt : typeof G.focus === "number" ? plGroups[G.focus].position :
        G.focus === "moon" ? moon.position : G.focus === "earth" ? earthG.position : G.focus === "sun" ? sunCore.position : shipG.position);
    if (lastScenarioCameraRevision !== scenarioCameraRevision()) {
        lastScenarioCameraRevision = scenarioCameraRevision();
        camPrevFocus = null;
        hudReady = false;
        hideNearFieldLabels();
    }
    if (G.focus !== "free") {
        // rigid-follow the focus body's frame-to-frame motion so fast targets
        // stay centered at any warp; the lerp only glides out the residual
        // offset left by focus transitions and pans
        if (placed && camPrevFocus === G.focus) cam.tgt.add(camDelta.copy(tgt).sub(camPrevTgt));
        // interstellar focus jumps snap: gliding 26,700 ly takes forever
        const glide = placed && G.uiMode !== "observe" && cam.tgt.distanceTo(tgt) < 1e8;
        cam.tgt.lerp(tgt, glide ? Math.min(1, dtR * 6) : 1);
        camPrevTgt.copy(tgt);
        camPrevFocus = G.focus;
    } else camPrevFocus = null;
    const minD = activeBHFocus ? Math.max(.000002, BH.rs[focusBH] * K * MIN_HOLE_OBSERVER_RS) :
        activeNebFocus ? Math.max(.05, nebulaViewRadius(focusNeb) * K * 2.5) :
        activePlanetMoonFocus && focusedSystem?.planets?.[activePlanetMoonFocus.planetIndex]?.moons?.[activePlanetMoonFocus.moonIndex] ? focusedSystem.planets[activePlanetMoonFocus.planetIndex].moons[activePlanetMoonFocus.moonIndex].R * K * 1.3 :
        activePlanetFocus >= 0 && focusedSystem?.planets?.[activePlanetFocus] ? focusedSystem.planets[activePlanetFocus].radiusKm * K * 1.8 :
        activeStarFocus ? (STARS[focusStar].bh ? STARS[focusStar].rs * K * MIN_HOLE_OBSERVER_RS : STARS[focusStar].R * K * 1.8) :
        activeMoonFocus ? Math.max(.05, MOONS[focusMoon].R * K * 1.3) :
        activeDynamicFocus ? (activeDynamicFocus.bh ? activeDynamicFocus.rs * K * MIN_HOLE_OBSERVER_RS : activeDynamicFocus.R * K * 1.8) :
        G.focus === "free" ? .03 : typeof G.focus === "number" ? PL[G.focus].R * K * 1.3 :
        G.focus === "earth" ? R_EARTH * K * 1.3 : G.focus === "moon" ? R_MOON * K * 1.3 : G.focus === "sun" ? SUN_RADIUS * 1.25 : .05;
    // smooth fly-in toward the distance a focus pick requested (manual zoom clears it)
    if (cam.distTarget != null) {
        const goal = cam.distTarget;
        cam.dist += (goal - cam.dist) * Math.min(1, dtR * 4);
        if (Math.abs(goal - cam.dist) <= goal * .02) { cam.dist = goal; cam.distTarget = null; }
    }
    warpCamFloor = WARP.enabled ? Math.max(Math.abs(oriX),Math.abs(oriY),Math.abs(oriZ))*Number.EPSILON*128 : 0;
    cam.dist = Math.max(minD, warpCamFloor, cam.dist);
    updateScenarioCamera();
    const cabinActive = updateCabinHUD(cosmicView, oi);
    const hudEvery = hudCadence(cabinActive, aMag);
    const hudInputChanged = hudLastFocus !== G.focus || hudLastMode !== G.uiMode || hudLastWarp !== G.warp || hudLastPaused !== G.paused;
    const hudDue = !hudReady || hudInputChanged || frameNo % hudEvery === 0;
    if (hudDue) {
        hudReady = true; hudLastFocus = G.focus; hudLastMode = G.uiMode;
        hudLastWarp = G.warp; hudLastPaused = G.paused;
    }
    if (VR.active) {
        // rigs follow the ship (or the god transform); the desktop camera is
        // re-pointed at the VR eye so camera-dependent systems keep working
        vrUpdateRigs(oriX, oriZ, dtR, oriY);
    } else if (cabinActive) {
        // head direction = ship heading + look offsets (drag to look around)
        const a = G.heading - look.yaw;
        const cp = Math.cos(look.pitch);
        cabinEye.set(oriX, oriY + .03, oriZ);
        cabinLook.set(oriX + Math.cos(a) * cp, oriY + .03 + Math.sin(look.pitch), oriZ - Math.sin(a) * cp);
        camera.position.copy(cabinEye);
        camera.lookAt(cabinLook);
    } else if (cinematic.isPlaying()) {
        cinematic.tick(dtR);
    } else {
        prepareSystemCameraAnchor(cam, focusedSystem, G.focus, G.t);
        applyCamera();
    }
    updateSystemRender(focusedSystem, G.t, camera, G.focus, G.paused ? 0 : presentationExposureSeconds(advanced, rawDtR));
    updateRelView(camera);
    perfEnd("scene.camera", sceneCameraT0, PERF.enabled ? { cabin: cabinActive, vr: VR.active, focus: String(G.focus) } : null);
    // ---- Tier-1 streaming star field (WP10) ----
    // Runs every frame, deliberately ahead of the cosmicView early-return
    // below, so the sky keeps streaming in even while zoomed out to galaxy
    // scale. camera.position is scene units relative to the render origin
    // (frozen at (0,0,0) this wave, see tier1RebaseEnabled above); invert the
    // world->scene axis map from renderOrigin.js to recover the camera's
    // world-frame (heliocentric-equatorial) km position and forward direction
    // that updateTier1/queryDisc expect.
    {
        const tier1Origin = getOrigin();
        const camWorldKmX = tier1Origin.x + camera.position.x / K;
        const camWorldKmY = tier1Origin.y - camera.position.z / K;
        const camWorldKmZ = tier1Origin.z + camera.position.y / K;
        camera.getWorldDirection(tier1CamDirScene);
        tier1CamDirWorld.x = tier1CamDirScene.x;
        tier1CamDirWorld.y = -tier1CamDirScene.z;
        tier1CamDirWorld.z = tier1CamDirScene.y;
        setObserver(camWorldKmX, camWorldKmY, camWorldKmZ, G.t);
        const foreignFieldT0 = perfStart();
        updateForeignStarField(camera, [camWorldKmX, camWorldKmY, camWorldKmZ], G.t);
        perfEnd("travel.foreignField", foreignFieldT0);
        updateTier1(camWorldKmX, camWorldKmY, camWorldKmZ, tier1CamDirWorld, G.t);
        if (minorRenderers.oort.mesh.visible && (nearFieldDue || !minorRenderers.oort.geometry.drawRange.count)) {
            minorSunWorld[0] = eph.earthX + eph.sunX;
            minorSunWorld[1] = eph.earthY + eph.sunY;
            minorSunWorld[2] = eph.sunZ || 0;
            propagateInto(minorSwarms.oort, G.t, minorRenderers.oort.worldKm, minorSunWorld, 0, minorRenderers.oort.capacity, minorOortStep);
            uploadMinorResiduals(minorRenderers.oort, 0, minorRenderers.oort.capacity);
        }
        // Dissolve the near-Sun tier-1 field before galactic scale: past a few
        // thousand ly its ~2.5M points additively stack into a white ball that
        // outshines the galactic core, and the disk cloud already carries the
        // statistical field there. Fully gone by ~15 kly (see cosmic.js catalog
        // fade, which shares this band).
        // Catalog stars stay at every scale: the resolve limit below hides
        // the ones that belong to the diffuse light, and the procedural field
        // leaves every star the catalogs hold to them.
        setTier1Fade(1);
        setCatalogStarsFade(1);
        updateCatalogStars(camWorldKmX, camWorldKmY, camWorldKmZ);
        starViewUniforms.uPxScale.value = viewportSize.pxScale;
        const fieldEra = eraModulation(G.t);
        const t1s = tier1Stats();
        updateResolvedField({
            camWorldKm: [camWorldKmX, camWorldKmY, camWorldKmZ], tSec: G.t,
            sfr: fieldEra ? fieldEra.blueFrac : 1, keep: localDiskKeep(camWorldKmX, camWorldKmY, camWorldKmZ),
            active: activeNeighbourhood(), catalogMagLimit: t1s.initialized && t1s.tilesLoaded > 0 ? 11 : 8,
        });
        const resolveLimit = resolvedFieldMagLimit();
        starViewUniforms.uResolveLimit.value = resolveLimit;
        setGalaxyVolumeMagLimit(resolveLimit);
        syncActiveProceduralPoints();
        if (tier1RebaseEnabled) {
            const rebaseThresholdKm = Math.max(1e6, (cam.dist / K) * .5);
            if (maybeRebase(camWorldKmX, camWorldKmY, camWorldKmZ, rebaseThresholdKm)) {
                refreshTier1Residuals();
                refreshCatalogResiduals();
                uploadMinorResiduals(minorRenderers.oort, 0, minorRenderers.oort.capacity);
            }
        }
    }
    const bodyLodT0 = perfStart();
    const bodyLodEvery = detailShed ? (renderQuality.mobile ? 6 : 3) : 1;
    const bodyLodDistJump = bodyLodLastDist > 0 ? Math.abs(Math.log(Math.max(1e-9, cam.dist / bodyLodLastDist))) : Infinity;
    const bodyLodDue = !bodyLodReady || bodyLodEvery <= 1 || frameNo % bodyLodEvery === 0 ||
        bodyLodLastFocus !== G.focus || bodyLodLastCosmic !== cosmicView || bodyLodLastDetail !== detailShed || bodyLodDistJump > .06;
    if (bodyLodDue) {
        updateBodySurfaceLod(cosmicView, detailShed);
        bodyLodReady = true;
        bodyLodLastDist = cam.dist;
        bodyLodLastFocus = G.focus;
        bodyLodLastCosmic = cosmicView;
        bodyLodLastDetail = detailShed;
    }
    perfEnd("scene.bodyLod", bodyLodT0, PERF.enabled ? { cosmicView, detailShed, bodyLodDue, bodyLodEvery } : null);
    placed = true;
    // near plane tracks clearance to the nearest surface: the fixed 20 km
    // near (kept for depth precision in space) clipped the entire ground
    // when landed, so stars and the river shone through the planet
    const nearPlaneT0 = perfStart();
    let clearU = Infinity;
    let nearPlaneStarChecks = 0;
    if (!cosmicView) {
        if (!WORLD.earthDestroyed) clearU = Math.min(clearU, camera.position.distanceTo(earthG.position) - R_EARTH * K);
        if (!WORLD.moonDestroyed) clearU = Math.min(clearU, camera.position.distanceTo(moon.position) - R_MOON * K);
        if (!WORLD.sunDestroyed) clearU = Math.min(clearU, camera.position.distanceTo(sunCore.position) - SUN_RADIUS);
        for (let i = 0; i < PL.length; i++) if (!WORLD.plDestroyed[i]) clearU = Math.min(clearU, camera.position.distanceTo(plGroups[i].position) - PL[i].R * K);
        if (activeStarFocus || activeDynamicFocus || cam.dist > LY_SCENE * .02) {
            for (const star of ACTIVE_STARS) {
                nearPlaneStarChecks++;
                _starLabelPos.set(star.x * K, (star.z || 0) * K, -star.y * K);
                clearU = Math.min(clearU, camera.position.distanceTo(_starLabelPos) - (star.bh ? star.rs : star.R) * K);
            }
        }
        for (let i = 0; i < BH.n; i++) clearU = Math.min(clearU, camera.position.distanceTo(bhScenePos(i)) - BH.rs[i] * K);
    } else clearU = Math.max(.02, cam.dist * .001);
    const nearWant = Math.min(.02, Math.max(2e-6, clearU * .5));
    if (Math.abs(nearWant - camera.near) > camera.near * .1) {
        camera.near = nearWant;
        camera.updateProjectionMatrix();
    }
    perfEnd("scene.nearPlane", nearPlaneT0, PERF.enabled ? { starChecks: nearPlaneStarChecks, clearU, near: camera.near } : null);
    if (sky) { sky.position.copy(camera.position); sky.visible = !cosmicView; }
    // Constellation guides fade with distance from the Sun (updateSunView).
    if (skyStars) { skyStars.position.copy(camera.position); skyStars.visible = true; }
    if (galaxyBackdrop) { galaxyBackdrop.position.copy(camera.position); galaxyBackdrop.visible = !cosmicView && (!renderQuality.mobile || galaxyBackdropForced); }
    perfEnd("scene.update", sceneT0, PERF.enabled ? {
        cosmicLod,
        activeStars: ACTIVE_STARS.length,
        nearFieldDue,
        activeStarsDue,
    } : null);
    const cosmicT0 = perfStart();
    // Unresolved Milky Way light: one volumetric integral from the camera's
    // true galactic position (render/galaxyVolume.js) while the Galaxy is
    // resolved; once it spans fewer than ~40 px its entry in the galaxy
    // population takes over (same luminosity, cross-faded by angular size).
    const gcScene = galacticCenterScene();
    const mwDistScene = Math.hypot(camera.position.x - gcScene[0], camera.position.y - gcScene[1], camera.position.z - gcScene[2]);
    const mwSprite = 1 - smooth01(16, 40, MW_DIAMETER_SCENE * viewportSize.pxScale / Math.max(mwDistScene, 1));
    const mergeFrac = mergerDisruptFractionAt(G.t);
    // Deep-time fading: the Galaxy's old light follows the passive evolution
    // of its stellar population (galaxyEvolution.js), its young light the
    // star formation of cosmicEra.js; its sprite and Andromeda's use the same.
    const era = eraModulation(G.t);
    const mwEvo = evolutionAt(4, cosmicTimeGyr(G.t), _mwEvo);
    const mwLum = mergerLuminosity(era, mwEvo);
    // Observer time: the Galaxy and Andromeda as they were when the light now
    // arriving left them (M31 on its trajectory at its retarded time).
    const tMwRet = G.t - mwDistScene / K / C_LIGHT;
    andromedaOffsetMpc(G.t, m31Mpc);
    let tM31Ret = G.t;
    {
        const k = MPC_KM * K;
        const dx = gcScene[0] + m31Mpc[0] * k - camera.position.x, dy = gcScene[1] + m31Mpc[2] * k - camera.position.y, dz = gcScene[2] - m31Mpc[1] * k - camera.position.z;
        tM31Ret = G.t - Math.hypot(dx, dy, dz) / K / C_LIGHT;
        andromedaOffsetMpc(tM31Ret, m31Mpc);
    }
    // Merger: the disk light the tide has pulled into debris
    // (mergerTides.js) leaves the smooth models; until the simulation has
    // run, a uniform ramp stands in.
    const tides = mergerKeepAt(tMwRet / GYR_S, tM31Ret / GYR_S);
    updateGalaxyVolume(camera, G.t, era, tides ? tides.mwBins : mergeFrac, 1 - mwSprite, mwEvo.passive, advanced);
    updateCosmicLayer(tidesPhot ? mwSprite : 0, tides?.mwTotal);
    if (cosmicView) updateHoleBeacons(camera);
    // one exposure for stars and diffuse light: lowered where the Galaxy's
    // own light would clip (render/galaxyVolume.js, METER_TARGET)
    stellarExposure.value = Math.min(stellarExposure.value, galaxyVolumeExposureCap());
    updateGalaxyPopulation(camera, {
        tSim: G.t, overview: !!G.cosmicOverview, gcScene, exposure: stellarExposure.value, pxScale: viewportSize.pxScale, viewport: [viewportSize.w, viewportSize.h],
        dpr: renderer.getPixelRatio(), maxPointPx: MAX_POINT_PX,
        mwKeep: mwSprite, mergeMorph: mergeFrac, m31Mpc, mwLum,
        mwDiskKeep: tides ? 1 - (1 - tides.mwTotal) * tidesPhot.mwDiskShare : 1 - mergeFrac,
        m31DiskKeep: tides ? tides.m31 : 1 - mergeFrac,
    });
    if (!tidesPhot) {
        const mp = mergerParticipants();
        if (mp) tidesPhot = {
            // The MW sprite's envelope also contains halo light.
            mwDiskShare: MW_DISK_OF_TOTAL / (1 - mp.mw.bulge),
            m31HKpc: mp.m31.hKpc,
            mwL: Math.pow(10, -0.4 * (mp.mw.MV - 4.83)) * MW_DISK_OF_TOTAL, mwBV: mp.mw.bv,
            m31L: Math.pow(10, -0.4 * (mp.m31.MV - 4.83)) * (1 - mp.m31.bulge), m31BV: mp.m31.bv,
        };
    }
    // The first debris frame is at +3.5 Gyr. Warm the worker in advance.
    if (tidesPhot && G.t > GYR_S) startMergerTides({ m31HKpc: tidesPhot.m31HKpc });
    updateMergerTides(camera, { tMwGyr: tMwRet / GYR_S, tM31Gyr: tM31Ret / GYR_S, gcScene, lum: mwLum, red: mergeFrac, phot: tidesPhot });
    // The Sun's point and evolving photosphere: every view, not only near it.
    updateSunView(camera, camera.position.distanceTo(sunPos) / K / PC_KM);
    perfEnd("cosmic.update", cosmicT0, PERF.enabled ? { cosmicView, dist: cam.dist } : null);
    const grT = G.gr ? 1 : 0;
    grB += (grT - grB) * Math.min(1, dtR * 3.4);
    if (Math.abs(grT - grB) < .004) grB = grT;
    const fB = grB;
    updateLargeScaleFlow(advanced, dtR, fB, sunPos);
    updateGravityInspector();
    if (cosmicView) {
        hideVisibleTrajectories();
        hideOrbitalExposure();
        // The local beacon may retain a kpc-view scale after leaving a star.
        // Its normal visibility update lives below this early return.
        moonBeacon.visible = false;
        // Hide the local GPU layer even on the cosmic early-return path.
        updateRiver(advanced, 0, earthV, moonV, sunPos, plPosArr, dtR);
        updateShells(0, 0);
        const cosmicShipD = camera.position.distanceTo(shipG.position);
        const warpScale = warpHullScale(cosmicShipD, Math.min(2.4, Math.max(.012, cosmicShipD * .02)));
        updateShipVisuals(craft, shipG.position, dirV, warpScale, 0, rawDtR, G.paused, shipG.visible, cam.dist, warpRadiusCap());
        const cosmicSpeed = Math.hypot(G.vx, G.vy, G.vz);
        const cosmicCd = camera.position.distanceTo(shipG.position);
        updateCosmologyVectors(oriX, oriY, oriZ, earthX, earthZ, cosmicCd, G.uiMode === "observe" ? 0 : 1);
        if (frameNo % 6 === 0) {
            const focusLight = focusLightTarget();
            updateScaleLadder(cam.dist / K, focusLight?.distKm ?? null, focusLight?.name);
        }
        if (hudDue) {
            renderTimeDock();
            updateExplorerUI();
            updateEvents();
            updateMobileControls(oi, cosmicSpeed, aMag);
            if (!renderQuality.mobile) {
                updateHUD(oi, aMag, mainIn, cosmicSpeed, cosmicSpeed, 1);
                if (fSystem) setHudText(fSystem, activeNebFocus ? nebulaHudSummary(focusNeb) : systemSummary(focusedSystem));
                if (flModeEl) setHudText(flModeEl, "DETAIL");
                if (fFlow) setHudText(fFlow, String(cosmicLod));
                if (fDark) setHudText(fDark, G.darkEnergy ? expansionSpeedLabel(darkEnergySpeedKmS(Math.hypot(G.x, G.y, G.z))) : "OFF");
                if (fHalo && !G.darkMatter) setHudText(fHalo, "OFF");
                hintTick(oi);
            }
        }
        hideNearFieldLabels();
        if (!cabinActive && !VR.active) updateStarLabels(viewportSize.w, viewportSize.h);
        else hideStarLabels();
        arrow.visible = false; flowArrow.visible = false; tipV.visible = false; tipF.visible = false;
        moonSoiRing.visible = false;
        clearBodyPrediction();
        // a supermassive hole's Einstein ring stays pixels wide light-years out
        updateLensingLazy(camera, camera.aspect);
        bloomPass.enabled = false;
        renderFrame(false);
        return;
    }
    updateLensingLazy(camera, camera.aspect);
    const bloomLoadShed = renderQuality.level >= 2 || renderQuality.mobile || shouldGateBloom() ||
        (!bloomForced && G.warp > 86400 && G.gr && grB > .18 && cam.dist > LY_SCENE * .05);
    bloomPass.enabled = !renderQuality.minimal && !bloomDisabled && (cinematic.isPlaying() || bloomForced || !bloomLoadShed) && cam.dist < LY_SCENE * 400;
    if (bloomPass.enabled && !composer) ensurePostProcessing(lensingPass);
    updateBodyShaders(camera, G.t, G.paused ? 0 : presentationExposureSeconds(advanced, rawDtR), _m.om);
    updateOrbitalExposure(camera, advanced, rawDtR, cabinActive || VR.active);
    updateVisibleTrajectories(camera, oi, cabinActive || VR.active);
    // the bodies meter the exposure afresh inside a planetary system: keep
    // the diffuse-light cap on it too (see the cosmic layer above)
    stellarExposure.value = Math.min(stellarExposure.value, galaxyVolumeExposureCap());
    const starsT0 = perfStart();
    updateStars(camera, dtR);
    perfEnd("stars.update", starsT0, PERF.enabled ? { entries: STARS.length, activeStars: ACTIVE_STARS.length } : null);
    // ---- craft pose & adaptive size ----
    craft.quaternion.setFromUnitVectors(upV, dirV);
    const cd = camera.position.distanceTo(shipG.position);
    // In warp the hull keeps one readable screen size at every zoom; the
    // bubble radius follows the same view scale (shipVisuals.js).
    const cs = warpHullScale(cd, scenarioPlaybackActive() ? cd*.035 : Math.min(2.4, Math.max(.012, cd * .02)));
    const shipSpeed = Math.hypot(G.vx, G.vy, G.vz);
    // the direction guides fade by the same rule as the body arrows: the
    // ship's path is its orbit about its primary (oi.r), set against the
    // heading arrow's length
    const shipPathGuide = smooth01(.1, .4, oi.r * K / Math.max(1e-9, cd * .21));
    const directionAlpha = (1 - smooth01(DIR_FADE_START_KMS, DIR_FADE_END_KMS, shipSpeed)) * shipPathGuide;
    const velAngle = shipSpeed > 1e-9 ? Math.atan2(G.vy, G.vx) : G.heading;
    const headingRate = prevHeadingVis === null || dtR <= 0 ? 0 : Math.abs(angleDelta(G.heading, prevHeadingVis)) / dtR;
    const velAngleRate = prevVelAngleVis === null || dtR <= 0 ? 0 : Math.abs(angleDelta(velAngle, prevVelAngleVis)) / dtR;
    prevHeadingVis = G.heading;
    prevVelAngleVis = velAngle;
    const directionVisualActive = (G.uiMode !== "observe" || VR.active) && G.warp <= 600 && headingRate < 7 && velAngleRate < 7;
    craft.scale.setScalar(cs);
    // R follows the orbit distance, which is steady while the camera glides
    // back to the hull after a focus change (cd is not).
    updateShipVisuals(craft, shipG.position, dirV, cs, G.dead || G.landed ? 0 : shipSpeed, rawDtR, G.paused, shipG.visible, cam.dist, warpRadiusCap());
    const shipView = shipPresentation(cd, cs, camera.fov, viewportSize.h);
    craft.visible = shipView.hullAlpha > .001;
    for (const material of craft.userData.fadeMaterials) {
        material.opacity = shipView.hullAlpha;
    }
    dot.scale.setScalar(shipView.markerScale);
    dot.material.opacity = G.dead || scenarioPlaybackActive() ? 0 : shipView.markerAlpha;
    updateHeadingArrow(oriX, oriY, oriZ, dirV, cd, directionVisualActive && !G.dead && !cosmicView && !cabinActive, directionAlpha);
    // This drive emits no combustion plume or expelled reaction mass.
    flame.visible = false;
    exhaust.visible = false;
    // ---- explosion ----
    if (xp.t >= 0) {
        xp.t += dtR;
        for (let i = 0; i < XPN; i++) {
            if (xpLife[i] > 0) {
                xpLife[i] -= dtR;
                xpPos[i * 3] += xpVel[i * 3] * dtR;
                xpPos[i * 3 + 1] += xpVel[i * 3 + 1] * dtR;
                xpPos[i * 3 + 2] += xpVel[i * 3 + 2] * dtR;
                const damp = 1 - .5 * dtR;
                xpVel[i * 3] *= damp; xpVel[i * 3 + 1] *= damp; xpVel[i * 3 + 2] *= damp;
                const a = Math.max(0, Math.min(1, xpLife[i]));
                xpCol[i * 3] = a; xpCol[i * 3 + 1] = a * .65; xpCol[i * 3 + 2] = a * .35;
            } else { xpCol[i * 3] = 0; xpCol[i * 3 + 1] = 0; xpCol[i * 3 + 2] = 0; }
        }
        xpPosAttr.needsUpdate = true;
        xpColAttr.needsUpdate = true;
        xpFlash.scale.setScalar(xpMat.size * 8 * (1 + 7 * xp.t));
        xpFlash.material.opacity = Math.max(0, 1 - xp.t / .7);
        if (xp.t > 3) { explosion.visible = false; xpFlash.visible = false; xp.t = -1; }
    }
    // ---- plasma / aero shake (any atmosphere: Earth, Venus, Mars, giants) ----
    let shake = 0;
    const aero = sampleAero();
    if (aero.aD > 0 && !G.landed && !G.dead) {
        const I = clamp01(aero.aD / 35);
        if (I > .02) {
            plasma.visible = true;
            velV.set(aero.vx, aero.vz || 0, -aero.vy).normalize();
            plasma.position.copy(velV).multiplyScalar(cs * .9);
            plasma.scale.setScalar(cs * (1.6 + 3.4 * I) * (1 + .15 * Math.sin(performance.now() * .05)));
            plasma.material.opacity = Math.min(1, .25 + I);
            shake = I;
        } else plasma.visible = false;
    } else plasma.visible = false;
    let cabinShake = 0;
    if (shake > .03 && !VR.active) {
        // in the cabin the camera sits at cockpit scale: a fixed micro-jitter
        // represents atmospheric buffeting; cam.dist-scaled shake (external zoom)
        // would hurl the world around the window. In VR the same events go
        // to the controllers as haptic rumble — visual shake is nauseating.
        const s = cabinActive ? Math.max(shake, .12) * .004 : Math.max(shake, .12) * cam.dist * .006;
        cabinShake = cabinActive ? Math.max(shake, .12) : 0;
        camera.position.x += (Math.random() - .5) * s;
        camera.position.y += (Math.random() - .5) * s;
        camera.position.z += (Math.random() - .5) * s;
    }
    vrHaptics(0, shake); // no combustion rumble from the field drive
    // ---- trails & prediction ----
    if (!G.paused && !G.dead && advanced > 0) { pushTrail(false); pushJourney(); }
    setJourneyOpacity(.48 * smooth01(40, 320, cd));
    const predEvery = G.warp > 600 ? 48 : G.warp > 60 ? 18 : 8;
    const thrustPredEvery = G.warp > 60 ? 10 : 4;
    if (G.predict && frameNo % (aMag > 0 && G.warp <= 600 ? thrustPredEvery : predEvery) === 0) computePrediction();
    // ---- spacetime river (GPU) ----
    const fRiver = fB * (1 - smooth01(2.0e7, 7.0e7, cam.dist));
    if (PERF.enabled) {
        const riverT0 = performance.now();
        updateRiver(advanced, fB, earthV, moonV, sunPos, plPosArr, dtR, scenarioPlaybackActive() ? GUIDED_RIVER_PRESENTATION : null);
        markPerf("river.update", performance.now() - riverT0, {
            drawCount: river.drawCount || 0,
            computeEvery: river.computeEvery || 1,
            skippedCompute: !!river.skippedCompute,
            renderShed: river.renderShed || 0,
            sourceCount: river.sourceCount || 0,
            starSources: river.starSources || 0,
            starRefreshed: !!river.starRefreshed,
            sinkSources: river.sinkSources || 0,
            texW: river.texW || 0,
            computeMs: river.computeMs || 0,
            vRefRefreshed: !!river.vRefRefreshed,
            vRefCadence: river.vRefCadence || 1,
        });
        const shellsT0 = performance.now();
        updateShells(Math.max(-900, Math.min(river.dtVis ?? advanced, 900)), fRiver);
        markPerf("river.shells", performance.now() - shellsT0, { visible: fRiver > .01 });
    } else {
        updateRiver(advanced, fB, earthV, moonV, sunPos, plPosArr, dtR, scenarioPlaybackActive() ? GUIDED_RIVER_PRESENTATION : null);
        updateShells(Math.max(-900, Math.min(river.dtVis ?? advanced, 900)), fRiver);
    }
    if (fRiver > .01 && hudDue && !renderQuality.mobile) {
        if (flModeEl) setHudText(flModeEl, "INFALL");
        setHudText(fFlow, (flowVel(oriX, oriY, oriZ, moonV.x, moonV.y, moonV.z, fv) * 1000).toFixed(2) + " km/s");
        const deShip = G.darkEnergy ? darkEnergySpeedKmS(Math.hypot(G.x, G.y, G.z)) : 0;
        setHudText(fDark, G.darkEnergy ? expansionSpeedLabel(deShip) : "OFF");
    }
    moonSoiRing.visible = fRiver > .01 && !WORLD.moonDestroyed;
    moonSoiRing.material.opacity = fRiver * (.14 + .1 * Math.sin(performance.now() * .002));
    // min-size beacon (same rule as planet moons' moonGlows): the Moon mesh
    // is a sub-10-px unlit crescent at Earth-survey framings, so the MOON
    // label floated over nothing (zoom-ladder earth-60)
    {
        const dMoonCam = camera.position.distanceTo(moonV);
        moonBeacon.scale.setScalar(Math.max(R_MOON * K * 1.4, dMoonCam * .006));
        moonBeacon.visible = !WORLD.moonDestroyed && !cosmicView && dMoonCam > 150;
    }
    // ---- velocity & flow vectors (one shared scale) ----
    velV.set(G.vx, G.vz, -G.vy);
    const sp = shipSpeed;
    let kVLoc = sp;
    // In warp these show the rest-frame field at the hull, which changes every
    // frame at superluminal speed; the river already draws the ship-chart flow.
    const warpHidesVectors = WARP.enabled && shipVisuals.bubble.presence > .05;
    if (directionVisualActive && !warpHidesVectors && sp > 1e-9 && !G.dead && !cosmicView && !cabinActive) {
        const dMo = oi.rM * K;
        const qLoc = fRiver * (1 - smooth01(14, 56, dMo));
        const lvx = G.vx - qLoc * _m.vmx, lvy = G.vy - qLoc * _m.vmy, lvz = G.vz;
        const kV = Math.hypot(lvx, lvy, lvz);
        kVLoc = kV;
        speedColor(kV, arrC);
        arrow.material.color.setRGB(arrC[0], arrC[1], arrC[2]);
        arrow.material.opacity = .92 * directionAlpha;
        const SCL = cd * .06, MAXL = cd * .55;
        const aL = Math.min(MAXL, SCL * kV) / Math.max(1e-9, kV);
        arrPos[0] = oriX; arrPos[1] = oriY; arrPos[2] = oriZ;
        arrPos[3] = oriX + lvx * aL; arrPos[4] = oriY + lvz * aL; arrPos[5] = oriZ - lvy * aL;
        arrAttr.needsUpdate = true;
        arrow.visible = directionAlpha > .03;
        tipV.visible = directionAlpha > .03;
        tipV.position.set(arrPos[3], arrPos[4], arrPos[5]);
        tipV.scale.setScalar(cd * .013);
        tipV.material.color.setRGB(arrC[0], arrC[1], arrC[2]);
        tipV.material.opacity = directionAlpha;
        if (fRiver > .02) {
            const kF = flowVel(oriX, oriY, oriZ, moonV.x, moonV.y, moonV.z, fv) * 1000;
            const fL = Math.min(MAXL, SCL * kF) / Math.max(1e-12, kF * .001);
            flArrPos[0] = oriX; flArrPos[1] = oriY; flArrPos[2] = oriZ;
            flArrPos[3] = oriX + fv[0] * fL;
            flArrPos[4] = oriY + fv[1] * fL;
            flArrPos[5] = oriZ + fv[2] * fL;
            flArrAttr.needsUpdate = true;
            flowArrow.material.opacity = .95 * fRiver * shipPathGuide;
            flowArrow.visible = shipPathGuide > .03;
            tipF.visible = shipPathGuide > .03;
            tipF.position.set(flArrPos[3], flArrPos[4], flArrPos[5]);
            tipF.scale.setScalar(cd * .013);
            tipF.material.opacity = fRiver * shipPathGuide;
            updateCosmologyVectors(oriX, oriY, oriZ, earthX, earthZ, cd, fRiver);
        } else { flowArrow.visible = false; tipF.visible = false; hideCosmologyArrows(); }
    } else {
        arrow.visible = false; flowArrow.visible = false;
        tipV.visible = false; tipF.visible = false;
        hideCosmologyArrows();
    }
    updateFocusVelocityVector(cabinActive || cosmicView || (G.uiMode === "observe" && !VR.active) ? 0 : 1);
    // ---- ambient audio ----
    if (frameNo % 20 === 0) {
        ambientPos.wx = eph.earthX + G.x;
        ambientPos.wy = eph.earthY + G.y;
        ambientPos.wz = G.z;
        if (thrustGain?.context) initAmbient(thrustGain.context);
        updateAmbient(ambientPos, dtR, G.muted, G.warp);
    }
    // ---- HUD & labels ----
    const hudT0 = perfStart();
    const hudUpdateT0 = perfStart();
    if (frameNo % 6 === 0) {
        const focusLight = focusLightTarget();
        updateScaleLadder(cam.dist / K, focusLight?.distKm ?? null, focusLight?.name);
    }
    if (hudDue) {
        renderTimeDock();
        updateExplorerUI();
        updateEvents();
        if (!renderQuality.mobile) {
            updateHUD(oi, aMag, mainIn, sp, kVLoc, fRiver);
            if (fSystem) setHudText(fSystem, activeNebFocus ? nebulaHudSummary(focusNeb) : systemSummary(focusedSystem));
            const va = Math.atan2(G.vy, G.vx);
            const moving = Math.hypot(G.vx, G.vy) > 1e-4;
            drawAttitude(G.heading, va, moving);
            if (navReadEl) {
                const hdg = Math.round(((G.heading * 180 / Math.PI) % 360 + 360) % 360);
                let d = va - G.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
                setHudText(navReadEl, moving
                    ? "HDG " + hdg + "° · PRO Δ" + Math.round(Math.abs(d) * 180 / Math.PI) + "°"
                    : "HDG " + hdg + "° · PRO —");
            }
        }
        updateMobileControls(oi, sp, aMag);
        if (!renderQuality.mobile) hintTick(oi);
    }
    perfEnd("hud.update", hudUpdateT0, PERF.enabled ? { hudDue, hudEvery, mobile: renderQuality.mobile } : null);
    if (cabinActive) {
        const fuelWarn = !G.infinite && G.fuel < FUEL_DV0 * .15;
        const altWarn = !G.landed && oi.r - oi.R < 25;
        const cockpitUpdateT0 = perfStart();
        updateCockpit(dtR, sunDirW, G.heading, aMag, G.boost,
            { AP: AP.mode !== "off", ALT: altWarn, FUEL: fuelWarn, WARP: G.warp > 600 }, cabinShake);
        perfEnd("cockpit.update", cockpitUpdateT0);
        const cockpitInstrumentsT0 = perfStart();
        updateInstruments(oi, eph);
        perfEnd("cockpit.instruments", cockpitInstrumentsT0);
        setLeverThrottle(G.throttle);
        if (cockpitCam.aspect !== camera.aspect) setCockpitAspect(camera.aspect);
    }
    if (!renderQuality.mobile && frameNo % 5 === 0) updateEscapeTracker(oi);
    const w = viewportSize.w, h = viewportSize.h;
    const labelsSuppressed = cabinActive || VR.active;
    const starLabelsT0 = perfStart();
    const starLabelState = labelsSuppressed ? (hideStarLabels(), { showStarLabels: false, starLabelsDue: false, starLabelBatch: 0 }) : updateStarLabels(w, h);
    const { showStarLabels, starLabelsDue, starLabelBatch } = starLabelState;
    perfEnd("hud.starLabels", starLabelsT0, PERF.enabled ? { showStarLabels, starLabelsDue, starLabelBatch } : null);
    if (cosmicView || cabinActive || VR.active || renderQuality.mobile) {
        hoverTipEl.style.display = "none";
        hovLine.visible = false; hovCone.visible = false;
    } else {
        const hoverT0 = perfStart();
        updateHover(w, h);
        perfEnd("hud.hover", hoverT0, PERF.enabled ? { lastPtr: !!lastPtr, labelHover: labelHoverTarget !== BODY_NONE } : null);
    }
    const bodyPredEvery = G.warp > 600 ? 240 : G.warp > 60 ? 150 : 120;
    if (!G.predict && lockedBodyTarget !== BODY_NONE && !bodyPredHiddenForPredictOff) {
        clearBodyPrediction();
        bodyPredHiddenForPredictOff = true;
    }
    if (G.predict && !cosmicView && lockedBodyTarget !== BODY_NONE &&
        (bodyPredHiddenForPredictOff || frameNo % bodyPredEvery === 0)) {
        bodyPredHiddenForPredictOff = false;
        if (lockedBodyTarget !== BODY_NONE && isTargetDestroyed(lockedBodyTarget)) unlockBodyPrediction();
        if (lockedBodyTarget !== BODY_NONE) computeBodyPrediction(lockedBodyTarget, true);
    }
    if (cosmicView) {
        nearLabelsReady = false;
        hideLabel(lblE); hideLabel(lblM); hideLabel(lblS); hideLabel(lblO);
        for (let i = 0; i < PL.length; i++) hideLabel(plLabels[i]);
        for (let i = 0; i < MOONS.length; i++) hideLabel(moonLabels[i]);
        for (let i = 0; i < BH_MAX; i++) { setLabelDisplay(bhLabels[i], "none"); hideLabel(bhLabels[i]); }
        clearBodyPrediction();
        renderFrame(false);
        finishFramePerf(frameT0, dtR, rawDtR, dtRCap, cosmicView, cabinActive);
        return;
    }
    if (labelsSuppressed) {
        const nearLabelT0 = perfStart();
        if (nearLabelsReady) hideNearFieldLabels();
        perfEnd("labels.near", nearLabelT0, PERF.enabled ? {
            skipped: true,
            cabin: cabinActive,
            vr: VR.active,
            mobile: renderQuality.mobile,
        } : null);
        perfEnd("hud.labels", hudT0, PERF.enabled ? {
            hudDue,
            hudEvery,
            nearLabelsDue: false,
            labelEvery: 0,
            showStarLabels,
            starLabelsDue,
            starLabelBatch,
            cabin: cabinActive,
            vr: VR.active,
            bh: BH.n,
        } : null);
        renderFrame(cabinActive);
        finishFramePerf(frameT0, dtR, rawDtR, dtRCap, cosmicView, cabinActive);
        return;
    }
    const labelEvery = nearLabelCadence();
    const nearLabelsDue = !nearLabelsReady || frameNo % labelEvery === 0;
    const nearLabelT0 = perfStart();
    let planetLabelCount = 0, bhLabelCount = 0;
    if (nearLabelsDue) {
        labelSlots.length = 0;
        if (WORLD.earthDestroyed) hideLabel(lblE); else putUnlessCrowded(lblE, earthG.position, -8, w, h);
        if (WORLD.sunDestroyed || camera.position.distanceTo(sunCore.position) < SUN_RADIUS * 18) hideLabel(lblS);
        else putUnlessCrowded(lblS, sunCore.position, -8, w, h);
        if (WORLD.moonDestroyed) hideLabel(lblM); else putUnlessCrowded(lblM, moon.position, -8, w, h);
        for (let i = 0; i < PL.length; i++) {
            if (WORLD.plDestroyed[i]) hideLabel(plLabels[i]);
            else { putUnlessCrowded(plLabels[i], plGroups[i].position, -8, w, h); planetLabelCount++; }
        }
        if (G.dead || !shipG.visible) hideLabel(lblO);
        else {
            // Keep the body label. Offset the small navigation callout instead.
            for (const offset of [-22, -40, 24, -66, 50]) {
                if (putUnlessCrowded(lblO, shipG.position, offset, w, h)) break;
            }
        }
        for (let i = 0; i < MOONS.length; i++) {
            const m = MOONS[i];
            const showMoon = !WORLD.plDestroyed[m.p] && moonGroups[i].visible &&
                (focusMoon === i || camera.position.distanceTo(moonGroups[i].position) < MOON_LABEL_DIST(i));
            if (showMoon) putUnlessCrowded(moonLabels[i], moonGroups[i].position, -7, w, h);
            else hideLabel(moonLabels[i]);
        }
        for (let i = 0; i < BH_MAX; i++) {
            const showBHLabel = i < BH.n;
            if (!showBHLabel) {
                setLabelDisplay(bhLabels[i], "none");
                hideLabel(bhLabels[i]);
            }
            else {
                setLabelDisplay(bhLabels[i], "block");
                const bhText = "BH " + (i + 1);
                if (bhLabels[i].textContent !== bhText) bhLabels[i].textContent = bhText;
                putUnlessCrowded(bhLabels[i], bhScenePos(i, _bhLabelPos), -10, w, h);
                bhLabelCount++;
            }
        }
        if (scenarioPlaybackActive()) {
            hideNearFieldLabels();
            labelSlots.length = 0;
            putUnlessCrowded(plLabels[3], plGroups[3].position, -8, w, h);
        }
        nearLabelsReady = true;
    }
    perfEnd("labels.near", nearLabelT0, PERF.enabled ? { nearLabelsDue, labelEvery, mobile: renderQuality.mobile, planetLabelCount, bhLabelCount } : null);
    perfEnd("hud.labels", hudT0, PERF.enabled ? {
        hudDue,
        hudEvery,
        nearLabelsDue,
        labelEvery,
        showStarLabels,
        starLabelsDue,
        starLabelBatch,
        cabin: cabinActive,
        vr: VR.active,
        bh: BH.n,
    } : null);
    renderFrame(cabinActive);
    finishFramePerf(frameT0, dtR, rawDtR, dtRCap, cosmicView, cabinActive);
}
// setAnimationLoop lets WebXR sessions drive the frame callback when presenting.
const firstFrameT0 = perfStart();
// Readiness means controls are wired. Do not synchronously render a restored
// scene before exposing them; the animation loop delivers the first frame.
perfEnd("startup.firstFrame", firstFrameT0, { deferred: true });
clock.start();
window.__AP_READY = true;
window.dispatchEvent(new Event("artemis:startup-ready"));
requestEarthNightTexture(renderQuality.mobile ? 3600 : 2400);
if (!renderQuality.mobile && new URLSearchParams(location.search).get("cockpitwarm") === "1") scheduleCockpitWarmup(4200);
scheduleDeferredRealSkyLoad();
renderer.setAnimationLoop(frame);
