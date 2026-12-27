import { foreignCameraStars } from './render/foreignStarField.js';
import * as THREE from "three";
import { STARS, K, LY_SCENE, MU_S } from "./constants.js";
import { CURATED_PHOTOMETRY } from "./render/curatedPhotometry.js";
import { photosphereMaterial } from "./render/planetAppearance.js";
import { stellarExposure, linearStarColor, meteredSkyExposure, updatePhotosphereAppearance } from "./render/stellarAppearance.js";
import { stellarSurfaceTemperature } from "./render/stellarSurfaceProfile.js";
import { teffToRGB, bvToTeff, absMagVFromL } from "./render/viewBrightness.js";
import { makeStarPointMaterial, starPointAlpha } from "./render/starPointMaterial.js";
import { curatedAbsMagV, holdCatalogRow } from "./render/catalogStars.js";
import { dotTexture } from "./textures.js";
import { renderQuality, scene, camera, viewportSize } from "./scene.js";
import { smooth01 } from "./format.js";
import { getExploredHost } from "./universe/exploredSystem.js";
import { ACTIVE_STARS, activeStarsTime, activeStarsExactTime, activeForeignStarsStamp, activeStarSetRevision } from "./universe/activeStars.js";
import { applyTerrellToMaterial } from "./relView.js";
import { holeRoot, makeHoleOptics, updateHoleOptics } from "./holeOptics.js";
import { namedHoleAppearance } from "./render/holeAppearance.js";
import { G } from "./state.js";

// Physical renderings for the named stellar destinations and the active stars
// around the ship: each star gets a photosphere mesh that appears as its disk
// resolves; black holes share analytic optics with source-specific accretion.
// The unresolved point of a curated star is its row in the curated point
// layer (render/catalogStars.js). Every procedural star of the active
// neighbourhood (galaxy.js's local tier, the ball the resolved field leaves
// to it) is a point of the same shared material at its live position
// (syncActiveProceduralPoints). An active catalog star carries its own point
// at its live position while its static catalog point steps aside. So every
// star is drawn by exactly one point.
// Orbit-relative surface transforms retain detail at distant compact objects;
// authoritative physics remains in world coordinates.

const entries = [];
const starRGB = [1,1,1];
const entryById = new Map();
const hexRgba = (hex, a) => "rgba(" + ((hex >> 16) & 255) + "," + ((hex >> 8) & 255) + "," + (hex & 255) + "," + a + ")";
const ACTIVE_VISUAL_MAX = 48;
const ACTIVE_VISUAL_RADIUS = LY_SCENE * .24;
const ACTIVE_VISUAL_SYNC_S = .12;
const ACTIVE_VISUAL_MOVE_SYNC = ACTIVE_VISUAL_RADIUS * .04;
// build/show the named-star visuals as soon as their labels appear (so you never
// see a label with no star under it); only the true LEO/solar near-field skips them
const LOCAL_VISUAL_SKIP_R = LY_SCENE * .0008;
let localVisualsHidden = false;
let namedStarsBuilt = false;
const forceNamedStarVisuals = new URLSearchParams(location.search).get("starvisuals") === "1";
const seg = (desktop, mobile) => renderQuality.mobile ? mobile : desktop;
const sphere = (r, desktopW, desktopH, mobileW, mobileH) =>
    new THREE.SphereGeometry(r, seg(desktopW, mobileW), seg(desktopH, mobileH));

function starVisualId(star) {
    if (star.id) return star.id;
    if (star.hygIndex !== undefined) return "hyg:" + star.hygIndex;
    return star.name;
}

// Label consumers read the rendered point and resolved-disk visibility
// (refreshed by updateStars). A resolved photosphere remains a visible target
// when its point has faded out.
export function starVisualAlpha(star) {
    const entry = entryById.get(starVisualId(star));
    if (!entry) return 0;
    if (entry.star.bh) return entry.g.visible ? 1 : 0;
    return entry.alpha;
}

