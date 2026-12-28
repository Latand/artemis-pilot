import { readFileSync, statSync } from "node:fs";
import { HYG_PHYSICAL_STARS } from "../src/generated/hygPhysicalStars.js";
import { cachedHygCatalogData, loadHygCatalogData, rememberHygCatalogData } from "../src/universe/catalogData.js";
// The active-star graph reaches the browser debug handles in state.js.
// Set up the same Node host as smoke-catalog-motion before evaluating it.
globalThis.window ??= {};
const {
  findExistingCatalogStar,
  activeNeighborhoodRows,
  restorePromotedCatalogStars,
  searchCatalogLabels,
  serializePromotedCatalogStars,
  starFromCatalogRecord,
} = await import("../src/catalogSearch.js");
import { STARS } from "../src/constants.js";
const {
  ACTIVE_STAR_CONFIG,
  ACTIVE_STARS,
  activeStarForFocus,
  activeStarStats,
  hygCatalogFocusValue,
  refreshActiveStars,
} = await import("../src/universe/activeStars.js");
const {
  hygCatalogStats,
  hygStarById,
  registerHygCatalog,
  sampleHygStarsNear,
} = await import("../src/universe/hygActiveCatalog.js");
const { strongestActiveStarWell } = await import("../src/universe/starDominance.js");

function assert(ok, message) {
  if (!ok) throw new Error(message);
}

const meta = JSON.parse(readFileSync(new URL("../public/data/hyg-stars-v41.json", import.meta.url), "utf8"));
const binPath = new URL("../public/data/hyg-stars-v41.bin", import.meta.url);
const bodiesSrc = readFileSync(new URL("../src/bodies.js", import.meta.url), "utf8");
const surfaceSrc = readFileSync(new URL("../src/render/bodySurfaceMaterial.js", import.meta.url), "utf8");
const cosmicSrc = readFileSync(new URL("../src/cosmic.js", import.meta.url), "utf8");
const catalogDataSrc = readFileSync(new URL("../src/universe/catalogData.js", import.meta.url), "utf8");
const catalogSearchSrc = readFileSync(new URL("../src/catalogSearch.js", import.meta.url), "utf8");
const catalogStarsSrc = readFileSync(new URL("../src/render/catalogStars.js", import.meta.url), "utf8");
const activeStarsSrc = readFileSync(new URL("../src/universe/activeStars.js", import.meta.url), "utf8");
const hygActiveCatalogSrc = readFileSync(new URL("../src/universe/hygActiveCatalog.js", import.meta.url), "utf8");
const mainSrc = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const riverSrc = readFileSync(new URL("../src/river.js", import.meta.url), "utf8");
const realSkySrc = readFileSync(new URL("../src/realSky.js", import.meta.url), "utf8");
const sceneSrc = readFileSync(new URL("../src/scene.js", import.meta.url), "utf8");
const inputSrc = readFileSync(new URL("../src/input.js", import.meta.url), "utf8");
const mobileControlsSrc = readFileSync(new URL("../src/mobileControls.js", import.meta.url), "utf8");
const texturesSrc = readFileSync(new URL("../src/textures.js", import.meta.url), "utf8");
const savesSrc = readFileSync(new URL("../src/saves.js", import.meta.url), "utf8");
const starsSrc = readFileSync(new URL("../src/stars.js", import.meta.url), "utf8");
const bin = readFileSync(binPath);
const vals = new Float32Array(bin.buffer, bin.byteOffset, bin.byteLength / 4);

assert(meta.schema === 2, "HYG catalog should use physical schema v2");
assert(meta.stride === 10, "HYG binary stride should include physical fields");
for (const field of ["xPc", "yPc", "zPc", "bv", "mag", "absMag", "lumSolar", "tempK", "massSolar", "radiusSolar"]) {
  assert(meta.fields.includes(field), "HYG catalog missing field " + field);
}
assert(statSync(binPath).size === meta.count * meta.stride * 4, "HYG binary size should match count and stride");
assert(vals.length === meta.count * meta.stride, "HYG binary float count should match metadata");
assert(meta.count >= 119000, "HYG catalog should retain the full v4.1 source-scale point cloud");
assert(meta.stats.massEstimated >= meta.count * 0.95, "HYG catalog should carry mass estimates for nearly all entries");
assert(meta.stats.radiusEstimated >= meta.count * 0.95, "HYG catalog should carry radius estimates for nearly all entries");
assert(meta.labels.some(row => row.length >= 10 && row[6] > 0 && row[7] > 0), "HYG labels should expose physical metadata");

