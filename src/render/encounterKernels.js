import * as THREE from "three";
import { RELATIVISTIC_VIEW_GLSL } from "./viewBrightness.js";
import { EXT_STRETCH_GLSL } from "./stellarAppearance.js";

// Both resolutions integrate the SAME oriented Gaussian along the forward
// ray. A camera inside a tail sees its remaining column, even if the centre
// is behind the eye. Broad kernels can be evaluated on a much smaller
// target: partition their light before the nonlinear display transform.
const VERT = /* glsl */`
precision highp float;
attribute vec3 aCenter;
attribute vec2 aWS;          // disturbed fraction, smoothing length (kpc)
attribute vec4 aStretch;     // world-space principal axis, axial ratio
attribute float aGal, aYoung;
uniform vec3 uCamKpc;
uniform mat3 uWorldToView;
uniform float uKpcScene, uPxScale, uGainExposure, uLum, uRed;
uniform float uBroad, uYoung, uCluster;
uniform vec2 uLp, uBV, uDepthRange, uViewport;
varying vec3 vCenter, vAxis, vColor, vRay;
varying float vAnisotropy, vSalt;
${RELATIVISTIC_VIEW_GLSL}

vec3 bvColor(float bv, float zfac) {
    float b = clamp(bv, -0.4, 2.0);
    float teff = 4600.0 * (1.0 / (0.92 * b + 1.7) + 1.0 / (0.92 * b + 0.62)) / zfac;
    vec3 c = relTeffToRGB(teff);
    c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
    return c / max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
}
void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    float w = mix(aWS.x, aYoung, uYoung);
    if (w < .001) return;
    vec3 rel = aCenter - uCamKpc;
    float d = length(rel);
    float px = uPxScale / max(d, 1e-7);
    // Resolve a small fraction of stripped starlight into compact tracers
    // on the same orbits. The complementary part remains in the envelope.
    float knots = .055 * smoothstep(3.0,9.0,aWS.y*px);
    if (uYoung < .5) w *= mix(1.0-knots,knots,uCluster);
    if (w <= 0.0) return;
    // Young associations form in compact patches of gas on the orbit.
    // Their extra light does not change the collisionless kernel or its mass.
    float sig = mix(mix(aWS.y, .032, uCluster), .42, uYoung);
    float axial = mix(max(1.0, aStretch.w), 1.0, uYoung+uCluster);
    float minor = sig * pow(axial, -1.0/3.0);
    float major = minor * axial;
    float start = max(9.0, max(uViewport.x,uViewport.y) / 72.0);
    float broad = max(smoothstep(start, 2.0*start, minor*px), 1.0-smoothstep(4.0,7.0,d/major));
    #ifdef LINEAR_TIDAL_LIGHT
        w *= mix(1.0-broad, broad, uBroad);
        if (w <= 0.0) return;
    #endif
    vec3 dir = d > 1e-7 ? uWorldToView * (rel / d) : vec3(0.,0.,-1.);
    float dopplerD;
    dir = normalize(relApplyView(dir, 5500., dopplerD));
    vec3 c = dir * d;
    float depth = -c.z;
    if (depth*uKpcScene >= uDepthRange.y || (depth+3.5*major)*uKpcScene < uDepthRange.x) return;
    float lum = mix(uLp.x, uLp.y, aGal) * w * uLum;
    float dop2 = dopplerD * dopplerD;
    float power = lum * uGainExposure * dop2 * dop2 / (12.566370614 * 6.283185307 * 1e6);
    // Widen both axes in quadrature by the same angular PSF.
    float psf0 = .75 / px;
    float pk0 = power / max(minor*major, psf0*psf0);
    float psf = psf0 * clamp(pow(max(pk0/1.5,1.0),.2),1.0,3.5);
    minor = sqrt(minor*minor + psf*psf);
    major = sqrt(major*major + psf*psf);
    float peak = power / (minor*major);
    if (peak * major/minor < 1e-7) return;
    float radius = 3.5*major;
    if (depth + radius <= 0.0) return;
    vec2 scale = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    vec2 offset = vec2(projectionMatrix[2][0], projectionMatrix[2][1]);
    vec2 lo = vec2(-1.), hi = vec2(1.);
    if (depth > radius) {
        // Slopes of the two tangents to the bounding sphere in each plane.
        float z2 = depth*depth-radius*radius;
        vec2 span = radius * sqrt(c.xy*c.xy + z2);
        lo = max(lo, scale * (c.xy*depth-span) / z2 - offset);
        hi = min(hi, scale * (c.xy*depth+span) / z2 - offset);
        if (any(greaterThanEqual(lo,hi))) return;
    } else {
        vec2 side = sign(c.xy);
        vec2 slope = (1.0 + side*offset) / scale;
        if (any(greaterThan(abs(c.xy)-depth*slope, radius*sqrt(1.0+slope*slope)))) return;
    }
    vec2 ndc = mix(lo,hi,position.xy*.5+.5);
    gl_Position = vec4(ndc,.9999,1.);
    vRay = vec3((ndc+offset)/scale,-1.);
    vCenter = c/minor;
    vAxis = normalize(uWorldToView * aStretch.xyz);
    vAnisotropy = 1.0 - minor*minor/(major*major);
    float bv = mix(mix(uBV.x, uBV.y, aGal), .95, uRed);
    vec3 color = bvColor(mix(bv, -.2, uYoung), 1.0 / max(dopplerD, 1e-3));
    vColor = peak * color;
    vSalt = fract(float(gl_InstanceID) * .61803399);
}`;