let activePointMaterial = null;
function activeStarPoint(absMag, tempK, radiusKm) {
    activePointMaterial ||= makeStarPointMaterial({ radius: true });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(3), 3));
    geo.setAttribute("absMag", new THREE.BufferAttribute(new Float32Array(1), 1));
    geo.setAttribute("teffK", new THREE.BufferAttribute(new Float32Array(1), 1));
    geo.setAttribute("radiusKm", new THREE.BufferAttribute(new Float32Array(1), 1));
    const pt = new THREE.Points(geo, activePointMaterial);
    pt.frustumCulled = false;
    pt.renderOrder = -3;
    setActivePointPhotometry(pt, absMag, tempK, radiusKm);
    return pt;
}
const _ptColor = new THREE.Color();
function setActivePointPhotometry(pt, absMag, tempK, radiusKm) {
    const a = pt.geometry.attributes;
    a.absMag.array[0] = Number.isFinite(absMag) ? absMag : 99;
    a.teffK.array[0] = tempK || 5800;
    a.radiusKm.array[0] = radiusKm || 0;
    linearStarColor(teffToRGB(tempK || 5800, starRGB), _ptColor);
    a.color.array[0] = _ptColor.r; a.color.array[1] = _ptColor.g; a.color.array[2] = _ptColor.b;
    a.absMag.needsUpdate = a.teffK.needsUpdate = a.radiusKm.needsUpdate = a.color.needsUpdate = true;
}
function activeAbsMagV(star, tempK) {
    if (Number.isFinite(star.absMag)) return star.absMag;
    return star.lumSolar > 0 ? absMagVFromL(star.lumSolar, tempK || 5800) : NaN;
}

function collectMaterialTextures(material, textures) {
    if (!material) return;
    const mats = Array.isArray(material) ? material : [material];
    for (const mat of mats) {
        for (const key in mat) {
            const value = mat[key];
            if (value?.isTexture) textures.add(value);
        }
        if (mat.uniforms) {
            for (const key in mat.uniforms) {
                const value = mat.uniforms[key]?.value;
                if (value?.isTexture) textures.add(value);
            }
        }
    }
}

function disposeMaterial(material) {
    if (!material) return;
    const mats = Array.isArray(material) ? material : [material];
    for (const mat of mats) mat.dispose();
}

function disposeStarVisual(entry) {
    const textures = new Set();
    entry.g.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material === activePointMaterial) return;
        collectMaterialTextures(obj.material, textures);
        disposeMaterial(obj.material);
    });
    for (const texture of textures) texture.dispose();
}

export function addStarVisual(star) {
    const id = starVisualId(star);
    let existing = entryById.get(id);
    if (existing && existing.isHole !== !!star.bh) {
        existing.g.removeFromParent(); disposeStarVisual(existing);
        entries.splice(entries.indexOf(existing),1); entryById.delete(id); existing=null;
    }
    if (existing) {
        existing.star = star;
        if (existing.photosphere) existing.photosphere.frustumCulled = !star.galaxyId;
        if (star.tempK > 0 && existing.photosphere) {
            existing.tempK = star.tempK;
            linearStarColor(teffToRGB(star.tempK, starRGB), existing.photosphere.material.color);
            updatePhotosphereAppearance(existing.photosphere.material, star);
        }
        const m = existing.active ? activeAbsMagV(star, existing.tempK) : curatedAbsMagV(star);
        if (Number.isFinite(m)) existing.absMag = m;
        if (existing.point) setActivePointPhotometry(existing.point, existing.absMag, existing.tempK, star.R);
        return existing;
    }
    const g = new THREE.Group();
    let disk = null;
    let photosphere = null;
    let optics = null;
    const photometry = CURATED_PHOTOMETRY[star.name];
    const tempK = stellarSurfaceTemperature(star, photometry) || (Number.isFinite(star.bv) ? bvToTeff(star.bv) : null);
    const active = !!(star.procedural || star.activeCatalog || star.formedStar);
    const absMag = active ? activeAbsMagV(star, tempK) : curatedAbsMagV(star);
    if (star.bh) {
        optics = makeHoleOptics();
        g.add(optics.shadow, optics.ring, optics.disk, optics.jet);
        g.userData.appearance = namedHoleAppearance(star).label;
    } else {
        const color = tempK ? linearStarColor(teffToRGB(tempK, starRGB)) : new THREE.Color(star.color);
        photosphere = new THREE.Mesh(sphere(star.R * K, 64, 48, 32, 24), applyTerrellToMaterial(photosphereMaterial(color, null, { ...star, tempK })));
        photosphere.name = star.name + " photosphere";
        // The bounded active-visual/LOD gates still own visibility. A global
        // CPU frustum can reject an M31 surface before its split view transform.
        photosphere.frustumCulled = !star.galaxyId;
        g.userData.appearance = photosphere.material.userData.photosphere.profile.provenance;
        g.add(photosphere);
    }
    const glow = star.bh
        ? new THREE.Sprite(new THREE.SpriteMaterial({
            map: dotTexture(hexRgba(star.color, 1), hexRgba(star.color, .4)),
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .9,
        }))
        : null;
    if (glow) g.add(glow);
    const point = !star.bh && star.formedStar ? activeStarPoint(absMag, tempK, star.R) : null;
    if (point) g.add(point);
    g.position.set(star.x * K, (star.z || 0) * K, -star.y * K);
    // a hole's own light sits at the lens: drawn unbent after it (lensing.js)
    (star.bh ? holeRoot : scene).add(g);
    const entry = { g, glow, point, disk, optics, photosphere, tempK, absMag, star, id, active, isHole:!!star.bh, initialRadiusKm:star.R, alpha: 0 };
    entries.push(entry);
    entryById.set(id, entry);
    return entry;
}