const iMass = meta.fields.indexOf("massSolar");
const iRadius = meta.fields.indexOf("radiusSolar");
let sampledMasses = 0;
for (let i = 0, j = 0; i < meta.count; i += 97, j = i * meta.stride) {
  if (vals[j + iMass] > 0 && vals[j + iRadius] > 0) sampledMasses++;
}
assert(sampledMasses > 1000, "HYG binary physical fields should be populated across the file");
rememberHygCatalogData(meta, vals, new URL("../public/data/hyg-stars-v41.json", import.meta.url));
const cachedData = cachedHygCatalogData();
assert(cachedData?.meta === meta && cachedData?.vals === vals, "shared HYG catalog loader should retain cached metadata and values");
const loadedData = await loadHygCatalogData();
assert(loadedData.meta === meta && loadedData.vals === vals, "shared HYG catalog loader should reuse remembered catalog data");
assert(registerHygCatalog(meta, vals), "HYG active catalog should register the local binary");
const activeCatalogStats = hygCatalogStats();
assert(activeCatalogStats.loaded && activeCatalogStats.count === meta.count && activeCatalogStats.indexReady,
  "HYG active catalog should expose loaded ready-index stats");
assert(activeCatalogStats.indexedCells > 1000, "HYG active catalog should build a spatial index");
const nearbyHyg = sampleHygStarsNear(0, 0, 0, 20, 64);
assert(nearbyHyg.length > 20 && nearbyHyg.length <= 64, "HYG active sampler should return a bounded nearby real-star set");
assert(!hygStarById("hyg:58733"), "physically inconsistent HYG rows should stay out of active gravity sources");
assert(!sampleHygStarsNear(0, 0, 0, 20, 256).some(star => star.id === "hyg:58733"),
  "HYG active sampler should skip inconsistent evolved-star physics");
const gl65b = hygStarById("hyg:118076");
assert(gl65b?.radiusSolar >= 0.08 && gl65b?.mass > 0, "low-mass HYG M dwarfs with tiny source radii should receive runtime radius repair");
assert(registerHygCatalog(meta, vals, { deferIndex: true }), "re-registering the same HYG catalog should be accepted");
assert(hygCatalogStats().indexReady && sampleHygStarsNear(0, 0, 0, 20, 64).length === nearbyHyg.length,
  "re-registering the same HYG catalog should keep the ready spatial index live");
assert(nearbyHyg.every(star => star.activeCatalog && star.mu > 0 && star.R > 0 && star.id === "hyg:" + star.hygIndex),
  "HYG active sampler should emit runtime-ready physical stars");
const maskKm = 0.35 * 3.261563777 * 9460730472580.8;
const uniqueHyg = nearbyHyg.find(star => !STARS.some(known => {
  const dx = star.x - known.x, dy = star.y - known.y, dz = (star.z || 0) - (known.z || 0);
  return dx * dx + dy * dy + dz * dz <= maskKm * maskKm;
}));
assert(uniqueHyg, "HYG active sampler should include at least one non-duplicate nearby catalog row");
const hygFocus = hygCatalogFocusValue(uniqueHyg);
assert(hygStarById(hygFocus)?.hygIndex === uniqueHyg.hygIndex, "HYG active focus ID should restore the same catalog row");
const activeWithHyg = refreshActiveStars(0, 0, 0, hygFocus);
assert(activeWithHyg.catalog === ACTIVE_STAR_CONFIG.catalogLimit, "active set should include a full bounded HYG catalog subset after registration");
assert(activeWithHyg.total === ACTIVE_STARS.length && activeWithHyg.total <= ACTIVE_STAR_CONFIG.totalLimit,
  "HYG active stars should respect the global active-star cap");
