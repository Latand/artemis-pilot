// Renders the galaxy population (universe/galaxyPopulation.js): every galaxy
// beyond our own, plus the Milky Way itself once render/galaxyVolume.js hands
// it over, drawn by ONE shader at every scale.
//
// Photometry. A galaxy is an extended source. Each one is drawn as a sum of
// exponential components (disk + bulge for spirals, core + envelope for
// spheroids) in its projected ellipse, normalised so the integrated display
// flux before the modeled substructure / dust / display taper is
//     gain * exposure * L / (4 pi d_A^2) * (1+z)^-4 / Omega_px,
// the same Lsun pc^-2 sr^-1 -> display conversion (galaxyDisplayGain) the
// volumetric Milky Way uses. Resolved, that is surface brightness
// (distance-independent, like the Milky Way seen from outside); unresolved,
// each component is widened by the point-spread function and the same flux
// lands in a ~1-px blob. There is no point/extended switch: one formula spans
// both.
//
// Geometry. Every galaxy is an oblate body with a 3-D symmetry axis (from its
// measured axis ratio and position angle where known), so its projected
// ellipse follows the viewing direction: fly around a catalog galaxy and it
// turns from edge-on to face-on. Disks show a midplane dust lane when seen
// close to edge-on.
//
// Observer time. Positions and brightness are evaluated on the camera's past
// light cone (universe/cosmicExpansion.js): each galaxy is drawn at the
// angular-diameter distance a_e * chi of the epoch whose light reaches the
// camera now, dimmed by (1+z)^-4 and reddened. Bound units (groups,
// clusters, the Local Group) keep their proper sizes; only the separations
// between units follow the scale factor. The Local Group is the origin unit;
// its dynamic members (M31 and its satellites) are moved on the CPU along the
// MW-M31 trajectory (cosmic.js) evaluated at their retarded time.
//
// Precision. Galaxies are grouped into spatially compact chunks; each chunk's
// attributes are float32 offsets from a float64 centre and the camera
// position relative to that centre is computed on the CPU in float64, so
// camera-relative positions stay exact at any distance.
import * as THREE from "three";
import { coarsenGalaxyWells, flowMassFromMagnitude } from '../flowScaleMath.js';
import { LOCAL_GROUP_TOTALS } from '../universe/darkHalos.js';
import { TIDES } from '../universe/mergerTides.js';
import { galaxySeed, galaxyNoisePixels, needsGalaxyQuads, MORPH_VARYINGS, MORPH_GLSL } from "./galaxyMorphology.js";
import { galaxyScreenBounds, galaxyVisibleColumnWeight, galaxyInteriorMeterBoost, RESOLVED_VARYINGS, RESOLVED_GLSL } from "./galaxyResolved.js";
import { K, MPC_KM } from "../constants.js";
import { galaxyDisplayGain, galaxyVolumeMeter } from "./galaxyVolume.js";
import { extragalacticExposure, EXT_STRETCH, EXT_STRETCH_GLSL } from "./stellarAppearance.js";
import { tierDepthRange } from "./tierDepth.js";
import { RELATIVISTIC_VIEW_GLSL } from "./viewBrightness.js";
import { relUniforms } from "../relView.js";
import { buildLightConeTable, lnScaleFactorAt, cosmicTimeGyr, COSMO, H0_PER_GYR } from "../universe/cosmicExpansion.js";
import { evolutionTable, EVOLUTION_NT, EVOLUTION_T, GALAXY_EVOLUTION_GLSL } from "../universe/galaxyEvolution.js";
import { andromedaDiskFrame } from "../universe/mergerTides.js";
import { galacticToWorld } from "../universe/coords.js";
import { beginGalaxyCatalog, failGalaxyCatalog, publishGalaxyCatalog } from "../universe/galaxyRegistry.js";
import { galaxyHit } from "./galaxyPicking.js";
import { PERF, markPerf } from "../perf.js";

const LC_N = 512;
// Display threshold (peak display value) below which a galaxy is not drawn;
// scaled down with the extragalactic display stretch so the stretched faint
// end does not pop.
const CULL = 0.0015;

const CHI_MAX_MPC = 2500;       // light-cone table reach (comoving Mpc; the farthest galaxy from the farthest camera is ~1.1 Gpc)
const MPC_SCENE = MPC_KM * K;