function buildNamedStarVisuals() {
    if (namedStarsBuilt) return;
    for (const star of STARS) addStarVisual(star);
    namedStarsBuilt = true;
}

export function buildStars() {
    if (forceNamedStarVisuals) buildNamedStarVisuals();
}

const _procPos = new THREE.Vector3();
const _lastActiveVisualSync = new THREE.Vector3();
let activeVisualSynced = false, activeVisualRevision = -1;
let activeVisualSyncAge = Infinity, lastExploredVisualId = "";
const activeVisualKeep = new Set();
const activeVisualCands = [];
const activeVisualSeen = new Set();
function syncActiveStarVisuals(camera, dtR = 0) {
    const exploredHost = getExploredHost();
    const exploredId = exploredHost ? starVisualId(exploredHost) : "";
    activeVisualSyncAge += dtR;
    // A new active set can replace a binary record before the next visual
    // discovery pass. Keep existing photospheres on the live force sources.
    if (activeVisualRevision !== activeStarSetRevision()) {
        activeVisualRevision = activeStarSetRevision();
        for (const star of ACTIVE_STARS) if (star.binary || star.companionOf) {
            const entry = entryById.get(star.id);
            if (entry) entry.star = star;
        }
    }
    const moved = activeVisualSynced ? camera.position.distanceTo(_lastActiveVisualSync) : Infinity;
    if (activeVisualSyncAge < ACTIVE_VISUAL_SYNC_S && moved < ACTIVE_VISUAL_MOVE_SYNC && exploredId === lastExploredVisualId) return;
    activeVisualKeep.clear();
    activeVisualCands.length = 0;
    activeVisualSeen.clear();
    for (const star of [...ACTIVE_STARS, ...foreignCameraStars()]) {
        const visualId = starVisualId(star);
        if (activeVisualSeen.has(visualId)) continue;
        activeVisualSeen.add(visualId);
        if (!star.procedural && !star.activeCatalog && !star.formedStar) continue;
        _procPos.set(star.x * K, (star.z || 0) * K, -star.y * K);
        const d = camera.position.distanceTo(_procPos);
        if (d < ACTIVE_VISUAL_RADIUS || (star.formedStar && G.focus === 'neb:'+star.nebulaIndex)) activeVisualCands.push({ star, d, id: starVisualId(star) });
    }
    // Keep one selected dynamic host visible even after ship-centred active
    // streaming drops it. This is render-only and stays within the same cap;
    // it cannot add the remote host to the ship's local gravity selection.
    if (exploredHost && (exploredHost.procedural || exploredHost.activeCatalog || exploredHost.formedStar)) {
        const existing = activeVisualCands.find(candidate => candidate.id === exploredId);
        if (existing) existing.d = -1;
        else activeVisualCands.push({ star: exploredHost, d: -1, id: exploredId });
    }
    activeVisualCands.sort((a, b) => a.d - b.d);
    for (let i = 0; i < activeVisualCands.length && i < ACTIVE_VISUAL_MAX; i++) {
        activeVisualKeep.add(activeVisualCands[i].id);
        addStarVisual(activeVisualCands[i].star);
    }
    for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i];
        if ((!e.star.procedural && !e.star.activeCatalog && !e.star.formedStar) || activeVisualKeep.has(e.id)) continue;
        e.g.removeFromParent();
        disposeStarVisual(e);
        entryById.delete(e.id);
        entries.splice(i, 1);
    }
    _lastActiveVisualSync.copy(camera.position);
    activeVisualSynced = true;
    activeVisualSyncAge = 0;
    lastExploredVisualId = exploredId;
}