assert(activeStarForFocus(hygFocus)?.id === hygFocus, "hyg focus should resolve through the active-star layer");
const activeHyg = ACTIVE_STARS.find(star => star.id === hygFocus);
assert(activeHyg, "forced HYG focus should appear as an active catalog star");
const hygOrbitR = activeHyg.R * 80;
assert(strongestActiveStarWell([activeHyg], activeHyg.x + hygOrbitR, activeHyg.y, activeHyg.z || 0, 0)?.star === activeHyg,
  "HYG active star should be eligible to own its local orbit well");
assert(ACTIVE_STARS.filter(star => star.activeCatalog).every(star => star.radiusSolar >= 0.01 &&
  !(star.mass > 4 && star.radiusSolar < 1 && star.lumSolar < 100)),
  "HYG active stars should avoid grossly inconsistent mass-radius-luminosity rows");
const activeRows = activeNeighborhoodRows(128);
assert(activeRows.length > 4 && activeRows.every(row => row.focus && row.star && row.dKm >= 0),
  "blank catalog panel should expose bounded active-neighborhood rows");
assert(activeRows.some(row => row.sourceKey === "procedural" && row.focus.startsWith("proc:")),
  "active-neighborhood browser should expose procedural focus tokens");
assert(activeRows.some(row => row.sourceKey === "hyg" && row.focus.startsWith("hyg:")),
  "active-neighborhood browser should expose active HYG focus tokens after catalog registration");
assert(activeRows.every((row, i, rows) => i === 0 || rows[i - 1].dKm <= row.dKm),
  "active-neighborhood browser should sort rows by ship-relative distance");
assert(activeStarForFocus(activeRows.find(row => row.sourceKey === "procedural").focus),
  "procedural active-neighborhood focus should resolve through active-star lookup");
const proximaHyg = searchCatalogLabels(meta, "proxima centauri", 1)[0];
assert(proximaHyg, "HYG labels should expose Proxima for duplicate-focus checks");
const proximaFocus = hygCatalogFocusValue(proximaHyg.index);
refreshActiveStars(0, 0, 0, proximaFocus);
const proximaResolved = activeStarForFocus(proximaFocus);
assert(proximaResolved?.name === "PROXIMA" && !proximaResolved.activeCatalog,
  "duplicate HYG focus should resolve to the curated physical destination");
assert(!ACTIVE_STARS.some(star => star.id === proximaFocus),
  "forced duplicate HYG focus should not add a second active gravity source");
assert(ACTIVE_STARS.filter(star => star.name === "PROXIMA").length === 1,
  "forced duplicate HYG focus should not duplicate the curated active star");