const FRAG = /* glsl */`
precision highp float;
uniform float uStretch, uPack;
${EXT_STRETCH_GLSL}
varying vec3 vCenter, vAxis, vColor, vRay;
varying float vAnisotropy, vSalt;
void main() {
    vec3 d = normalize(vRay);
    float da = dot(d,vAxis);
    float A = 1.0-vAnisotropy*da*da;
    float B = dot(d,vCenter)-vAnisotropy*da*dot(vCenter,vAxis);
    vec3 normal = vCenter - d*(B/A);
    float z = dot(normal,vAxis);
    float r2 = max(0.0,dot(normal,normal)-vAnisotropy*z*z);
    if (r2 > 12.25) discard;
    // The forward half of the line integral is the normal CDF(B/sqrt(A)).
    float x = B*inversesqrt(A);
    float forward = 1.0;
    if (x < 4.0) {
        if (x < -4.0) discard;
        forward = .5 + .5*tanh(.79788456 * x * (1.0+.044715*x*x));
    }
    vec3 c = vColor * (forward * inversesqrt(A) * exp(-.5*r2) * (1.0-smoothstep(9.0,12.25,r2)));
    #ifdef LINEAR_TIDAL_LIGHT
        // With no float target, rounding every faint kernel to zero
        // erases the envelope. Unbiased quantisation with a stable,
        // per-particle dither preserves small contributions on average.
        if (uPack > 1.0) {
            float noise = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))+vSalt));
            c = floor(c*(255.0*uPack)+noise)/255.0;
        }
        gl_FragColor = vec4(c,1.0);
    #else
        float v = max(1e-10, dot(c,vec3(.2126,.7152,.0722)));
        gl_FragColor = vec4(c * extStretch(min(v,64.0),uStretch)/v,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    #endif
}`;

export function encounterGeometry(nMW, positions, ws, stretch, young) {
    const g = new THREE.InstancedBufferGeometry();
    g.instanceCount = young.length;
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
    g.setIndex([0,1,2, 0,2,3]);
    const dynamic = (a, n) => new THREE.InstancedBufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aCenter", dynamic(positions, 3));
    g.setAttribute("aWS", dynamic(ws, 2));
    g.setAttribute("aStretch", dynamic(stretch, 4));
    g.setAttribute("aYoung", dynamic(young, 1));
    g.setAttribute("aGal", new THREE.InstancedBufferAttribute(new Float32Array(young.length).fill(1, nMW), 1));
    return g;
}

// Shared geometry and photometry, separate draws for the old and young
// components. No second set of orbits or per-frame GPU buffers.
export function encounterLayer(group, geometry, uniforms, linear, broad = false) {
    function mesh(young, cluster = false) {
        const material = new THREE.ShaderMaterial({
            uniforms: { ...uniforms, uYoung: { value: Number(young) }, uCluster: { value: Number(cluster) }, uBroad: { value: Number(broad) } },
            vertexShader: VERT, fragmentShader: FRAG,
            defines: linear ? { LINEAR_TIDAL_LIGHT: 1 } : {},
            transparent: true, depthTest: !linear, depthWrite: false, toneMapped: !linear,
            blending: THREE.AdditiveBlending,
        });
        const m = new THREE.Mesh(geometry, material);
        m.name = young ? "mergerTides.young" : cluster ? "mergerTides.tracers" : "mergerTides.debris";
        m.frustumCulled = false;
        m.visible = false;
        group.add(m);
        return m;
    }
    return { debris: mesh(false), young: mesh(true), tracers: mesh(false,true) };
}