// All procedural and HYG active stars as one point layer, re-synced whenever the
// active set or its evaluation time changes. Camera-relative offsets keep
// float32 precision independent of the distance to the Sun.
const activeProc = { mesh: null, capacity: 0, sig: "", hasBinary: false, positionTime: NaN };
const pooledCatalogRows = new Set();
export function syncActiveProceduralPoints() {
    const pointStars = [...ACTIVE_STARS];
    const explored = getExploredHost();
    if (explored?.activeCatalog && !pointStars.some(s => s.id === explored.id)) pointStars.push(explored);
    const n0 = pointStars.length;
    const sig = activeStarSetRevision() + ":" + (explored?.id || "") + ":" + activeForeignStarsStamp() + ":" + activeStarsTime() + ":" + n0 + ":" + (n0 ? pointStars[0].id || pointStars[0].name : "") + ":" + (n0 ? pointStars[n0 - 1].id || pointStars[n0 - 1].name : "");
    if (sig === activeProc.sig) {
        const orbitalMotion = activeProc.hasBinary && activeProc.positionTime !== activeStarsExactTime();
        if (activeProc.mesh && (orbitalMotion || !activeProc.mesh.position.equals(camera.position))) placeActivePoints(pointStars);
        return;
    }
    activeProc.sig = sig;
    activeProc.hasBinary = pointStars.some(star => star.binary);
    let n = 0;
    const nextRows = new Set();
    for (const s of pointStars) {
        if ((s.procedural || s.activeCatalog) && !s.bh) n++;
        if (s.activeCatalog) nextRows.add(s.hygIndex);
    }
    // Active HYG points use the exact CPU source position well before a close
    // approach; the GPU's float32 background is never a second local source.
    for (const row of pooledCatalogRows) if (!nextRows.has(row)) holdCatalogRow(row, false);
    for (const row of nextRows) if (!pooledCatalogRows.has(row)) holdCatalogRow(row, true);
    pooledCatalogRows.clear(); for (const row of nextRows) pooledCatalogRows.add(row);
    if (!activeProc.mesh || n > activeProc.capacity) {
        if (activeProc.mesh) { scene.remove(activeProc.mesh); activeProc.mesh.geometry.dispose(); }
        const cap = Math.max(64, Math.ceil(n * 1.5));
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
        geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
        geo.setAttribute("absMag", new THREE.BufferAttribute(new Float32Array(cap), 1));
        geo.setAttribute("teffK", new THREE.BufferAttribute(new Float32Array(cap), 1));
        geo.setAttribute("radiusKm", new THREE.BufferAttribute(new Float32Array(cap), 1));
        activePointMaterial ||= makeStarPointMaterial({ radius: true });
        activeProc.mesh = new THREE.Points(geo, activePointMaterial);
        activeProc.mesh.name = "active procedural stars"; // includes exact active HYG points
        activeProc.mesh.frustumCulled = false;
        activeProc.mesh.renderOrder = -3;
        activeProc.capacity = cap;
        scene.add(activeProc.mesh);
    }
    const a = activeProc.mesh.geometry.attributes;
    let i = 0;
    for (const s of pointStars) {
        if ((!s.procedural && !s.activeCatalog) || s.bh) continue;

        const teff = s.tempK || 5800;
        const m = activeAbsMagV(s, teff);
        a.absMag.array[i] = Number.isFinite(m) ? m : 99;
        a.teffK.array[i] = teff;
        a.radiusKm.array[i] = s.R || 0;
        linearStarColor(teffToRGB(teff, starRGB), _ptColor);
        a.color.array[i * 3] = _ptColor.r; a.color.array[i * 3 + 1] = _ptColor.g; a.color.array[i * 3 + 2] = _ptColor.b;
        i++;
    }
    placeActivePoints(pointStars);
    activeProc.mesh.geometry.setDrawRange(0, i);
    for (const key of ["position", "color", "absMag", "teffK", "radiusKm"]) a[key].needsUpdate = true;
}

function placeActivePoints(stars) {
    activeProc.positionTime = activeStarsExactTime();
    const attr = activeProc.mesh.geometry.attributes.position;
    const cx = camera.position.x / K, cy = -camera.position.z / K, cz = camera.position.y / K;
    let i = 0;
    for (const s of stars) {
        if ((!s.procedural && !s.activeCatalog) || s.bh) continue;
        attr.array[i * 3] = (s.x - cx) * K;
        attr.array[i * 3 + 1] = ((s.z || 0) - cz) * K;
        attr.array[i * 3 + 2] = -(s.y - cy) * K;
        i++;
    }
    activeProc.mesh.position.copy(camera.position);
    attr.needsUpdate = true;
}