const VERT = /* glsl */`
precision highp float;
attribute vec3 aUnit;
attribute vec3 aDelta;
attribute vec4 aShape;
attribute vec4 aPhot;
attribute float aT;
attribute float aSeed;
${MORPH_VARYINGS}
${RESOLVED_VARYINGS}
uniform vec3 uCamRel;
uniform mat3 uWorldToView;
uniform sampler2D uLightCone;
uniform float uChiMax, uAObs, uMpcScene, uFarClamp, uPxScale, uGainExposure, uMwKeep, uMergeMorph, uCull;
uniform float uMwDiskKeep, uM31DiskKeep, uDebrisMix;
uniform vec2 uPairGas;
uniform vec2 uViewport;
uniform float uMaxPointPx, uDpr;
uniform float uLnAObs, uMwLum;
${GALAXY_EVOLUTION_GLSL}
// Cosmic time (Gyr) at ln a, flat Lambda-CDM (cosmicExpansion.js).
float cosmicTimeAtLnA(float lnA) {
    float lnArg = ${(0.5 * Math.log(COSMO.OL / COSMO.Om)).toFixed(8)} + 1.5 * lnA;
    float s = lnArg > 20.0 ? lnArg + 0.6931471806 : asinh(exp(lnArg));
    return s / ${(1.5 * Math.sqrt(COSMO.OL) * H0_PER_GYR).toFixed(10)};
}
uniform vec2 uDepthRange;
#ifndef GAL_POINTS
// Quads evaluate a camera ray in the fragment; no affine billboard UVs.
#endif
varying vec4 vAB;          // component scales in px: (a1, b1, a2, b2)
varying vec2 vW;           // component peak display values
varying vec3 vColor;
varying float vLane;       // dust-lane strength
varying float vExt;        // quad half-size in widest-component scale lengths
#ifdef GAL_POINTS
varying vec2 vRot;         // screen direction of the major axis (points)
varying float vHalf;       // point half-size in px
#endif
${RELATIVISTIC_VIEW_GLSL}
const float LC_N = ${LC_N}.0;
float lightCone(float chi) {
    float u = clamp(chi / uChiMax, 0.0, 1.0) * (LC_N - 1.0);
    float i0 = floor(u);
    float f = u - i0;
    float a = texture2D(uLightCone, vec2((i0 + 0.5) / LC_N, 0.5)).r;
    float b = texture2D(uLightCone, vec2((min(i0 + 1.0, LC_N - 1.0) + 0.5) / LC_N, 0.5)).r;
    return mix(a, b, f);
}
vec3 bvColor(float bv, float zfac) {
    // Ballesteros (2012) B-V -> T, redshifted, blackbody colour, linear RGB,
    // normalised to unit luminance (colour never changes the light budget).
    float b = clamp(bv, -0.4, 2.0);
    float teff = 4600.0 * (1.0 / (0.92 * b + 1.7) + 1.0 / (0.92 * b + 0.62)) / zfac;
    vec3 c = relTeffToRGB(teff);
    c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
    return c / max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
}
void offscreen() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#ifndef GAL_POINTS
    vCenterH=vec3(0.0,0.0,-1.0); vAxisV=vec3(0.0,0.0,1.0); vBasisV=vec3(1.0,0.0,0.0);
    vPhysical=vec4(1.0); vFacePeak=vec2(0.0); vNdc=vec2(2.0); vRayProjection=vec4(1.0,1.0,0.0,0.0);
#endif
    vProfile = vec2(1.0,0.0); vMorph = vec4(0.0); vDiskFrame = vec3(1.0, 0.0, 1.0);
    vAB = vec4(1.0); vW = vec2(0.0); vColor = vec3(0.0); vLane = 0.0; vExt = 1.0;
#ifdef GAL_POINTS
    vRot = vec2(1.0, 0.0); vHalf = 0.0; gl_PointSize = 0.0;
#endif
}
void main() {
    float T = aT;
    float flagMw = step(99.0, T) * (1.0 - step(199.0, T));
    float flagMerge = step(99.0, T);
    T -= 100.0 * floor((T + 5.5) / 100.0);
    float keep = mix(1.0, uMwKeep, flagMw);
    float retained = flagMerge > .5 ? mix(uM31DiskKeep, uMwDiskKeep, flagMw) : 1.0;
    float stripped = 1.0-retained;
    // Fold point-sized debris and young light back into the same host.
    // A pair fully resolved in the tidal pass has no extra sprite light.
    float extra = flagMerge * mix(uPairGas.y, uPairGas.x, flagMw) * (1.0-uDebrisMix);
    if (keep <= 0.001) { offscreen(); return; }
    // --- light cone: comoving separation to the unit centre -> emission epoch
    vec3 rel = aUnit - uCamRel;
    float chi = length(rel);
    float dlnA = lightCone(chi);
    float ratio = exp(dlnA);                          // a_emit / a_obs
    // The galaxy as it was when this light left it: stellar-population
    // evolution at the emission epoch (galaxyEvolution.js). The Milky Way and
    // Andromeda (merging) share the Galaxy's own era model (uMwLum).
    vec2 evo = flagMerge > 0.5 ? vec2(uMwLum, 0.0) : galaxyEvolution(T, cosmicTimeAtLnA(uLnAObs + dlnA));
    if (evo.x <= 1e-12) { offscreen(); return; }
    vec3 appW = rel * (uAObs * ratio) + aDelta;       // apparent position, observer proper Mpc
    float dMpc = max(length(appW),1e-10);
    vec3 appV = uWorldToView * appW;
    vec3 dirV = length(appV)>1e-12 ? appV/dMpc : vec3(0.0,0.0,-1.0);
    float dScene = dMpc * uMpcScene;
    // Cheap early rejection: even as a point source (all light in the PSF core)
    // this galaxy stays below the display threshold. (Doppler brightening at
    // relativistic speed is allowed for by a generous factor.)
    {
        float dPc0 = dMpc * 1e6;
        float L0 = pow(10.0, -0.4 * (aPhot.x - 4.83)) * evo.x;
        float r0 = ratio * ratio;
        float boost = uBeta > 0.0 ? 64.0 : 1.0;
        if (L0 / (12.566370614 * dPc0 * dPc0) * uPxScale * uPxScale * r0 * r0 * uGainExposure * keep * (1.0 + extra) * boost / 3.5343 < uCull) { offscreen(); return; }
    }
    // relativistic aberration + Doppler for a moving camera (relView.js);
    // applied to the unit direction: |position|^2 overflows float32 past
    // ~6 Gly in scene units.
    float dopplerD;
    dirV = normalize(relApplyView(dirV, 5500.0, dopplerD));
    // The population belongs to farTierGroup, which scene.js hides during
    // the near pass. That group owns this background light exactly once.
    // Do not assign an extended source by its center depth: an observer at
    // its center still sees emitting material ahead. Hardware depth testing
    // remains enabled, so foreground objects continue to cover this light.
#ifdef GAL_POINTS
    if (-dirV.z<=0.0) { offscreen(); return; }
#endif
    // --- shape: oblate body, symmetry axis n, intrinsic axis ratio q0
    // Loss of initially circular orbits is a heating proxy. Thicken
    // the surviving light and compact its radial envelope outside-in.
    // Keep the bulge and the original disk coordinates for arms/dust.
    float morph = uMergeMorph * flagMerge;
    float q0 = mix(aShape.w, .72, stripped);
    float bulge = aPhot.w;
    vec3 n = normalize(uWorldToView * aShape.xyz);
    vec3 l = dirV;
    float ci = abs(dot(n, l));
    float si = sqrt(max(0.0, 1.0 - ci * ci));
    float q = sqrt(ci * ci + q0 * q0 * si * si);
    vec3 nSky = n - dot(n, l) * l;
    vec3 maj = length(nSky) > 1e-5 ? normalize(cross(l, nSky)) : normalize(cross(l, vec3(0.0, 1.0, 0.0) + vec3(1e-3, 0.0, 0.0)));
    vec3 mnr = cross(l, maj);
    // --- sizes in px (PSF-widened): h in kpc -> angle -> px
    float dPc = dMpc * 1e6;
    float pxPerKpc = 1e3 / dPc * uPxScale;
    float h = aPhot.z;
    float spheroid = step(0.985, bulge);
    // spirals: disk (h) + bulge (exp. scale 0.12 h, rounder); spheroids: core
    // (0.1 Re) + envelope (0.7 Re), a two-exponential de Vaucouleurs stand-in.
    float radialScale = mix(1.0,.7,spheroid) * mix(1.0, sqrt(max(.2,retained)), uDebrisMix);
    float a1 = h * radialScale * pxPerKpc;
    vProfile = vec2(radialScale, (flagMerge-flagMw) * 10.0 / h);
    float a2 = mix(0.12 * h, 0.1 * h, spheroid) * pxPerKpc;
    float q2 = mix(max(q, 0.65), q, spheroid);
    float w1 = mix(1.0 - bulge, 0.65, spheroid);
    float w2 = mix(bulge, 0.35, spheroid);
    float diskKeep = 1.0 - stripped * uDebrisMix + extra;
    float lumKeep = w1 * diskKeep + w2;
    if (lumKeep <= 1e-6) { offscreen(); return; }
    w1 *= diskKeep / lumKeep; w2 /= lumKeep;
    // --- photometry: V luminosity, cosmological dimming, Doppler (extended: D^4)
    float L = pow(10.0, -0.4 * (aPhot.x - 4.83)) * evo.x * lumKeep;
    float r4 = ratio * ratio * ratio * ratio;
    float dop4 = dopplerD * dopplerD * dopplerD * dopplerD;
    // flux / Omega_px in Lsun pc^-2 sr^-1: L/(4 pi d^2) * pxScale^2
    float fluxPx = L / (12.566370614 * dPc * dPc) * uPxScale * uPxScale * r4 * dop4 * uGainExposure * keep;
    // Point-spread function. Faint sources get the diffraction-limited
    // 0.75 px; a source whose unresolved peak would saturate the display
    // spreads into a larger glow (width ~ peak^1/5, like the star layers'
    // size curve), so bright galaxies read as brighter, bigger points
    // instead of clipped squares. The integrated flux is unchanged.
    const float PSF0 = 0.75, PEAK_SAT = 1.5;
    float peak0 = fluxPx / (6.283185307 * max(a1 * a1 * q, PSF0 * PSF0));
    float PSF = PSF0 * clamp(pow(max(peak0 / PEAK_SAT, 1.0), 0.2), 1.0, 3.5);
    float A1 = sqrt(a1 * a1 + PSF * PSF), B1 = sqrt(a1 * a1 * q * q + PSF * PSF);
    float A2 = sqrt(a2 * a2 + PSF * PSF), B2 = sqrt(a2 * a2 * q2 * q2 + PSF * PSF);
    float p1 = fluxPx * w1 / (6.283185307 * A1 * B1);
    float p2 = fluxPx * w2 / (6.283185307 * A2 * B2);
    if (p1 + p2 < uCull) { offscreen(); return; }
    // Display soft knee (like the star layers' intensity cap): a source far
    // above white is compressed instead of burning a hard-edged disk. Below
    // the knee -- every source that is not already saturated -- the
    // photometry is linear.
    const float KNEE = 3.0;
    float pk = p1 + p2;
    if (pk > KNEE) {
        float sc = KNEE * pow(pk / KNEE, 0.3) / pk;
        p1 *= sc; p2 *= sc;
    }
    // Conservative support in physical h units. Close or eye-plane-crossing
    // support gets a viewport rectangle, clipped per ray in the fragment.
    // This removes the old 0.5-radian cap whose nonzero edge made a diamond.
    float rVis = mix(clamp(log(max(p1+p2,1e-30)/(0.3*uCull)),1.2,4.5),8.0,smoothstep(2.0,9.0,a1*q)*(1.0-flagMw));
    float nearWeight=smoothstep(.025,.065,h*.001/dMpc)*(1.0-flagMw);
#ifdef GAL_POINTS
    float drawD = min(dScene,uFarClamp);
    vec3 center=dirV*drawD;
    vec4 clipC=projectionMatrix*vec4(center,1.0);
    if(clipC.w<=0.0){offscreen();return;}
    vec2 ndcC=clipC.xy/clipC.w;
    float hs=min(rVis*max(max(A1,A2),max(B1,B2)),.5*uMaxPointPx);
    vec4 clipM=projectionMatrix*vec4(center+maj*(drawD/uPxScale),1.0);
    vec2 sd=(clipM.xy/clipM.w-ndcC)*uViewport;
    vRot=length(sd)>1e-9?normalize(sd):vec2(1.0,0.0);
    vHalf=hs; gl_PointSize=2.0*hs*uDpr;
    gl_Position=vec4(ndcC,.9999,1.0);
#else
    // Work near unity rather than projecting 1e15–1e19 scene coordinates.
    vec3 c=dirV;
    float radius=max(rVis*max(max(A1,A2),max(B1,B2))/uPxScale,1e-7);
    // The far taper and the near-volume support have different gates. Any
    // active near contribution must fit its WHOLE support, even edge-on
    // when the minor-axis morphology weight is still small.
    if(nearWeight>0.0) radius=max(radius,8.0*mix(1.0,.7,spheroid)*h*.001/dMpc);
    float depth=-c.z;
    if(depth+radius<=0.0){offscreen();return;}
    vec2 scale=vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
    vec2 offset=vec2(projectionMatrix[2][0],projectionMatrix[2][1]);
    // Eye-plane overlap alone does NOT mean screen overlap. Cull against
    // all four side planes before expanding support to the viewport.
    vec4 plane=vec4(scale.x*c.x+(offset.x-1.0)*c.z,
        -scale.x*c.x-(offset.x+1.0)*c.z,
        scale.y*c.y+(offset.y-1.0)*c.z,
        -scale.y*c.y-(offset.y+1.0)*c.z);
    vec4 norms=sqrt(vec4(scale.x*scale.x,scale.x*scale.x,scale.y*scale.y,scale.y*scale.y)
        +vec4(offset.x-1.0,offset.x+1.0,offset.y-1.0,offset.y+1.0)
        *vec4(offset.x-1.0,offset.x+1.0,offset.y-1.0,offset.y+1.0));
    if(any(lessThan(plane,-radius*norms))){offscreen();return;}
    vec2 lo=vec2(-1.0),hi=vec2(1.0);
    if(depth>radius){
        vec2 centerNdc=scale*c.xy/depth-offset;
        vec2 reach=scale*radius/(depth-radius)*(vec2(1.0)+abs(c.xy)/depth);
        lo=max(lo,centerNdc-reach);hi=min(hi,centerNdc+reach);
        if(any(greaterThanEqual(lo,hi))){offscreen();return;}
    }
    vRayProjection=vec4(projectionMatrix[0][0],projectionMatrix[1][1],projectionMatrix[2][0],projectionMatrix[2][1]);
    vNdc=mix(lo,hi,position.xy*.5+.5);
    gl_Position=vec4(vNdc,.9999,1.0);
    vCenterH=dirV*(dMpc/max(h*.001,1e-10));
    vAxisV=n;
    vPhysical=vec4(q0,mix(max(q0,.65),q0,spheroid),spheroid,nearWeight);
    vFacePeak=vec2(p1*A1*B1/max(a1*a1,1e-12),p2*A2*B2/max(a2*a2,1e-12));
#endif
    // Stable intrinsic coordinates; changes of viewing angle do not rotate
    // the arms within their parent disk. Fine structure vanishes below PSF.
    vec3 nw = normalize(aShape.xyz);
    vec3 e1w = normalize(cross(abs(nw.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0), nw));
    vec3 e2w = cross(nw, e1w);
#ifndef GAL_POINTS
    vBasisV=uWorldToView*e1w;
#endif
    vDiskFrame = vec3(dot(maj, uWorldToView * e1w), dot(maj, uWorldToView * e2w), dot(n, l));
    vMorph = vec4(aSeed, T, smoothstep(2.0, 9.0, a1 * q) * (1.0 - flagMw), stripped);
    vAB = vec4(A1, B1, A2, B2);
    vExt = rVis;
    vW = vec2(p1, p2);
    float zfac = 1.0 / max(ratio, 1e-6) / max(dopplerD, 1e-3);
    vColor = bvColor(mix(aPhot.y + evo.y, 0.95, morph), zfac);
    if (extra > 0.0) vColor = mix(vColor, bvColor(-.2,zfac), w1 * extra / diskKeep);
    // edge-on spiral dust lane, only once the minor axis is resolved
    float spiral = step(0.5, T) * (1.0 - step(8.5, T)) * (1.0 - spheroid);
    vLane = spiral * retained * 0.75 * smoothstep(0.75, 0.97, si) * smoothstep(1.5, 4.0, a1 * q);
}`;