assert(HYG_PHYSICAL_STARS.length === 36, "runtime HYG physical subset should stay capped");
const names = new Set();
for (const star of HYG_PHYSICAL_STARS) {
  assert(star.name && !names.has(star.name), "runtime HYG physical stars should have unique names");
  names.add(star.name);
  assert(star.dLy > 0 && Number.isFinite(star.raDeg) && Number.isFinite(star.decDeg), "runtime HYG star needs a real sky position");
  assert(star.mass > 0 && star.radiusSolar > 0 && star.lumSolar > 0 && star.tempK > 0, "runtime HYG star needs physical fields");
}
for (const duplicate of ["SIRIUS", "PROCYON", "RIGIL KENTAURUS", "TOLIMAN", "RAN"]) {
  assert(!names.has(duplicate), "runtime HYG subset should filter curated alias " + duplicate);
}
assert(
  catalogStarsSrc.includes("loadHygCatalogData()") &&
    catalogStarsSrc.includes("requestIdleCallback") &&
    catalogStarsSrc.includes("state.error") &&
    !cosmicSrc.includes("catalogRoot") &&
    !cosmicSrc.includes("nearStarRoot"),
  "the HYG catalog is drawn once, by the shared-material catalog layer, loaded in idle slices",
);
assert(
    riverSrc.includes("const RIVER_STAR_SOURCE_MAX = 24") &&
    riverSrc.includes("const RIVER_STAR_SOURCE_START_R = LY_SCENE * 0.01") &&
    riverSrc.includes("const MAXB = 3 + PL.length + BH_MAX + RIVER_STAR_SOURCE_MAX") &&
    riverSrc.includes("clearRiverStarPick") &&
    riverSrc.includes("starFieldRelevant") &&
    riverSrc.includes("insertRiverStarPick") &&
    riverSrc.includes("ACTIVE_STARS") &&
    // The indexed river in #16 uses a separate high and software budget.
    riverSrc.includes("renderQuality.mode === 'high' ? (renderQuality.mobile ? 96 : 124)") &&
    riverSrc.includes("renderQuality.software ? 32 : renderQuality.mobile ? 64 : 96") &&
    riverSrc.includes("const RIVER_QUALITY_TEXW = renderQuality.mobile ? 96 : 124") &&
    riverSrc.includes("const RIVER_DENSITY_GAIN") &&
    riverSrc.includes("river.renderShed") &&
    riverSrc.includes("if (drawCount !== river.drawCount)") &&
    riverSrc.includes("river.computeEvery = 1"),
  "river source cap and full-density default should keep spacetime visible while bounding stellar sources",
);
assert(
  starsSrc.includes("function disposeStarVisual") &&
    starsSrc.includes("disposeStarVisual(e)") &&
    starsSrc.includes("texture.dispose()"),
  "dynamic active-star visuals should release GPU resources when removed",
);
assert(
  starsSrc.includes("const forceNamedStarVisuals") &&
    starsSrc.includes('get("starvisuals") === "1"') &&
    starsSrc.includes("function buildNamedStarVisuals()") &&
    starsSrc.includes("if (forceNamedStarVisuals) buildNamedStarVisuals()") &&
    starsSrc.includes("buildNamedStarVisuals();"),
  "named stellar destination meshes should lazy-build outside local flight while keeping an opt-in eager mode",
);
assert(
  bodiesSrc.includes("function shouldUseGalaxyBackdrop()") &&
    bodiesSrc.includes('new URLSearchParams(location.search).get("galaxy") === "1"') &&
    bodiesSrc.includes("if (shouldUseGalaxyBackdrop())") &&
    !bodiesSrc.includes('includes("galaxy=0")'),
  "decorative galaxy backdrop should be opt-in so default rendering avoids its constant point-cloud cost",
);
assert(
  texturesSrc.includes('const forceMoonMap = q.get("moonmap") === "1" || q.get("moonbump") === "1"') &&
    texturesSrc.includes('moon: forceMoonMap ? tryLoad("2k_moon.jpg") : Promise.resolve(null)') &&
    bodiesSrc.includes("const moonMap = maps.moon") &&
    bodiesSrc.includes("map: moonMap || null") &&
    !bodiesSrc.includes("moonColorProc"),
  "Moon photo texture and procedural color fallback should stay opt-in so default startup avoids extra image transfer and canvas generation",
);
assert(
  bodiesSrc.includes('createBodySurfaceMaterial(getBodyAppearance("MOON")') &&
    bodiesSrc.includes("requestBodySurfaceDetail(moon.material") &&
    surfaceSrc.includes("radiusPx < 3") &&
    surfaceSrc.includes("material.normalMap = normal") &&
    !bodiesSrc.includes("bumpMap:") &&
    !inputSrc.includes("requestMoonBump") &&
    !bodiesSrc.includes("moonBumpProc"),
  "Moon relief should use the deferred, resolution-gated normal map without a synchronous bump texture",
);
assert(
  texturesSrc.includes("export function loadPlanetMap") &&
    texturesSrc.includes('const forcePlanetMaps = q.get("planetmaps") === "1"') &&
    texturesSrc.includes("new Array(PL.length).fill(null)") &&
    bodiesSrc.includes("export function requestPlanetTexture") &&
    bodiesSrc.includes("setBodyColorMap(surface.material, tex)") &&
    surfaceSrc.includes("material.map = map") &&
    surfaceSrc.includes("old !== map && old.userData?.procedural) old.dispose()") &&
    inputSrc.includes("requestPlanetTexture(f)"),
  "planet NASA maps should lazy-load on planet focus while default startup keeps procedural fallbacks",
);
assert(
  texturesSrc.includes("export function loadEarthNightMap()") &&
    texturesSrc.includes('const forceEarthNight = q.get("earthnight") === "1"') &&
    texturesSrc.includes("earthNight: forceEarthNight ? loadEarthNightMap() : Promise.resolve(null)") &&
    bodiesSrc.includes("export function requestEarthNightTexture") &&
    bodiesSrc.includes('location.search.includes("earthnight=0")') &&
    mainSrc.includes("requestEarthNightTexture(renderQuality.mobile ? 3600 : 2400)"),
  "Earth night city texture should defer until after first usable frames while keeping force-load and disable URL controls",
);
assert(
  texturesSrc.includes('const forceSunMap = q.get("sunmap") === "1"') &&
    texturesSrc.includes('sun: forceSunMap ? tryLoad("2k_sun.jpg") : Promise.resolve(null)') &&
    bodiesSrc.includes("photosphereMaterial(0xffffff, maps.sun, { name: 'SUN', tempK: SUN_TEFF_K, radiusSolar: 1 })"),
  "Sun texture stays opt-in while its visible-light photosphere works without a texture",
);
assert(
  texturesSrc.includes('const forceClouds = q.get("clouds") === "1"') &&
    texturesSrc.includes('clouds: forceClouds ? loadEarthCloudMap() : Promise.resolve(null)') &&
    bodiesSrc.includes("requestIdleCallback(load") &&
    bodiesSrc.includes("earthPx > 2") &&
    !bodiesSrc.includes("cloudTextureProc"),
  "Cloud texture transfer is deferred until a resolved Earth is visible and idle time is available",
);
assert(
  texturesSrc.includes('const forceMilky = q.get("milky") === "1" || q.get("sky") === "1"') &&
    texturesSrc.includes('milky: forceMilky ? tryLoad("2k_stars_milky_way.jpg") : Promise.resolve(null)') &&
    bodiesSrc.includes("if (maps.milky && !location.search.includes(\"sky=0\"))") &&
    !bodiesSrc.includes("buildProceduralSky"),
  "decorative Milky Way sky texture stays opt-in, and no random stand-in star dome is drawn",
);
assert(
  sceneSrc.includes("const bloomRequested = bloomParam !== \"0\"") &&
    sceneSrc.includes("bloomPass.enabled = bloomRequested") &&
    sceneSrc.includes("export async function ensurePostProcessing") &&
    sceneSrc.includes('import("three/addons/postprocessing/EffectComposer.js")') &&
    sceneSrc.includes('import("./fastBloomPass.js")') &&
    !sceneSrc.includes('import { EffectComposer }') &&
    !sceneSrc.includes('import { FastBloomPass }') &&
    mainSrc.includes('import("./lensing.js")') &&
    mainSrc.includes("function lensCandidateCouldBeVisible") &&
    mainSrc.includes("const bloomRequested = bloomParam !== \"0\"") &&
    mainSrc.includes("const bloomDisabled = !bloomRequested"),
  "bloom and lensing should remain lazy so default startup avoids post-processing module load and warmup",
);
assert(
  mainSrc.includes("function applyStartupCameraState()") &&
    mainSrc.includes("function installCameraPersistence()") &&
    mainSrc.indexOf("applyStartupCameraState();") >= 0 &&
    mainSrc.indexOf("await warmRendererStartup();") > mainSrc.indexOf("applyStartupCameraState();") &&
    mainSrc.indexOf("installCameraPersistence();") < mainSrc.indexOf("await warmRendererStartup();"),
  "restored camera and URL harness state should be applied before renderer warmup",
);
assert(
  mainSrc.includes("startup.primeBodyLod") &&
    mainSrc.includes("function primeStartupBodyLod()") &&
    mainSrc.includes("const warmLod = primeStartupBodyLod()") &&
    mainSrc.indexOf("startup.primeBodyLod") < mainSrc.indexOf("startup.compileScene"),
  "startup warmup should apply body surface LOD before compiling the scene",
);
assert(
  realSkySrc.includes("HYG real naked-eye sky") &&
    realSkySrc.includes("const ASTERISMS") &&
    realSkySrc.includes("ORION") &&
    realSkySrc.includes("URSA MAJOR") &&
    realSkySrc.includes("SUMMER TRIANGLE") &&
    realSkySrc.includes("CANIS MAJOR") &&
    realSkySrc.includes("PEGASUS") &&
    realSkySrc.includes("LineSegments") &&
    bodiesSrc.includes("function shouldUseRealSky()") &&
    bodiesSrc.includes('flag === "1"') &&
    bodiesSrc.includes('flag === "0"') &&
    bodiesSrc.includes("return false") &&
    bodiesSrc.includes("function shouldLoadRealSkyImmediately()") &&
    bodiesSrc.includes("scheduleDeferredRealSkyLoad") &&
    bodiesSrc.includes("requestRealSkyLoad") &&
    inputSrc.includes("requestRealSkyLoad(0)") &&
    mobileControlsSrc.includes("requestRealSkyLoad(0)") &&
    bodiesSrc.includes("initRealSky(skyStars)") &&
    mainSrc.includes("scheduleDeferredRealSkyLoad()") &&
    mainSrc.includes("smooth01(2.0e7, 7.0e7, cam.dist)") &&
    riverSrc.includes("mix(0.46, 1.0, visibleTime)") &&
    riverSrc.includes("depthTest: false"),
  "real solar sky should stay wired as lazy/forced fidelity mode and wider river visibility should stay wired",
);
for (const starName of ["BETELGEUSE", "RIGEL", "MINTAKA", "VEGA", "DENEB", "ALTAIR", "DUBHE", "MERAK", "POLARIS", "SIRIUS", "REGULUS", "ALPHERATZ", "FOMALHAUT"]) {
  assert(meta.labels.some(row => String(row[1]).toUpperCase() === starName), "HYG labels should include constellation anchor " + starName);
}
const polluxMatch = searchCatalogLabels(meta, "pollux", 4)[0];
assert(polluxMatch && polluxMatch.index >= 0, "HYG search should find named catalog stars");
const pollux = starFromCatalogRecord(meta, vals, polluxMatch.index, polluxMatch.row);
assert(pollux.name === "POLLUX" && pollux.mass > 0 && pollux.R > 0 && pollux.mu === undefined, "catalog record conversion should expose physical star fields before registration");
const numericMatch = searchCatalogLabels(meta, String(polluxMatch.index), 1)[0];
assert(numericMatch?.index === polluxMatch.index, "HYG search should support direct catalog index promotion");
const siriusMatch = searchCatalogLabels(meta, "sirius", 1)[0];
const sirius = starFromCatalogRecord(meta, vals, siriusMatch.index, siriusMatch.row);
const existingSirius = findExistingCatalogStar(siriusMatch.index, siriusMatch.row, sirius);
assert(existingSirius >= 0 && STARS[existingSirius].name === "SIRIUS A", "HYG alias promotion should reuse curated stellar destinations");
for (const [query, expected] of [
  ["rigil", "ALPHA CEN A"],
  ["toliman", "ALPHA CEN B"],
  ["ran", "EPSILON ERIDANI"],
  ["barnard", "BARNARD"],
  ["van maanen", "VAN MAANEN"],
]) {
  const match = searchCatalogLabels(meta, query, 4)[0];
  assert(match, "HYG search should find alias query " + query);
  const star = starFromCatalogRecord(meta, vals, match.index, match.row);
  const existing = findExistingCatalogStar(match.index, match.row, star);
  assert(existing >= 0 && STARS[existing].name === expected, "HYG alias " + star.name + " should reuse " + expected);
}
assert(
  catalogSearchSrc.includes("export async function focusCatalogQuery") &&
    catalogSearchSrc.includes("hooks.onFocusCatalog") &&
    catalogSearchSrc.includes("hygCatalogFocusValue(index)") &&
    catalogSearchSrc.includes("btn.onclick = () => focusCatalogIndex(match.index)") &&
    catalogSearchSrc.includes("focusCatalogQuery(urlQuery)") &&
    mainSrc.includes("onFocusCatalog(index, star)") &&
    mainSrc.includes("setFocus(hygCatalogFocusValue(index))") &&
    catalogSearchSrc.includes("addRuntimeStar(star)") &&
    catalogSearchSrc.includes("CATALOG_PROMOTION_MAX") &&
    mainSrc.includes("initCatalogSearch") &&
    mainSrc.includes("ensureStarLabel") &&
    mainSrc.includes("addStarVisual(star)") &&
    catalogSearchSrc.includes("renderActiveNeighborhood") &&
    catalogSearchSrc.includes("hooks.onFocusActive") &&
    catalogSearchSrc.includes('btn.dataset.focus = row.focus') &&
    catalogSearchSrc.includes('btn.dataset.source = row.sourceKey'),
  "star catalog panel should direct-focus active-neighborhood rows and HYG search rows while preserving promoted-star restore support",
);
const canopusMatch = searchCatalogLabels(meta, "canopus", 1)[0];
const canopus = starFromCatalogRecord(meta, vals, canopusMatch.index, canopusMatch.row);
assert(findExistingCatalogStar(canopusMatch.index, canopusMatch.row, canopus) === -1, "CANOPUS should exercise new promoted-star restoration");
assert(!restorePromotedCatalogStars([{
  name: "HIP 58910", dLy: 17.99, x: 1, y: 1, z: 1, color: 0xffffff, mass: 10, R: 0.153 * 695700,
  catalog: "hyg-v41-promoted", hygIndex: 58733, spect: "F0Ib-II", lumSolar: 0.02484, tempK: 7200,
}]).length, "restored promoted HYG stars should share the active physics gate");
const baseStars = STARS.length;
const restored = restorePromotedCatalogStars([canopus]);
assert(restored.length === 1 && STARS.length === baseStars + 1, "saved promoted HYG stars should restore into runtime destinations");
assert(STARS[restored[0]].name === "CANOPUS" && STARS[restored[0]].mu > 0, "restored HYG destination should regain physical runtime fields");
const duplicateRestore = restorePromotedCatalogStars([canopus]);
assert(duplicateRestore[0] === restored[0] && STARS.length === baseStars + 1, "restoring the same HYG destination should reuse the existing runtime star");
const serialized = serializePromotedCatalogStars();
assert(serialized.some(star => star.hygIndex === canopus.hygIndex && star.name === "CANOPUS"), "promoted HYG destinations should serialize for quicksave");
assert(
  catalogSearchSrc.includes("restorePromotedCatalogStars") &&
    savesSrc.includes("hygStars: serializePromotedCatalogStars()") &&
    savesSrc.includes("restorePromotedCatalogStars(data.hygStars)") &&
    savesSrc.includes("focusCatalog") &&
    savesSrc.includes("focusHygCatalog") &&
    savesSrc.includes("hygCatalogFocusValue(data.focusHygCatalog.id)") &&
    mainSrc.includes('reason === "restore"'),
  "quicksave should persist direct and promoted HYG destinations without changing saved focus flow",
);
assert(
    savesSrc.includes("focusProcedural") &&
    savesSrc.includes("procStars") &&
    savesSrc.includes("restorePinnedProceduralStars(data.procStars)") &&
    savesSrc.includes("proceduralFocusValue(data.focusProcedural.id)") &&
    mainSrc.includes("activeStarFocusValue(star)") &&
    mainSrc.includes("activeStarForFocus(G.focus)"),
  "quicksave and main focus should preserve procedural star destinations",
);
assert(
  hygActiveCatalogSrc.includes("INDEX_CELL_PC") &&
    hygActiveCatalogSrc.includes("rebuildSpatialIndex") &&
    catalogDataSrc.includes("rememberHygCatalogData") &&
    catalogDataSrc.includes("loadHygCatalogData") &&
    activeStarsSrc.includes("sampleHygStarsNear") &&
    activeStarsSrc.includes("catalogLimit") &&
    activeStarsSrc.includes("catalogOversampleLimit") &&
    activeStarsSrc.includes("hygCatalogFocusId(focus)") &&
    hygActiveCatalogSrc.includes("catalogPhysicsUsable") &&
    catalogSearchSrc.includes("catalogPhysicsUsable") &&

    catalogSearchSrc.includes("loadHygCatalogData") &&
    hygActiveCatalogSrc.includes("loadHygCatalogData") &&
    catalogStarsSrc.includes("registerHygCatalog(meta, vals, { deferIndex: true })") &&
    catalogSearchSrc.includes("registerHygCatalog(meta, vals, { deferIndex: true })") &&
    hygActiveCatalogSrc.includes("waitForHygCatalogIndex") &&
    hygActiveCatalogSrc.includes("deferIndex: typeof window") &&
    mainSrc.includes("hygCatalogStats().loaded"),
  "HYG active catalog should use indexed bounded sampling and preserve pending focus during async load",
);

console.log("catalog smoke passed");