// A black hole's own light and its sky beacon: a fixed-angle marker that
// finds it from afar. A supermassive hole's beacon gives way to the nucleus
// the Galaxy model draws around it (the Central Molecular Zone resolves
// inside ~10 kly): a lit marker there would cover it.
function updateHoleVisual(e, d, cameraSolarDistance) {
    const local = 1 - smooth01(LY_SCENE * .015, LY_SCENE * .16, d);
    const nucleus = e.star.mass > 1e5 ? smooth01(LY_SCENE * 5000, LY_SCENE * 12000, d) : 1;
    const skyBeacon = smooth01(LY_SCENE * .0006, LY_SCENE * .02, cameraSolarDistance) * nucleus;
    const alpha = Math.max(.82 * local, .85 * skyBeacon);
    e.g.visible = alpha > .012;
    const rsU = e.star.rs * K;
    // Search guide gives way to physical optics before the hole resolves.
    e.glow.material.opacity = alpha * smooth01(80, 220, d / rsU);
    const localScale = Math.min(rsU * 14, Math.max(rsU * 2.2, d * .002));
    e.glow.scale.setScalar(Math.max(localScale, d * .0075 * skyBeacon));
    const profile = namedHoleAppearance(e.star);
    updateHoleOptics(e.optics, {
        ...profile, rsKm:e.star.rs, muKm3:e.star.mass*MU_S, t:G.t, frameDt:G.paused?0:G.warp/60,
        axisX:.16, axisY:.95, axisZ:.27, jetLenKm:0, jetI:0,
    });
}
// Cosmic frames skip updateStars (the near-field renderer) except at the
// label cadence; the holes' beacons still follow the camera every frame, or
// they keep a stale size and brightness from an earlier view.
export function updateHoleBeacons(camera) {
    const cameraSolarDistance = camera.position.length();
    for (const e of entries) {
        if (!e.star.bh) continue;
        e.g.position.set(e.star.x * K, (e.star.z || 0) * K, -e.star.y * K);
        updateHoleVisual(e, camera.position.distanceTo(e.g.position), cameraSolarDistance);
    }
}

export function updateStars(camera, dtR) {
    syncActiveProceduralPoints();
    const cameraSolarDistance = camera.position.length();
    if (cameraSolarDistance < LOCAL_VISUAL_SKIP_R) {
        if (!localVisualsHidden) {
            for (const e of entries) e.g.visible = false;
            localVisualsHidden = true;
        }
        // Active stars keep their points (their catalog rows are held):
        // only the photosphere meshes are skipped this close to the Sun.
        for (const e of entries) {
            if (!e.point) continue;
            e.g.position.set(e.star.x * K, (e.star.z || 0) * K, -e.star.y * K);
            e.g.visible = true;
            e.photosphere.visible = false;
        }
        activeVisualSyncAge = Infinity;
        return;
    }
    buildNamedStarVisuals();
    localVisualsHidden = false;
    syncActiveStarVisuals(camera, dtR);
    for (const e of entries) {
        if (e.star.bh) continue;
        e.g.position.set(e.star.x * K, (e.star.z || 0) * K, -e.star.y * K);
        stellarExposure.value = Math.min(stellarExposure.value, meteredSkyExposure(camera, e.g.position, e.star.R * K));
    }
    const pxScale = viewportSize.pxScale;
    for (const e of entries) {
        e.g.position.set(e.star.x * K, (e.star.z || 0) * K, -e.star.y * K);
        const d = camera.position.distanceTo(e.g.position);
        if (!e.star.bh) {
            // The point (catalogStars.js curated layer, or e.point for an
            // active star) fades 0.75 -> 3 px as the photosphere resolves.
            const rScene = e.star.R * K;
            if (e.star.galaxyId) {
                const surface = e.photosphere.material.userData.photosphere;
                surface.uniforms.uSurfaceGain.value = surface.profile.opticalGain * e.star.galaxyLight;
                e.absMag = activeAbsMagV(e.star, e.tempK);
            }
            e.photosphere.scale.setScalar(e.star.R / e.initialRadiusKm);
            const radiusPx = rScene * pxScale / Math.max(rScene, d);
            const disk = THREE.MathUtils.smoothstep(radiusPx, .75, 3);
            e.photosphere.visible = radiusPx > .3;
            e.g.visible = e.photosphere.visible || !!e.point;
            e.alpha = Math.max(Number.isFinite(e.absMag) ? starPointAlpha(e.absMag, d, e.star.R, stellarExposure.value, pxScale) : 0, e.photosphere.visible ? disk : 0);
        } else updateHoleVisual(e, d, cameraSolarDistance);
        if (e.disk) e.disk.rotation.z += dtR * .05;
    }
}
