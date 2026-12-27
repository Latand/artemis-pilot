// Bounded close-view model for every external catalog / statistical galaxy.
// Positive Gaussian mixture approximates the existing exponential profile,
// integrates the half-ray analytically and stays finite inside the source.
// This is modeled structure, not resolved observations or galaxy N-body.
export const GALAXY_GAUSSIANS = Object.freeze([
    [.075, .0676845], [.18, .11460846], [.4, .22299283],
    [.8, .29381531], [1.45, .22809303], [2.5, .0468238],
]);
export const GALAXY_SUPPORT = 8;
export function erfApprox(x) {
    const sign = Math.sign(x), a = Math.abs(x), t = 1 / (1 + .3275911 * a);
    return sign * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-a * a));
}
export function gaussianRayColumn(origin, direction, q, scale = 1) {
    const o = origin.map((v, i) => v / scale / (i === 2 ? q : 1));
    const d = direction.map((v, i) => v / scale / (i === 2 ? q : 1));
    const A = d.reduce((s, v) => s + v * v, 0), B = d.reduce((s, v, i) => s + v * o[i], 0);
    // Cross product is stable at a far observer, unlike C-B^2/A.
    const cross = [o[1]*d[2]-o[2]*d[1],o[2]*d[0]-o[0]*d[2],o[0]*d[1]-o[1]*d[0]];
    const c = cross.reduce((s, v) => s + v*v, 0) / A;
    let value = 0;
    for (const [sigma, weight] of GALAXY_GAUSSIANS) value += weight * Math.exp(-.5*c/(sigma*sigma)) * .5 * (1-erfApprox(B/Math.sqrt(2*A)/sigma));
    return value / (q * scale * Math.sqrt(A));
}
// Same conservative sphere projection as the vertex shader. A support sphere
// crossing the eye plane uses the viewport; the fragment's half-ray handles
// forward-only visibility. No center-only near-plane or angular-size cull.
export function galaxyScreenBounds(center, radius, projection = [1,1,0,0]) {
    const [x,y,z] = center, [sx,sy,ox,oy] = projection, depth = -z;
    if (depth + radius <= 0) return null;
    // A sphere crossing the eye plane can still be entirely outside a SIDE
    // plane. Reject it before a fullscreen fallback: far horizon galaxies
    // otherwise create thousands of invisible fullscreen layers.
    for(const [distance,norm] of [
        [sx*x+(ox-1)*z,Math.hypot(sx,ox-1)],[-sx*x-(ox+1)*z,Math.hypot(sx,ox+1)],
        [sy*y+(oy-1)*z,Math.hypot(sy,oy-1)],[-sy*y-(oy+1)*z,Math.hypot(sy,oy+1)],
    ]) if(distance < -radius*norm) return null;
    if (depth <= radius) return [-1,-1,1,1];
    const nx = sx*x/depth-ox, ny = sy*y/depth-oy;
    const rx = sx*radius/(depth-radius)*(1+Math.abs(x)/depth);
    const ry = sy*radius/(depth-radius)*(1+Math.abs(y)/depth);
    const result = [Math.max(-1,nx-rx),Math.max(-1,ny-ry),Math.min(1,nx+rx),Math.min(1,ny+ry)];
    return result[0] >= result[2] || result[1] >= result[3] ? null : result;
}
// Meter visibility is tighter than raster coverage: a sphere around a thin
// disk can cover the eye while all emitting material is behind it.
export function galaxyEllipsoidVisible(center, normal, radius, q, projection=[1,1,0,0]) {
    const [sx,sy,ox,oy]=projection, norm=Math.hypot(...normal);
    const n=normal.map(v=>v/Math.max(norm,1e-20));
    for(const p of [[sx,0,ox-1],[-sx,0,-ox-1],[0,sy,oy-1],[0,-sy,-oy-1],[0,0,-1]]){
        const np=n.reduce((sum,v,i)=>sum+v*p[i],0), pp=p.reduce((sum,v)=>sum+v*v,0);
        const extent=radius*Math.sqrt(Math.max(0,pp-(1-q*q)*np*np));
        if(center.reduce((sum,v,i)=>sum+v*p[i],0)<-extent) return false;
    }
    return true;
}
export function galaxyVisibleColumnWeight(center, normal, h, q0, bulge, projection=[1,1,0,0]) {
    const q=Math.max(.025,q0),spheroid=bulge>=.985,s1=spheroid?.7:1,s2=spheroid?.1:.12;
    if(!galaxyEllipsoidVisible(center,normal,8*h*s1,Math.max(q,.15),projection)) return 0;
    const [sx,sy,ox,oy]=projection,depth=-center[2];
    const px=sx*center[0]/Math.max(depth,1e-20)-ox,py=sy*center[1]/Math.max(depth,1e-20)-oy;
    if(depth>0 && Math.abs(px)<=1 && Math.abs(py)<=1) return 1;
    const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
    const unit=a=>{const l=Math.hypot(...a);return a.map(v=>v/Math.max(l,1e-20));};
    const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    const n=unit(normal),e1=unit(cross(Math.abs(n[2])<.9?[0,0,1]:[0,1,0],n)),e2=cross(n,e1);
    const local=a=>[dot(a,e1),dot(a,e2),dot(a,n)];
    const origin=local(center.map(v=>-v/Math.max(h,1e-20)));
    const w1=spheroid?.65:1-bulge,w2=spheroid?.35:bulge,q2=spheroid?q:Math.max(q,.65);
    const column=d=>w1/(s1*s1)*gaussianRayColumn(origin,d,q,s1)+w2/(s2*s2)*gaussianRayColumn(origin,d,q2,s2);
    const towards=local(unit(center)),reference=Math.hypot(...center)>1e-20?column(towards):w1/(s1*s1*q)+w2/(s2*s2*q2);
    let visible=0;
    for(const y of [-.95,0,.95]) for(const x of [-.95,0,.95]) visible=Math.max(visible,column(local(unit([(x+ox)/sx,(y+oy)/sy,-1]))));
    const x=Math.max(-.999,Math.min(.999,px)),y=Math.max(-.999,Math.min(.999,py));
    visible=Math.max(visible,column(local(unit([(x+ox)/sx,(y+oy)/sy,-1]))));
    // Fade a source's metering influence as its remaining visible column
    // becomes negligible, rather than exposing to an invisible central peak.
    const ratio=visible/Math.max(reference,1e-30);
    const t=Math.max(0,Math.min(1,(Math.log10(Math.max(ratio,1e-30))+4)/2));
    return t*t*(3-2*t);
}