const FRAG = /* glsl */`
precision highp float;
uniform float uStretch;
${EXT_STRETCH_GLSL}
${MORPH_VARYINGS}
${RESOLVED_VARYINGS}
uniform float uPxScale;
${MORPH_GLSL}
varying vec4 vAB;
varying vec2 vW;
varying vec3 vColor;
varying float vLane;
varying float vExt;
#ifdef GAL_POINTS
varying vec2 vRot;
varying float vHalf;
#endif
${RESOLVED_GLSL}
void main() {
#ifdef GAL_POINTS
    vec2 qp = (gl_PointCoord - 0.5) * vec2(2.0, -2.0) * vHalf;   // px, y up
    // Same handedness as mnr = cross(l,maj) on the quad path (l faces -Z).
    vec2 vPx=vec2(dot(qp,vRot),dot(qp,vec2(vRot.y,-vRot.x)));
#else
    vec3 ray=normalize(vec3((vNdc+vRayProjection.zw)/vRayProjection.xy,-1.0));
    vec3 l=normalize(vCenterH),n=normalize(vAxisV);
    vec3 nSky=n-dot(n,l)*l;
    vec3 maj=length(nSky)>1e-5?normalize(cross(l,nSky)):normalize(cross(l,vec3(0.001,1.0,0.0)));
    vec3 mnr=cross(l,maj);
    vec2 vPx=vec2(dot(ray,maj),dot(ray,mnr))*uPxScale/max(dot(ray,l),1e-5);
#endif
    float r1 = length(vPx / vAB.xy);
    float r2 = length(vPx / vAB.zw);
    // taper to zero at the quad edge (vExt scale lengths of the widest part)
    vec2 e = vPx / (vExt * max(vAB.xy, vAB.zw));
    float edge = 1.0 - smoothstep(mix(.55,.75,vMorph.z), 1.0, length(e));
    float yl = vPx.y / max(0.18 * vAB.y, 0.5);
    float lane = 1.0 - vLane * exp(-yl * yl) * smoothstep(0.0, 0.6, r1);
#ifdef GAL_POINTS
    if(edge<=0.0) discard;
#else
    if(vPhysical.w<=0.0 && edge<=0.0) discard;
#endif
    vec3 c=vec3(0.0);
#ifndef GAL_POINTS
    if(vPhysical.w<1.0) c=galStructuredLight(vPx,vAB,vW,vColor,lane)*edge;
    if(vPhysical.w>0.0) c=mix(c,galResolvedLight(ray),vPhysical.w);
#else
    c=galStructuredLight(vPx,vAB,vW,vColor,lane)*edge;
#endif
    float v = dot(c, vec3(0.2126, 0.7152, 0.0722));
    if (v < 1e-6) discard;
    // Keep a resolved disk's contrast instead of lifting all interarm light
    // with the faint-field stretch. This is display mapping, not extra flux.
    float stretch = uStretch * (1.0 - 0.7 * vMorph.z);
    gl_FragColor = vec4(c * extStretch(min(v, 64.0), stretch) / v, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;

const state = {
    parent: null, worker: null, enabled: false, ready: false, building: false, error: null,
    chunks: [], catalog: null, shared: null, lcTex: null, lcLnA: NaN, lcData: new Float32Array(LC_N),
    lg: null, stats: { buildMs: null, visibleChunks: 0 }, group: null,
};

function quadGeometry() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
}

function makeShared() {
    const noise=new THREE.DataTexture(galaxyNoisePixels(),256,256,THREE.RedFormat,THREE.UnsignedByteType);
    noise.wrapS=noise.wrapT=THREE.RepeatWrapping;
    noise.minFilter=noise.magFilter=THREE.LinearFilter;
    noise.generateMipmaps=false;noise.needsUpdate=true;noise.name="galaxy.sharedNoise";
    const evoTex = new THREE.DataTexture(evolutionTable(), EVOLUTION_NT, EVOLUTION_T.length, THREE.RGBAFormat, THREE.FloatType);
    evoTex.minFilter = THREE.NearestFilter; evoTex.magFilter = THREE.NearestFilter;
    evoTex.needsUpdate = true;
    const tex = new THREE.DataTexture(state.lcData, LC_N, 1, THREE.RedFormat, THREE.FloatType);
    tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    state.lcTex = tex;
    return {
        uWorldToView: { value: new THREE.Matrix3() },
        uLightCone: { value: tex },
        uGalaxyNoise: { value: noise },
        uChiMax: { value: CHI_MAX_MPC },
        uAObs: { value: 1 },
        uMpcScene: { value: MPC_SCENE },
        uFarClamp: { value: 1e18 },
        uPxScale: { value: 900 },
        uGainExposure: { value: galaxyDisplayGain(900) },
        uMwKeep: { value: 0 },
        uMergeMorph: { value: 0 },
        uMwDiskKeep: { value: 1 },
        uM31DiskKeep: { value: 1 },
        uDebrisMix: { value: 0 },
        uPairGas: { value: new THREE.Vector2() },
        uCull: { value: CULL },
        uStretch: { value: 0 },
        uViewport: { value: new THREE.Vector2(1280, 800) },
        uMaxPointPx: { value: 128 },
        uDpr: { value: 1 },
        uEvolution: { value: evoTex },
        uLnAObs: { value: 0 },
        uMwLum: { value: 1 },
        uDepthRange: tierDepthRange,
        uBeta: relUniforms.uBeta,
        uBoostDirView: relUniforms.uBoostDirView,
    };
}

// The bulk of the population is drawn as GL points (one vertex per galaxy);
// the Local Group chunk -- the only galaxies that grow to hundreds of pixels
// -- as instanced quads with no size limit. Same shader, same photometry.
function makeChunkMesh(c, asPoints = !c.lg) {
    const g = asPoints ? new THREE.BufferGeometry() : quadGeometry();
    const A = asPoints ? THREE.BufferAttribute : THREE.InstancedBufferAttribute;
    if (asPoints) g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(c.count * 3), 3));
    g.setAttribute("aUnit", new A(c.unit, 3));
    g.setAttribute("aDelta", new A(c.delta, 3));
    g.setAttribute("aShape", new A(c.shape, 4));
    g.setAttribute("aPhot", new A(c.phot, 4));
    g.setAttribute("aT", new A(c.t, 1));
    if (!c.seed) c.seed = Float32Array.from({ length: c.count }, (_, i) => galaxySeed(c.gid?.[i] ?? i));
    g.setAttribute("aSeed", new A(c.seed, 1));
    if (!asPoints) g.instanceCount = c.count;
    const defines = asPoints ? { GAL_POINTS: "" } : {};
    const mat = new THREE.ShaderMaterial({
        defines,
        uniforms: { ...state.shared, uCamRel: { value: new THREE.Vector3() } },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        // a quad's winding follows the projected axes: never cull it
        side: asPoints ? THREE.FrontSide : THREE.DoubleSide,
    });
    const mesh = asPoints ? new THREE.Points(g, mat) : new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.name = "galaxies.chunk" + (c.lg ? ".localGroup" : "");
    mesh.userData.center = c.center;
    mesh.userData.radiusMpc = c.radiusMpc;
    mesh.userData.minMV = c.minMV ?? -30;
    mesh.userData.lg = !!c.lg;
    mesh.userData.source = c;
    let maxScale = 0, maxDelta=0;
    for (let i = 0; i < c.count; i++) {
        maxScale=Math.max(maxScale,c.phot[i*4+2]);
        maxDelta=Math.max(maxDelta,Math.hypot(c.delta[i*3],c.delta[i*3+1],c.delta[i*3+2]));
    }
    mesh.userData.maxScaleKpc = maxScale;
    mesh.userData.maxDeltaMpc = maxDelta;
    return mesh;
}

export function initGalaxyPopulation(parent, { seed, options } = {}) {
    if (state.parent) return;
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
    if (q.get("galaxies") === "0") return;
    state.parent = parent;
    state.enabled = true;
    state.group = new THREE.Group();
    state.group.name = "galaxyPopulation";
    state.group.frustumCulled = false;
    parent.add(state.group);
    state.shared = makeShared();
    // Absolute site root: a module worker resolves relative URLs against its
    // own script, not the page.
    const base = new URL(".", location.href).href.replace(/\/+$/, "");
    const msg = { type: "build", id: 1, base, options: { ...(options || {}), ...(seed !== undefined ? { seed } : {}) } };
    state.building = true;
    beginGalaxyCatalog();
    try {
        state.worker = new Worker(new URL("../workers/galaxyPopulationWorker.js", import.meta.url), { type: "module" });
        state.worker.onmessage = e => {
            try { onBuilt(e.data); }
            catch (err) { failBuild(err); }
        };
        state.worker.onerror = failBuild;
        state.worker.onmessageerror = () => failBuild(new Error("Unreadable galaxy population"));
        state.worker.postMessage(msg);
    } catch (err) {
        failBuild(err);
    }
}

function failBuild(err) {
    state.building = false;
    state.error = String(err?.message || err);
    failGalaxyCatalog();
    state.worker?.terminate();
    state.worker = null;
    for (const mesh of state.chunks) {
        state.group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
    }
    state.chunks.length = 0;
    state.catalog = state.lg = null;
    console.warn("galaxy population worker failed:", state.error);
}

function onBuilt(m) {
    state.building = false;
    if (m.type !== "built") throw new Error(m.message || "build failed");
    state.catalog = m.catalog;
    for (const c of m.chunks) {
        const mesh = makeChunkMesh(c);
        state.group.add(mesh);
        state.chunks.push(mesh);
        if (c.lg) initLocalGroup(c, mesh);
    }
    state.stats.buildMs = m.ms;
    publishGalaxyCatalog(m.catalog, m.chunks, state.lg);
    state.ready = true;
    state.worker?.terminate();
    state.worker = null;
}

// --- Local Group dynamics ---------------------------------------------------------
// M31 and every Local Group member within 300 kpc of it (M33, M32, NGC 205,
// the Andromeda dwarfs) ride M31's trajectory; everything else in the Local
// Group keeps its catalog position relative to the Galactic centre.
function initLocalGroup(c, mesh) {
    const cat = state.catalog;
    let m31 = -1;
    for (let k = 0; k < c.count; k++) {
        const nm = cat.names[cat.name[c.gid[k]]];
        if (nm === "Andromeda") { m31 = k; break; }
    }
    const base = Float32Array.from(c.delta);
    const rides = new Uint8Array(c.count);
    if (m31 >= 0) {
        const mx = base[m31 * 3], my = base[m31 * 3 + 1], mz = base[m31 * 3 + 2];
        for (let k = 0; k < c.count; k++) {
            if (Math.hypot(base[k * 3] - mx, base[k * 3 + 1] - my, base[k * 3 + 2] - mz) < 0.3) rides[k] = 1;
        }
        // flag M31 as a merger participant (T + 200)
        c.t[m31] = 200 + c.t[m31];
        mesh.geometry.attributes.aT.needsUpdate = true;
        // its disk axis: the orientation the tidal model uses (i = 77 deg,
        // PA = 38 deg, near side NW), so sprite and debris agree
        const nrm = andromedaDiskFrame().n;
        c.shape[m31 * 4] = nrm[0]; c.shape[m31 * 4 + 1] = nrm[1]; c.shape[m31 * 4 + 2] = nrm[2];
        mesh.geometry.attributes.aShape.needsUpdate = true;
    }
    state.lg = { mesh, base, rides, m31, m31Base: m31 >= 0 ? [base[m31 * 3], base[m31 * 3 + 1], base[m31 * 3 + 2]] : null, last: [NaN, NaN, NaN] };
}

// Photometry of the merging pair from the Local Group chunk:
// { mw: { MV, bv, hKpc, bulge }, m31: {...} } or null until built.
export function mergerParticipants() {
    const lg = state.lg;
    if (!lg || lg.m31 < 0) return null;
    const ph = lg.mesh.geometry.attributes.aPhot.array, tt = lg.mesh.geometry.attributes.aT.array;
    let mw = -1;
    for (let k = 0; k < tt.length; k++) if (tt[k] > 99 && tt[k] < 199) { mw = k; break; }
    if (mw < 0) return null;
    const rec = k => ({ MV: ph[k * 4], bv: ph[k * 4 + 1], hKpc: ph[k * 4 + 2], bulge: ph[k * 4 + 3] });
    return { mw: rec(mw), m31: rec(lg.m31) };
}
// The layer's shared uniforms (the tidal debris renders with the same ones).
export function galaxySharedUniforms() { return state.shared; }

// M31's GC-relative world-frame position (Mpc) at its catalog epoch, or null.
export function andromedaCatalogMpc() {
    return state.lg?.m31Base || null;
}

// Same two samples as lightCone() in the vertex shader.
function apparentScale(chi) {
    const u = Math.min(LC_N - 1, chi / CHI_MAX_MPC * (LC_N - 1));
    const j = Math.floor(u), f = u - j, lc = state.lcData;
    return state.shared.uAObs.value * Math.exp(lc[j] * (1 - f) + lc[Math.min(j + 1, LC_N - 1)] * f);
}

// Read-only live view. Keep the catalog gid and sample the sprite's apparent
// position in camera-relative world axes, including M31's retarded offset.
export function localGroupDisplayMember(name) {
    const mesh = state.lg?.mesh;
    if (!mesh) return null;
    const cat = state.catalog, chunk = mesh.userData.source;
    const k = chunk.gid.findIndex(id => cat.names[cat.name[id]] === name);
    if (k < 0) return null;
    const i = k * 3;
    return {
        gid: chunk.gid[k], magnitude: chunk.phot[k * 4],
        apparentMpc(out) {
            const cr = mesh.material.uniforms.uCamRel.value;
            const x = chunk.unit[i] - cr.x, y = chunk.unit[i + 1] - cr.y, z = chunk.unit[i + 2] - cr.z;
            const scale = apparentScale(Math.hypot(x, y, z));
            return out.set(x * scale + chunk.delta[i], y * scale + chunk.delta[i + 1], z * scale + chunk.delta[i + 2]);
        },
    };
}

function updateLocalGroup(m31NowMpc) {
    const lg = state.lg;
    if (!lg || !lg.m31Base || !m31NowMpc) return;
    const dx = m31NowMpc[0] - lg.m31Base[0], dy = m31NowMpc[1] - lg.m31Base[1], dz = m31NowMpc[2] - lg.m31Base[2];
    if (Math.abs(dx - lg.last[0]) + Math.abs(dy - lg.last[1]) + Math.abs(dz - lg.last[2]) < 1e-6) return;
    lg.last[0] = dx; lg.last[1] = dy; lg.last[2] = dz;
    const attr = lg.mesh.geometry.attributes.aDelta;
    const d = attr.array;
    for (let k = 0; k < lg.rides.length; k++) {
        if (!lg.rides[k]) continue;
        d[k * 3] = lg.base[k * 3] + dx; d[k * 3 + 1] = lg.base[k * 3 + 1] + dy; d[k * 3 + 2] = lg.base[k * 3 + 2] + dz;
    }
    attr.needsUpdate = true;
}

// --- Exposure ------------------------------------------------------------------------
// Inside the Milky Way every layer shares the stellar exposure. Outside it no
// star can be resolved any more, and the scene is galaxies: resolved ones
// keep their surface brightness at any distance, unresolved ones fade as
// d^-2 while ever more of them crowd the view, so no fixed exposure works.
// The layer meters like a camera: every few frames it projects a fixed
// sample of the population plus every Local Group member (the Milky Way
// included, even while render/galaxyVolume.js draws it) and exposes so that
// the brightest EXPOSURE.brightFrac of the screen's pixels sit at
// EXPOSURE.target (the brightest objects may saturate; the field does not).
// It adapts in log space with a ~0.6 s time constant, and blends in as the
// camera leaves the Milky Way's stellar disk (galaxyExposureBlend: from 0.3
// to 3 kpc outside it), where the volumetric Milky Way switches to the same
// exposure (stellarAppearance.extragalacticExposure). A resolved galaxy in
// view overrides the field metering (see the end of meterExposure). One
// exposure scales every galaxy, so relative brightness is exact.
const EXPOSURE = { seen:null, gain: galaxyDisplayGain(900), sample: null, n: 12000, every: 8, target: 0.9, brightFrac: 0.002, resolvedPx: 30, resolvedSpan: 30, resolvedHeadroom: 1.2, tau: 0.6, value: 1, auto: 1, frame: 0, t: 0, min: 0.0001, max: 1e8, fresh: true };
const _mPeak = new Float32Array(EXPOSURE.n + 512), _mFoot = new Float32Array(EXPOSURE.n + 512), _mFootOwn = new Float32Array(EXPOSURE.n + 512), _mW = new Float32Array(EXPOSURE.n + 512), _mIdx = new Uint32Array(EXPOSURE.n + 512);
// Peak display value (at exposure 1) and pixel footprint of one galaxy.
function galaxyPeak(MV, hKpc, d, pxScale, out) {
    const dPc = Math.max(d,1e-10) * 1e6;
    const flux = Math.pow(10, -0.4 * (MV - 4.83)) / (12.566370614 * dPc * dPc) * pxScale * pxScale * EXPOSURE.gain;
    const hPx = hKpc * 1e3 / dPc * pxScale;
    const area = Math.max(hPx * hPx * 0.5, 0.5625);
    out[0] = flux / (6.283185307 * area);
    out[1] = 25.13 * area;                          // ~pixels within two scale lengths
    return out;
}
const _pf = [0, 0];
function inView(e, x, y, z, tanX, tanY, marginRad = 0, normal=null, q=.15, bulge=.28, h=1) {
    const vx = e[0] * x + e[3] * y + e[6] * z, vy = e[1] * x + e[4] * y + e[7] * z, vz = e[2] * x + e[5] * y + e[8] * z;
    if(normal){
        const [nx,ny,nz]=normal;
        const nv=[e[0]*nx+e[3]*ny+e[6]*nz,e[1]*nx+e[4]*ny+e[7]*nz,e[2]*nx+e[5]*ny+e[8]*nz];
        return galaxyVisibleColumnWeight([vx,vy,vz],nv,h,q,bulge,[1/tanX,1/tanY,0,0]);
    }
    if(marginRad>0){
        const m=marginRad*Math.max(1e-6,Math.hypot(vx,vy,vz));
        return galaxyScreenBounds([vx,vy,vz],m,[1/tanX,1/tanY,0,0])!==null;
    }
    return vz<0 && Math.abs(vx)<=-vz*tanX && Math.abs(vy)<=-vz*tanY;
}
// Photographic metering: the level reached by the brightest brightFrac of
// the screen's pixels, estimated from the galaxies in view (a fixed sample
// of the catalogue weighted up to the whole population, plus every Local
// Group member at its own weight).
function meterExposure(camGC, viewRot, pxScale, tanX, tanY, screenPx) {
    const cat = state.catalog;
    if (!cat) return EXPOSURE.auto;
    if (!EXPOSURE.sample) {
        const n = Math.min(EXPOSURE.n, cat.count);
        EXPOSURE.sample = new Int32Array(n);
        for (let k = 0; k < n; k++) EXPOSURE.sample[k] = Math.floor((k + 0.5) * cat.count / n);
        EXPOSURE.seen=new Int32Array(cat.count);
    }
    EXPOSURE.seen.fill(-1);
    const e = viewRot.elements;
    const pos = cat.pos, MV = cat.MV;
    const w = cat.count / EXPOSURE.sample.length;
    let m = 0;
    for (let k = 0; k < EXPOSURE.sample.length; k++) {
        const i = EXPOSURE.sample[k];
        if (cat.unit[i] === cat.localGroupUnit) continue;
        const x = pos[i * 3] - camGC[0], y = pos[i * 3 + 1] - camGC[1], z = pos[i * 3 + 2] - camGC[2];
        const d = Math.hypot(x, y, z);
        if (!(d > 1e-4) || !inView(e, x, y, z, tanX, tanY)) continue;
        galaxyPeak(MV[i], cat.hKpc[i], d, pxScale, _pf);
        _mPeak[m] = _pf[0]; _mFoot[m] = _pf[1] * w; _mFootOwn[m] = _pf[1]; _mW[m] = 1; m++;
        EXPOSURE.seen[i]=m-1;
    }
    // The stride sample can miss the very galaxy surrounding the camera.
    // Include resolved-near sources exactly once from their current apparent
    // light-cone positions. A cheap squared-distance bound rejects almost
    // every entry before square roots, exponentials or projection work.
    const aObs=state.shared.uAObs.value,lc=state.lcData;
    const minFactor=Math.max(1e-30,aObs*Math.exp(lc[LC_N-1]));
    for(const mesh of state.chunks){
        if(mesh.userData.lg || m>=_mPeak.length) continue;
        const c=mesh.userData.source;
        const crx=camGC[0]/aObs-c.center[0],cry=camGC[1]/aObs-c.center[1],crz=camGC[2]/aObs-c.center[2];
        const reach=(mesh.userData.maxScaleKpc*.1+mesh.userData.maxDeltaMpc)/minFactor;
        const reach2=reach*reach;
        for(let k=0;k<c.count && m<_mPeak.length;k++){
            const i=c.gid[k];
            const rx=c.unit[k*3]-crx,ry=c.unit[k*3+1]-cry,rz=c.unit[k*3+2]-crz;
            const chi2=rx*rx+ry*ry+rz*rz;if(chi2>reach2) continue;
            const chi=Math.sqrt(chi2),u=Math.min(LC_N-1,chi/CHI_MAX_MPC*(LC_N-1)),j=Math.floor(u),f=u-j;
            const factor=aObs*Math.exp(lc[j]*(1-f)+lc[Math.min(j+1,LC_N-1)]*f);
            const x=rx*factor+c.delta[k*3],y=ry*factor+c.delta[k*3+1],z=rz*factor+c.delta[k*3+2];
            const d=Math.hypot(x,y,z),h=c.phot[k*4+2];
            if(d>h*.1) continue;
            const visible=inView(e,x,y,z,tanX,tanY,8*h*.001/Math.max(d,1e-6),
                [c.shape[k*4],c.shape[k*4+1],c.shape[k*4+2]],c.shape[k*4+3],c.phot[k*4+3],h*.001);
            if(visible<=0) continue;
            galaxyPeak(c.phot[k*4],h,d,pxScale,_pf);
            _pf[0]*=galaxyInteriorMeterBoost(d/Math.max(h*.001,1e-10),c.shape[k*4+3],c.phot[k*4+3]);
            const slot=EXPOSURE.seen[i]>=0?EXPOSURE.seen[i]:m++;
            _mPeak[slot]=_pf[0];_mFootOwn[slot]=Math.min(_pf[1],screenPx);_mFoot[slot]=visible>=1?_mFootOwn[slot]:0;_mW[slot]=visible;
            EXPOSURE.seen[i]=slot;
        }
    }
    const lg = state.lg;
    // The Milky Way while the volume draws it: its measured brightest pixels
    // (render/galaxyVolume.js), not the sprite model's estimate. As the
    // volume fades into the sprite (its opacity), the two entries share the
    // weight, so the exposure follows the handover without a jump.
    const vol = galaxyVolumeMeter();
    if (vol.live && vol.peak > 0 && m < _mPeak.length) {
        _mW[m] = vol.opacity;
        _mPeak[m] = vol.peak; _mFootOwn[m] = vol.cover * screenPx;
        _mFoot[m] = Math.min(vol.corePx, _mFootOwn[m]) * vol.opacity; m++;
    }
    if (lg) {
        const d3 = lg.mesh.geometry.attributes.aDelta.array;
        const ph = lg.mesh.geometry.attributes.aPhot.array;
        const tt = lg.mesh.geometry.attributes.aT.array;
        for (let k = 0; k < lg.rides.length && m < _mPeak.length; k++) {
            const wk = tt[k] > 99 && tt[k] < 199 ? 1 - vol.opacity : 1;   // the Milky Way: shared with the volume above
            if (!(wk > 0)) continue;
            const x = d3[k * 3] - camGC[0], y = d3[k * 3 + 1] - camGC[1], z = d3[k * 3 + 2] - camGC[2];
            const d = Math.hypot(x, y, z);
            const rad = 8 * ph[k * 4 + 2] * 1e-3 / Math.max(d, 1e-6);
            const shape=lg.mesh.geometry.attributes.aShape.array;
            const visible=inView(e,x,y,z,tanX,tanY,rad,[shape[k*4],shape[k*4+1],shape[k*4+2]],shape[k*4+3],ph[k*4+3],ph[k*4+2]*.001);
            if (!Number.isFinite(d) || visible<=0) continue;
            galaxyPeak(ph[k * 4], ph[k * 4 + 2], d, pxScale, _pf);
            const q0=lg.mesh.geometry.attributes.aShape.array[k*4+3];
            _pf[0]*=galaxyInteriorMeterBoost(d/Math.max(ph[k*4+2]*.001,1e-10),q0,ph[k*4+3]);
            _mPeak[m] = _pf[0]; _mFootOwn[m] = Math.min(_pf[1], screenPx); _mFoot[m] = visible>=1?_mFootOwn[m]*wk:0; _mW[m] = wk * visible; m++;
        }
    }
    if (!m) return EXPOSURE.auto;
    for (let k = 0; k < m; k++) _mIdx[k] = k;
    const idx = _mIdx.subarray(0, m).sort((a, b) => _mPeak[b] - _mPeak[a]);
    const want = EXPOSURE.brightFrac * screenPx;
    let acc=0,ref=0;
    for(let k=0;k<m;k++){
        if(_mFoot[idx[k]]<=0) continue;
        ref=_mPeak[idx[k]];acc+=_mFoot[idx[k]];
        if(acc>=want) break;
    }
    // Partially visible sources supply the smooth resolved constraint below,
    // not a full central peak in the field percentile. Otherwise crossing
    // brightFrac with a fading footprint causes a huge exposure step.
    // Resolved galaxies: when a galaxy spans more than a few tens of pixels
    // (the Milky Way seen from above its disk or from the Local Group, a
    // neighbour), the brightest such core is exposed EXPOSURE.resolvedHeadroom
    // above the metering target -- near white, its disk in the mid-tones --
    // so it keeps its structure instead of burning to a white disk while the
    // exposure chases the faint field around it, and zooming into it does
    // not re-expose. Otherwise the field's brightest pixels set it. A galaxy
    // counts as resolved progressively, as its footprint grows from
    // resolvedPx to resolvedPx * resolvedSpan pixels, so zooming out of the
    // Local Group hands the exposure to the field gradually, not in a jump;
    // the most demanding galaxy wins.
    const field = ref > 0 ? EXPOSURE.target / ref : EXPOSURE.auto;
    const lnField = Math.log(field), lnSpan = Math.log(EXPOSURE.resolvedSpan);
    let ln = Infinity;
    for (let k = 0; k < m; k++) {
        if (!(_mFootOwn[k] > EXPOSURE.resolvedPx) || !(_mPeak[k] > 0)) continue;
        const t = Math.min(1, Math.log(_mFootOwn[k] / EXPOSURE.resolvedPx) / lnSpan);
        const lnRes = Math.log(EXPOSURE.resolvedHeadroom * EXPOSURE.target / _mPeak[k]);
        ln = Math.min(ln, lnField + (lnRes - lnField) * t * t * (3 - 2 * t) * _mW[k]);
    }
    return ln < Infinity ? Math.exp(ln) : field;
}

// --- Per frame ---------------------------------------------------------------------
const _v = new THREE.Matrix3(), _r = new THREE.Matrix4();
/**
 * @param {THREE.Camera} camera
 * @param {object} f  { tSim (s), gcScene [x,y,z] scene units, exposure, pxScale,
 *                      mwKeep 0..1, mergeMorph 0..1, m31Mpc [x,y,z] GC-relative world Mpc (or null) }
 */
export function updateGalaxyPopulation(camera, f) {
    if (!state.ready) return;
    const t0 = PERF.enabled ? performance.now() : 0;
    const s = state.shared;
    // epoch and light-cone table
    const lnAObs = lnScaleFactorAt(cosmicTimeGyr(f.tSim));
    if (!(Math.abs(lnAObs - state.lcLnA) < 1e-7)) {
        buildLightConeTable(lnAObs, CHI_MAX_MPC, LC_N, state.lcData);
        state.lcTex.needsUpdate = true;
        state.lcLnA = lnAObs;
    }
    const aObs = Math.exp(lnAObs);
    s.uAObs.value = Number.isFinite(aObs) ? aObs : 1e30;
    s.uLnAObs.value = Number.isFinite(lnAObs) ? lnAObs : 0;
    s.uMwLum.value = f.mwLum ?? 1;
    // world axes -> view: view rotation * (world -> scene axis map)
    camera.updateMatrixWorld();
    _r.copy(camera.matrixWorldInverse);
    const e = _r.elements;
    // rotation part R (row-major r_ij = e[j*4+i]); scene = S world with
    // S = [[1,0,0],[0,0,1],[0,-1,0]]  ->  (R S)_ij = R_i0 S_0j + R_i1 S_1j + R_i2 S_2j
    const R = (i, j) => e[j * 4 + i];
    _v.set(
        R(0, 0), -R(0, 2), R(0, 1),
        R(1, 0), -R(1, 2), R(1, 1),
        R(2, 0), -R(2, 2), R(2, 1),
    );
    s.uWorldToView.value.copy(_v);
    s.uPxScale.value = f.pxScale;
    if (f.viewport) s.uViewport.value.set(f.viewport[0], f.viewport[1]);
    if (f.dpr) s.uDpr.value = f.dpr;
    if (f.maxPointPx) s.uMaxPointPx.value = Math.min(256, f.maxPointPx / (f.dpr || 1));
    s.uMwKeep.value = f.mwKeep;
    s.uMergeMorph.value = f.mergeMorph || 0;
    s.uMwDiskKeep.value = f.mwDiskKeep ?? 1;
    s.uM31DiskKeep.value = f.m31DiskKeep ?? 1;
    s.uFarClamp.value = camera.far * 0.8;
    updateLocalGroup(f.m31Mpc);
    // camera comoving position relative to the Galactic centre (float64)
    const p = camera.position;
    const cx = (p.x - f.gcScene[0]) / MPC_SCENE, cy = -(p.z - f.gcScene[2]) / MPC_SCENE, cz = (p.y - f.gcScene[1]) / MPC_SCENE;
    // exposure: shared stellar exposure inside the Milky Way, metered beyond
    const now = typeof performance !== "undefined" ? performance.now() / 1000 : 0;
    const dt = EXPOSURE.t ? Math.min(0.5, Math.max(0, now - EXPOSURE.t)) : 1;
    EXPOSURE.t = now;
    // display gain for this view's pixel scale (device px, galaxyVolume.js)
    EXPOSURE.gain = galaxyDisplayGain(f.pxScale * (f.dpr || 1));
    const blend = galaxyExposureBlend(cx, cy, cz);
    if (blend > 0 && (EXPOSURE.frame++ % EXPOSURE.every === 0)) {
        const tanY = Math.tan(camera.fov * Math.PI / 360), tanX = tanY * camera.aspect;
        const screenPx = f.viewport ? f.viewport[0] * f.viewport[1] : 1e6;
        const target = Math.min(f.overview ? EXPOSURE.max : Math.max(f.exposure, 8), Math.max(EXPOSURE.min, meterExposure([cx, cy, cz], _v, f.pxScale, tanX, tanY, screenPx)));
        const k = EXPOSURE.fresh ? 1 : 1 - Math.exp(-dt * EXPOSURE.every / EXPOSURE.tau);
        EXPOSURE.fresh = false;
        EXPOSURE.auto = Math.exp(Math.log(EXPOSURE.auto) + (Math.log(target) - Math.log(EXPOSURE.auto)) * k);
    } else if (blend <= 0) { EXPOSURE.auto = Math.max(EXPOSURE.min, f.exposure); EXPOSURE.fresh = true; }
    // A direct approach can leave the high-gain overview between metering
    // ticks. Apply the travel ceiling on that first frame too.
    if (!f.overview) EXPOSURE.auto = Math.min(EXPOSURE.auto, Math.max(f.exposure, 8));
    EXPOSURE.value = Math.exp(Math.log(Math.max(1e-6, f.exposure)) * (1 - blend) + Math.log(EXPOSURE.auto) * blend);
    extragalacticExposure.value = EXPOSURE.auto;
    extragalacticExposure.blend = blend;
    // A resolved galaxy filling much of the view is shown near-linearly so
    // its dust lanes and arms keep their contrast (a log-like stretch lifts
    // the interarm disk to the arms' level); a small one, the faint field
    // and tidal debris get the full stretch.
    const vm = galaxyVolumeMeter();
    const stretch = (f.overview ? blend : 0) * (1 - 0.7 * (vm.fresh ? smooth(0.02, 0.25, vm.cover) : 0));
    extragalacticExposure.stretch = stretch;
    s.uStretch.value = stretch;
    s.uCull.value = CULL * (1 - stretch + stretch * EXT_STRETCH.cullScale);
    s.uGainExposure.value = EXPOSURE.gain * EXPOSURE.value;
    // Chunk culling (CPU): outside the view cone, or too faint to reach the
    // display even at its brightest member's nearest possible distance.
    const tanY = Math.tan(camera.fov * Math.PI / 360), tanX = tanY * camera.aspect;
    const halfDiag = Math.atan(Math.hypot(tanX, tanY));
    const ev = _v.elements;
    const gainE = s.uGainExposure.value * f.pxScale * f.pxScale / (12.566370614 * 3.5343);
    let vis = 0;
    for (let index = 0; index < state.chunks.length; index++) {
        let mesh = state.chunks[index];
        const c = mesh.userData.center;
        // The camera enters comoving coordinates (divided by a_obs) for every
        // chunk; the Local Group's members sit at the origin unit with
        // proper offsets, so they do not expand.
        const k = 1 / s.uAObs.value;
        const rx = cx * k - c[0], ry = cy * k - c[1], rz = cz * k - c[2];
        // Nearby catalog galaxies need uncapped quads too, not only the
        // Local Group. Swap the one representation before the GL point limit
        // is reached, with hysteresis. No double-drawing or resident copy.
        if (!mesh.userData.lg) {
            const a = s.uAObs.value;
            const chi=Math.hypot(rx,ry,rz), radius=mesh.userData.radiusMpc*1.05+.5;
            // Conservative apparent-distance lower bound on the light cone.
            // Observer-epoch distance alone under-promotes redshifted chunks.
            const u=Math.min(LC_N-1,(chi+radius)/CHI_MAX_MPC*(LC_N-1));
            const j=Math.floor(u), fLC=u-j;
            const ratio=Math.exp(state.lcData[j]*(1-fLC)+state.lcData[Math.min(j+1,LC_N-1)]*fLC);
            // Unit centers are comoving, aDelta is a proper offset. Keep a
            // proper-radius allowance unscaled even at early emission epochs.
            const nearest=Math.max(0,(chi-radius)*a*ratio-radius);
            const quad = needsGalaxyQuads(nearest,0,mesh.userData.maxScaleKpc,
                f.pxScale,s.uMaxPointPx.value,!mesh.isPoints) || s.uMaxPointPx.value<44;
            if (quad === !!mesh.isPoints) {
                const old = mesh;
                mesh = makeChunkMesh(old.userData.source, !quad);
                state.group.remove(old); old.geometry.dispose(); old.material.dispose();
                state.group.add(mesh); state.chunks[index] = mesh;
            }
        }
        mesh.material.uniforms.uCamRel.value.set(rx, ry, rz);
        if (mesh.userData.lg || s.uBeta.value > 0) { mesh.visible = true; vis++; continue; }
        const R = mesh.userData.radiusMpc * 1.05 + 0.5;
        const d = Math.hypot(rx, ry, rz);
        let show = d <= R;
        if (!show) {
            // view-space direction of the chunk centre (from the camera)
            const x = -rx, y = -ry, z = -rz;
            const vx = ev[0] * x + ev[3] * y + ev[6] * z, vy = ev[1] * x + ev[4] * y + ev[7] * z, vz = ev[2] * x + ev[5] * y + ev[8] * z;
            const ang = Math.acos(Math.max(-1, Math.min(1, -vz / d)));
            show = ang - Math.asin(Math.min(1, R / d)) <= halfDiag;
            if (show) {
                const dn = Math.max(d - R, 1e-3) * 1e6;
                show = Math.pow(10, -0.4 * (mesh.userData.minMV - 4.83)) / (dn * dn) * gainE >= s.uCull.value;
            }
        }
        mesh.visible = show;
        if (show) vis++;
    }
    state.stats.visibleChunks = vis;
    if (PERF.enabled) markPerf("galaxies.update", performance.now() - t0, { chunks: vis });
}

export function galaxyPopulationStatus() {
    return {
        exposure: EXPOSURE.value, visibleChunks: state.stats.visibleChunks,
        enabled: state.enabled, ready: state.ready, building: state.building, error: state.error,
        galaxies: state.catalog?.count || 0, chunks: state.chunks.length, stats: state.catalog?.stats || null,
        buildMs: state.stats.buildMs,
    };
}

export function galaxyCatalog() { return state.catalog; }

export function pickGalaxy(camera, x, y, width, height) {
    if (!state.ready || !state.group.visible) return null;
    return galaxyHit(state.chunks, state.shared, state.lcData, CHI_MAX_MPC,
        camera.projectionMatrix, x, y, width, height);
}

// Bounded sample for the qualitative gravity overlay. Reuse the displayed
// light-cone positions, including the live Local Group merger offsets, so
// flow sources follow the same galaxies rather than their catalog epoch.
// Large chunks represent unresolved populations with at most 256 candidates.
export function galaxyFlowSources(camera, scale, limit = 20, includeHalos = false, localGroup = null, origin = camera.position) {
    if (!state.ready) return [];
    const candidates = [];
    const a = state.shared.uAObs.value;
    let sampled = 0;
    // Rendering visibility must never select gravity sources: turning the
    // camera cannot switch off an off-screen attractor. Select around the
    // view's target instead; every chunk already has current uCamRel data.
    const distance = mesh => {
        const cr = mesh.material.uniforms.uCamRel.value;
        return Math.hypot(-cr.x*a*MPC_SCENE + camera.position.x-origin.x,
            -cr.z*a*MPC_SCENE + camera.position.y-origin.y,
            cr.y*a*MPC_SCENE + camera.position.z-origin.z);
    };
    const chunks = state.chunks.filter(m => localGroup === null || m.userData.lg === localGroup)
        .sort((x,y) => distance(x)-distance(y));
    for (const mesh of chunks) {
        const g = mesh.geometry.attributes;
        const n = g.aPhot.count, stride = mesh.userData.lg ? 1 : Math.max(1, Math.ceil(n / 256));
        const cr = mesh.material.uniforms.uCamRel.value;
        for (let i = 0; i < n; i += stride) {
            if (!mesh.userData.lg && sampled++ >= 4096) break;
            const rx = g.aUnit.getX(i) - cr.x, ry = g.aUnit.getY(i) - cr.y, rz = g.aUnit.getZ(i) - cr.z;
            const factor = apparentScale(Math.hypot(rx, ry, rz));
            const x = (rx * factor + g.aDelta.getX(i)) * MPC_SCENE;
            const y = (rz * factor + g.aDelta.getZ(i)) * MPC_SCENE;
            const z = -(ry * factor + g.aDelta.getY(i)) * MPC_SCENE;
            const d = Math.hypot(x, y, z);
            if (!Number.isFinite(d) || Math.hypot(camera.position.x+x-origin.x,
                camera.position.y+y-origin.y,camera.position.z+z-origin.z) > scale * 8) continue;
            const type = g.aT.getX(i);
            // MW is supplied separately using its declared NFW halo.
            if (type > 99 && type < 199) continue;
            const mv = g.aPhot.getX(i);
            const gid = mesh.userData.source.gid?.[i];
            const name = mesh.userData.lg ? state.catalog.names[state.catalog.name[gid]] : null;
            // Each named total replaces its stellar estimate once, before grouping.
            const known = name && Object.hasOwn(LOCAL_GROUP_TOTALS, name);
            const core = (type >= 199 && includeHalos ? TIDES.aM31Kpc * .001 : Math.max(.001, g.aPhot.getZ(i) * .003)) * MPC_SCENE;
            const mass = known && includeHalos ? LOCAL_GROUP_TOTALS[name] : flowMassFromMagnitude(mv);
            candidates.push({ x: camera.position.x + x, y: camera.position.y + y,
                z: camera.position.z + z, mass, core, score: mass / Math.max(core * core, d * d),
                id: String(gid ?? i), label: known ? name : 'Catalog galaxies' });
        }
    }
    const grouped = coarsenGalaxyWells(candidates, scale, origin);
    grouped.sort((x, y) => y.score - x.score);
    return grouped.slice(0, limit);
}

// Test hook: a standalone chunk mesh with its own shared uniforms (smokes).
export function makeGalaxyChunkForTest(c) {
    if (!state.shared) state.shared = makeShared();
    return { mesh: makeChunkMesh(c), shared: state.shared };
}

function smooth(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}

// How far the camera is out of the Milky Way's stellar disk, 0..1: inside
// the disk (R < 20 kpc, |z| < 0.6 kpc) the sky is resolved stars and the
// stellar exposure rules; a few kpc above it, or beyond its edge, the
// Galaxy is an object in the view, photographed like any other. (x, y, z):
// camera relative to the Galactic centre, world axes, Mpc.
const NGP_WORLD = galacticToWorld([0, 0, 1]);
export function galaxyExposureBlend(x, y, z) {
    const zk = (x * NGP_WORLD[0] + y * NGP_WORLD[1] + z * NGP_WORLD[2]) * 1000;
    const rk = Math.sqrt(Math.max(0, (x * x + y * y + z * z) * 1e6 - zk * zk));
    return smooth(0.3, 3, Math.max(rk - 20, Math.abs(zk) - 0.6));
}
