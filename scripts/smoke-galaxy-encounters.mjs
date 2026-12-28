// CPU physics and light accounting. Optional BASE_ROOT compares every byte
// of the stellar integration against an independent checkout of the base.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { GAS, createEncounterGas, debrisDetail } from '../src/universe/galaxyEncounter.js';
import { simulateMergerTides, sampleParticles, keepAt, encounterLightAt, TIDES } from '../src/universe/mergerTides.js';
import { andromedaOffsetMpc, mergerDebugState } from '../src/universe/localGroupOrbit.js';

const times = [4,4.025,4.05,4.075,4.5];
const gas = createEncounterGas(1,1,times), two = Float64Array.of(0,0,0,0,0,30);
const rich = [1,1];
gas.record(0,two,rich);
assert.deepEqual([...gas.young.slice(0,2)], [0,0], 'projected intersection alone has no gas overlap');
two[5]=0;
gas.record(1,two,[1,0]);
assert.deepEqual([...gas.young.slice(2,4)], [0,0], 'a gas-free companion cannot trigger a burst');
gas.record(2,two,rich);
assert(gas.young[4]>0 && gas.young[4]===gas.young[5], 'symmetric gas overlap');
two[5]=30;
gas.record(3,two,rich); gas.record(4,two,rich);
assert(gas.young[4]>gas.young[6] && gas.young[6]>0 && gas.young[8]===0, 'finite young lifetime after separation');
assert.equal(debrisDetail(50000,450),0);
assert.equal(debrisDetail(50000,4000),1,'angular resolution controls distant debris');
let last=1;
for(let d=1;d<60000;d+=10) {
    const fraction=debrisDetail(d,450);
    assert(fraction>=0 && fraction<=last && last-fraction<.004);
    last=fraction;
}
console.log('PASS 3-D overlap, gas exhaustion, ageing and continuous distance/zoom budget');

const opts={ nPerGalaxy:process.env.FULL ? TIDES.nPerGalaxy : 700, m31HKpc:6.11805534362793 };
const start=performance.now(), model=simulateMergerTides(opts), simulationMs=performance.now()-start;
const {n,nMW,frames}=model;
const pos=new Float32Array(n*3), ws=new Float32Array(n*2), young=new Float32Array(n);
function sample(t) {
    sampleParticles(model,t,0,n,pos,ws,young);
    const m31=andromedaOffsetMpc(t*31557600e9).map(v=>v*1000);
    const k=keepAt(model,t,t);
    const stats=[];
    for(const g of [0,1]) {
        const center=g?m31:[0,0,0], normal=frames[g].n;
        let displaced=0,y=0,tail=0,thick=0;
        for(let j=g*nMW;j<(g+1)*nMW;j++){
            const x=pos[j*3]-center[0], yy=pos[j*3+1]-center[1], z=pos[j*3+2]-center[2];
            if(Math.hypot(x,yy,z)>6*(g?opts.m31HKpc:4.2)) tail++;
            if(Math.abs(x*normal[0]+yy*normal[1]+z*normal[2])>3) thick++;
            displaced+=ws[2*j]; y+=young[j];
        }
        const retained=g?k.m31:k.mwTotal;
        displaced/=nMW; y/=nMW;
        assert(Math.abs(displaced+retained-1)<.002,'debris and retained disk light are complementary');
        assert(Math.abs(y-encounterLightAt(model,t,g))<1e-6,'unresolved young light matches its particles');
        for(const detail of [0,.1,.5,.9,1]) {
            const smooth=1-(1-retained)*detail+y*(1-detail);
            assert(Math.abs(smooth+detail*(displaced+y)-(1+y))<.002,'one light budget across LOD');
        }
        stats.push({retained,displaced,y,tail:tail/nMW,thick:thick/nMW});
    }
    return stats;
}
const before=sample(3.75), passage=sample(mergerDebugState().firstPassageGyr);
const after=sample(4.5), capture=sample(7.2), remnant=sample(14);
for(const g of [0,1]){
    assert(before[g].retained>.97 && before[g].y===0);
    assert(passage[g].y>0 && capture[g].y>0);
    assert(after[g].tail>before[g].tail && after[g].thick>before[g].thick+.02);
    assert(remnant[g].retained<.01 && remnant[g].thick>.5 && remnant[g].y===0);
}
const replay=sample(7.2);
assert.deepEqual(capture,replay);
const snapshot=[pos.slice(),ws.slice(),young.slice()];
sample(1); assert(young.every(v=>v===0));
sample(7.2);
assert.deepEqual([pos,ws,young],snapshot);
assert(model.young.length===n*model.times.length);
assert(model.young.byteLength<=TIDES.nPerGalaxy*2*341);
assert(2*GAS.gridSide**3*4<=2*1024*1024);
const sim2=simulateMergerTides(opts);
for (const key of ['pos','w','sigma','young','extraLight']) assert.deepEqual(sim2[key],model[key]);
if (process.env.BASE_ROOT) {
    const base=await import(resolve(process.env.BASE_ROOT,'src/universe/mergerTides.js'));
    const t=performance.now(), reference=base.simulateMergerTides(opts);
    console.log('baseSimulationMs',performance.now()-t);
    for(const key of ['times','pos','scale','w','sigma','keepMW','keepMWTotal','keepM31'])
        assert.deepEqual(reference[key],model[key],key+' unchanged');
    console.log('PASS byte-identical restricted orbits, smoothing and keep arrays vs base');
}
console.log(JSON.stringify({particles:n,simulationMs,keys:model.times.length,youngBytes:model.young.byteLength,
    before,passage,after,capture,remnant},null,2));
console.log('PASS tails, heating, redistribution, young light, phase mixing, rewind, repeat integration and memory bounds');