// Conservative smooth-column exposure bound when the observer is inside
// the luminous core. The ordinary whole-galaxy meter cannot use its distant
// disk-average peak for a bulge covering the entire sky. Display only.
export function galaxyInteriorMeterBoost(distanceH, q0, bulge) {
    const q=Math.max(.025,q0),spheroid=bulge>=.985;
    const s1=spheroid?.7:1,s2=spheroid?.1:.12;
    const w1=spheroid?.65:1-bulge,w2=spheroid?.35:bulge,q2=spheroid?q:Math.max(q,.65);
    const fullColumnBound=.5*(w1/(s1*s1*q)+w2/(s2*s2*q2));
    const t=Math.max(0,Math.min(1,(distanceH-.2)/.8)),inside=1-t*t*(3-2*t);
    return 1+Math.max(0,fullColumnBound-1)*inside;
}

export const RESOLVED_VARYINGS = /* glsl */`
#ifndef GAL_POINTS
varying vec3 vCenterH, vAxisV, vBasisV;
varying vec4 vPhysical; // intrinsic flattening, bulge flattening, spheroid, near weight
varying vec2 vFacePeak;
varying vec2 vNdc;
varying vec4 vRayProjection;
#endif
`;
export const RESOLVED_GLSL = /* glsl */`
#ifndef GAL_POINTS
float galErf(float x) {
    float a = abs(x), t = 1.0 / (1.0 + .3275911*a);
    return sign(x) * (1.0 - (((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*exp(-a*a));
}
vec2 galGaussian(vec3 o, vec3 d, float q, float scale) {
    vec3 axis = vec3(scale,scale,scale*q);
    vec3 O = o / axis, D = d / axis;
    float A = dot(D,D), B = dot(O,D);
    vec3 cr = cross(O,D);
    float c = dot(cr,cr) / A;
    float root = sqrt(A), x = B / (1.41421356237*root);
    float light = 0.0, firstMoment=0.0;
    ${GALAXY_GAUSSIANS.map(([s,w]) => `{ float radial=${w.toFixed(8)}*exp(-0.5*c/${(s*s).toFixed(8)}); float column=radial*0.5*(1.0-galErf(x/${s.toFixed(8)})); light+=column; firstMoment+=(-B/A)*column+radial*${(s/Math.sqrt(2*Math.PI)).toFixed(10)}/root*exp(-x*x/${(s*s).toFixed(8)}); }`).join('\n    ')}
    return vec2(light/(q*scale*root),max(0.0,firstMoment/max(light,1e-30)));
}
// Sparse, stratified stellar tracers in the intrinsic 3-D frame. Each cell
// has a fixed offset in all three axes. Its contribution is its perpendicular
// distance to the current forward ray, broadened by a pixel PSF. Transfer
// light out of the local smooth column only when a cell is resolvable.
float galStarLayer(vec3 o,vec3 d,float plane,float frequency,float salt) {
    float cosine=abs(d.z);
    if(cosine<.35) return 1.0;
    float t=(plane-o.z)/d.z;
    if(t<=0.0) return 1.0;
    float pixel=t*frequency/uPxScale;
    float keep=smoothstep(.35,.68,cosine)*smoothstep(.001,.008,pixel)
        *(1.0-smoothstep(.065,.18,pixel/cosine));
    if(keep<=0.0) return 1.0;
    vec2 p=(o.xy+t*d.xy)*frequency+vec2(53.3,101.9)*vMorph.x+salt;
    vec2 cell=floor(p);
    vec2 jitter=vec2(galHash(cell+1.2),galHash(cell+9.3))-.5;
    float height=(galHash(cell+41.0)-.5)*.10;
    vec3 delta=vec3(.5+.84*jitter-fract(p),height);
    vec3 separation=delta-d*dot(d,delta);
    float sigma=pixel*.62;
    float peak=cosine/(6.283185307*sigma*sigma);
    // A few luminous associations amid many faint ones break up a uniform
    // picket of equally bright samples. This distribution has unit mean.
    float u=galHash(cell+31.4);
    float luminosity=.08+4.60*u*u*u*u;
    float star=peak*exp(-.5*dot(separation,separation)/(sigma*sigma));
    return mix(1.0,star*luminosity,keep*.085);
}
float galStellarField(vec3 o,vec3 d,float q) {
    float face=galStarLayer(o,d,0.0,13.0,1.7)
        +galStarLayer(o,d,.21*q,78.0,21.3)
        +galStarLayer(o,d,0.0,439.0,147.8)-2.0;
    // The side strata keep their own stars and parallax at low inclinations.
    float side=galStarLayer(o.yzx,d.yzx,0.0,23.0,62.1)
        +galStarLayer(o.zxy,d.zxy,0.0,29.0,113.4)-1.0;
    return face+side-1.0;
}
vec3 galResolvedLight(vec3 ray) {
    vec3 n = normalize(vAxisV), e1 = normalize(vBasisV), e2 = cross(n,e1);
    vec3 o = vec3(dot(-vCenterH,e1),dot(-vCenterH,e2),dot(-vCenterH,n));
    vec3 d = vec3(dot(ray,e1),dot(ray,e2),dot(ray,n));
    float q = max(vPhysical.x,.025), q2 = max(vPhysical.y,.1);
    float s1 = vProfile.x, s2 = mix(.12,.1,vPhysical.z);
    vec2 diskSample=galGaussian(o,d,q,s1);
    float disk=diskSample.x,bulge=galGaussian(o,d,q2,s2).x;
    if(vFacePeak.x*disk+vFacePeak.y*bulge<1e-7) return vec3(0.0);
    // Analytic first moment of the forward ray, not a plane intersection.
    // Inside the disk this still samples material AHEAD of the observer.
    vec3 p=o+diskSample.y*d;
    float footprint = max(length(dFdx(p.xy)),length(dFdy(p.xy)));
    float inclination=abs(d.z);
    // Long, almost in-plane sightlines average substructure over depth.
    // Broaden its footprint rather than cloning the expensive detail shader
    // for several LOS samples (which stalls some browser shader compilers).
    float materialFootprint=max(footprint,.12*(1.0-smoothstep(.15,.5,inclination)));
    vec3 structure=galDiskLight(p.xy,materialFootprint,vColor,inclination);
    // Tracers share the old light, dust and stripping of their parent.
    if (vFacePeak.x*disk > 1e-7) structure*=galStellarField(o,d,q);
    // Nearby rays keep a continuous finite-thickness dust band. As in the
    // old display model, this attenuates this galaxy's light only.
    float edge = 1.0-smoothstep(6.0,8.0,length(p/(s1*vec3(1.0,1.0,max(q,.15)))));
    float lane=galDustBand(p,max(footprint,.08*(1.0-inclination)),q);
    float dust=mix(1.0,lane,(1.0-vPhysical.z)*(1.0-smoothstep(.15,.55,inclination)));
    vec3 coreColor = galUnitLuma(vColor*vec3(1.08,1.0,.88));
    return edge * (vFacePeak.x*disk*structure*mix(1.0,dust,.75)
        + vFacePeak.y*bulge*coreColor*mix(1.0,dust,.55));
}
#endif
`;
