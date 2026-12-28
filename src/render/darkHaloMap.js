// A single transparent draw in the far tier. Each ray shows the maximum
// increase in NFW well depth from the eye to the closest point on that ray.
// Thus an observer inside a halo sees structure toward its centre and no
// uniform foreground veil looking away. The luminous scene is untouched.
import * as THREE from 'three';
import { DARK_MATTER, K, PC_KM } from '../constants.js';
import { relUniforms } from '../relView.js';
import { RELATIVISTIC_VIEW_GLSL } from './viewBrightness.js';
import { smooth01 } from '../format.js';
import { galacticCenterScene } from '../universe/starfield.js';
import { haloProfile, haloPotentialDepth, LOCAL_GROUP_TOTALS } from '../universe/darkHalos.js';
import { galaxyCatalog, localGroupDisplayMember } from './galaxyPopulationRender.js';

const mw = haloProfile('Milky Way');
const depthUnit = haloPotentialDepth(mw, 0);
const names = Object.keys(LOCAL_GROUP_TOTALS);
const vertexShader = /* glsl */`
${RELATIVISTIC_VIEW_GLSL}
attribute vec3 aCenter;
attribute vec3 aDepth;
varying vec3 vRay, vCenter, vDepth;
void main() {
    float doppler;
    vCenter = length(aCenter) > 0.0 ? relApplyView(aCenter, 5500.0, doppler) : aCenter;
    vDepth = aDepth;
    vec2 zoom = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    vec2 ndc = position.xy;
    // A conservative projected box bounds the work outside the sphere.
    // aCenter is in virial radii, already rotated into camera space.
    if (-vCenter.z > 1.0) {
        vec2 edge = vCenter.xy + position.xy;
        ndc = clamp(zoom * edge / (-vCenter.z - sign(edge * position.xy)), -1.0, 1.0);
    }
    vRay = vec3(ndc / zoom, -1.0);
    gl_Position = vec4(ndc, 0.0, 1.0);
}`;

const fragmentShader = /* glsl */`
varying vec3 vRay, vCenter, vDepth;
void main() {
    vec3 ray = normalize(vRay);
    float r = length(vCenter - ray * max(dot(ray, vCenter), 0.0));
    float x = min(r, 1.0) * ${DARK_MATTER.CONCENTRATION.toFixed(6)};
    float well = x < 0.001 ? 1.0 - 0.5*x : log(1.0 + x) / x;
    float depth = max(0.0, vDepth.x * well - vDepth.y);
    // Three contours at 5%, 20% and 50% of the central MW well depth.
    float width = max(0.0001, fwidth(depth));
    vec3 delta = abs(vec3(depth) - vec3(0.05, 0.2, 0.5));
    float line = 1.0 - smoothstep(0.15, 1.15, min(delta.x, min(delta.y, delta.z)) / width);
    float ink = min(1.0, sqrt(depth));
    vec3 color = mix(vec3(0.02,0.42,0.41), vec3(0.43,0.99,0.75), ink);
    float alpha = (0.45 * ink + 0.37 * line * smoothstep(0.0, 0.03, depth)) * vDepth.z;
    gl_FragColor = vec4(color, alpha);
}`;

function makeMap(parent) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
    g.setIndex([0,1,2, 0,2,3]);
    const capacity = names.length + 1;
    g.setAttribute('aCenter', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
    g.setAttribute('aDepth', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
    const material = new THREE.ShaderMaterial({
        vertexShader, fragmentShader, uniforms: relUniforms, transparent: true, depthWrite: false, depthTest: false,
        blending: THREE.AdditiveBlending,
    });
    const map = new THREE.Mesh(g, material);
    map.name = 'gravity.darkHaloMap';
    map.frustumCulled = false;
    parent.add(map);
    return map;
}

let mesh, catalog;
const members = [mw];
// Resolve four named members only once per catalog. Their apparent positions
// continue to follow the live sprite buffer without a per-frame catalog scan.
export function haloMembers() {
    const next = galaxyCatalog();
    if (next !== catalog) {
        catalog = next;
        members.length = 1;
        members[0] = { ...mw, ...localGroupDisplayMember('MILKY WAY') };
        for (const name of names) {
            const member = localGroupDisplayMember(name);
            const profile = member && haloProfile(name, member.magnitude);
            if (profile) members.push({ ...profile, ...member });
        }
    }
    return members;
}

const center = new THREE.Vector3();
const rotation = new THREE.Matrix3();
export function updateHaloMap(enabled, parent, camera, zoomScene, pxScale) {
    const fade = enabled ? smooth01(1500, 8000, zoomScene / (PC_KM * K)) : 0;
    if (!fade) {
        if (mesh) mesh.visible = false;
        return false;
    }
    mesh ??= makeMap(parent);
    const { aCenter, aDepth } = mesh.geometry.attributes;
    rotation.setFromMatrix4(camera.matrixWorldInverse);
    let count = 0;
    for (const profile of haloMembers()) {
        if (profile.apparentMpc) {
            profile.apparentMpc(center);
            center.set(center.x, center.z, -center.y).multiplyScalar(1e6 / profile.radiusPc);
        } else {
            // The MW volume can render before the catalog is available.
            center.fromArray(galacticCenterScene()).sub(camera.position).divideScalar(profile.radiusPc * PC_KM * K);
        }
        center.applyMatrix3(rotation);
        const d = center.length();
        const opacity = fade * smooth01(4, 20, pxScale / Math.max(1, d));
        if (!(opacity > 0 && (center.z < 1 || relUniforms.uBeta.value > 0))) continue;
        const scale = profile.potentialScale / depthUnit;
        const baseline = (haloPotentialDepth(profile, d * profile.radiusPc) + profile.potentialScale *
            Math.log1p(DARK_MATTER.CONCENTRATION) / DARK_MATTER.CONCENTRATION) / depthUnit;
        aCenter.setXYZ(count, center.x, center.y, center.z);
        aDepth.setXYZ(count, scale, baseline, opacity);
        count++;
    }
    mesh.visible = count > 0;
    mesh.geometry.instanceCount = count;
    aCenter.needsUpdate = aDepth.needsUpdate = true;
    return mesh.visible;
}
