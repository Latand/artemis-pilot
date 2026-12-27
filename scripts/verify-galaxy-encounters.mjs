// Isolated production layers. Only the selected catalog rows, MW volume
// and tidal worker are drawn. ReadPixels drains the GPU before timing ends.
// Run both revisions with this harness. No app source transforms.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(process.argv[2] || '.');
const mobile = process.env.DEVICE === 'mobile', baseline = process.env.BASELINE === '1';
const out = resolve(process.argv[3] || 'evidence/encounters/' + (mobile ? 'mobile' : 'desktop'));
const width = mobile ? 360 : 768, height = mobile ? 576 : 512;
const report = { revision: execFileSync('git', ['-C',root,'rev-parse','HEAD'], {encoding:'utf8'}).trim(),
    mobile, baseline, width, height, errors:[], frames:[] };
await mkdir(out, { recursive:true });
const server = await createServer({ root, logLevel:'error', server:{ host:'127.0.0.1',port:0,hmr:false }, plugins:[{
    name:'isolated-encounters', configureServer(s) {
        s.middlewares.use((req,res,next) => {
            if (!req.url.startsWith('/__encounters')) return next();
            res.setHeader('Content-Type','text/html');
            res.end('<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0;background:black}</style><div id="gl"></div>');
        });
    },
}] });
await server.listen();
let browser;
try {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
        args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const page = await browser.newPage({ viewport:{ width,height }, deviceScaleFactor:1, isMobile:mobile, hasTouch:mobile });
    page.setDefaultTimeout(180000);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => { if (m.type()==='error') { report.errors.push(m.text()); console.error(m.text()); } });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__encounters?quality=balanced&dpr=1&galadapt=0&galres=1&galexposure=.15`);
    report.renderer = await page.evaluate(async ([w,h]) => {
        const s = await import('/src/scene.js'), pop = await import('/src/render/galaxyPopulationRender.js');
        const tides = await import('/src/render/mergerTidesRender.js'), vol = await import('/src/render/galaxyVolume.js');
        const {K,PC_KM,C_LIGHT} = await import('/src/constants.js');
        const {syncGalacticFrame} = await import('/src/universe/galacticClock.js');
        const {galacticCenterScene} = await import('/src/universe/starfield.js');
        const orbit = await import('/src/universe/localGroupOrbit.js');
        const {MW_LIGHT,MW_DISK_OF_TOTAL} = await import('/src/universe/mergerTides.js');
        const era = await import('/src/universe/cosmicEra.js'), evolution = await import('/src/universe/galaxyEvolution.js');
        const {cosmicTimeGyr} = await import('/src/universe/cosmicExpansion.js');
        const appearance = await import('/src/render/stellarAppearance.js');
        const {camera,renderer} = s;
        const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
        camera.aspect=w/h; camera.fov=48; camera.updateProjectionMatrix();
        renderer.setPixelRatio(1); renderer.setSize(w,h,false);
        const parent=s.farTierGroup.clone(false);
        pop.initGalaxyPopulation(parent);
        const shared=pop.galaxySharedUniforms();
        vol.updateGalaxyVolume(camera,0);
        s.addBackgroundHook(vol.renderGalaxyVolume);
        tides.initMergerTides(s.farTierGroup,shared);
        era.setMergerEpochGyr(orbit.mergerEpochGyr());
        const kpc=PC_KM*1000*K,gyr=31557600e9,px=h/(2*Math.tan(camera.fov*Math.PI/360));
        const vec=a=>camera.position.clone().fromArray(a);
        const toScene=([x,y,z])=>vec([x,z,-y]);
        let phot;
        window.ready = () => {
            const p=pop.galaxyPopulationStatus(),t=tides.mergerTidesStatus(),v=vol.galaxyVolumeStats();
            if (p.error || t.error || v.mapError) throw Error(p.error || t.error || v.mapError);
            if (!p.ready) return false;
            const {mw,m31}=pop.mergerParticipants();
            phot={mwDiskShare:MW_DISK_OF_TOTAL/(1-mw.bulge),mwL:10**(-.4*(mw.MV-4.83))*MW_DISK_OF_TOTAL,m31L:10**(-.4*(m31.MV-4.83))*(1-m31.bulge),mwBV:mw.bv,m31BV:m31.bv};
            tides.startMergerTides({m31HKpc:m31.hKpc});
            return v.mapsReady && t.ready;
        };
        // Draw selected source rows with the production shader and shared
        // uniforms. All positions, axes, seeds and photometry are live data.
        const rows=new Map();
        function target(name,points=false) {
            const key=name+(points?':point':':quad');
            if (rows.has(key)) return rows.get(key);
            const cat=pop.galaxyCatalog(), gid=cat.name.indexOf(cat.names.indexOf(name));
            if (gid<0) throw Error('Missing '+name);
            const source=parent.children[0].children.find(m=>m.userData.source.gid.includes(gid)).userData.source;
            const i=source.gid.indexOf(gid), c={...source,count:1,lg:!points};
            for(const [key,size] of Object.entries({unit:3,delta:3,shape:4,phot:4,t:1,gid:1,seed:1})) c[key]=source[key].subarray(i*size,(i+1)*size);
            const {mesh}=pop.makeGalaxyChunkForTest(c);
            mesh.visible=false; s.farTierGroup.add(mesh);
            const row={mesh,c,gid,name,normal:toScene(c.shape).normalize(),scale:c.phot[2]};
            rows.set(key,row); return row;
        }
        const eyeAxis=toScene([.60,.14,-.79]).normalize();
        const cameraUp=toScene([0,1,0]);
        const data=new Uint8Array(4*w*h);
        window.draw = ({name,time=0,distance=159,onlyTides=false,galaxy,offset=0,edge=false,noFloat=false,directOnly=false,exposure=.15,points=false,register=false}) => {
            const start=performance.now(), t=time*gyr;
            syncGalacticFrame(t);
            const gcScene=galacticCenterScene(), gc=vec(gcScene);
            const now=orbit.andromedaOffsetMpc(t);
            const aim=gc.clone().addScaledVector(toScene(now),500*kpc);
            let axis=eyeAxis,up=cameraUp;
            if (galaxy) {
                const {c,normal,scale}=target(galaxy);
                const centre=galaxy==='Andromeda' ? toScene(now) : toScene(c.center).add(toScene(c.unit)).add(toScene(c.delta));
                const side=cameraUp.clone().cross(normal).normalize();
                aim.copy(gc).addScaledVector(centre,1000*kpc).addScaledVector(side,offset*scale*kpc);
                axis=edge ? side : normal;
                up=edge ? normal : normal.clone().cross(side).normalize();
                distance*=scale;
            }
            camera.position.copy(aim).addScaledVector(axis,distance*kpc);
            camera.up.copy(up); camera.lookAt(aim); camera.updateMatrixWorld();
            const distMW=camera.position.distanceTo(gc), distM31=camera.position.distanceTo(gc.clone().addScaledVector(toScene(now),1000*kpc));
            const tm=(t-distMW/K/C_LIGHT)/gyr, ta=(t-distM31/K/C_LIGHT)/gyr;
            const keep=tides.mergerKeepAt(tm,ta);
            const f=orbit.mergerDisruptFractionAt(t), m31Mpc=orbit.andromedaOffsetMpc(ta*gyr);
            const mod=era.eraModulation(t),old=evolution.evolutionAt(4,cosmicTimeGyr(t)).passive;
            const mwLum=.04*mod.blueFrac+.96*old;
            const x=Math.min(1,Math.max(0,(30*kpc*px/distMW-16)/24)),mwSprite=1-x*x*(3-2*x);
            vol.updateGalaxyVolume(camera,t,mod,keep.mwBins,galaxy||onlyTides?0:1-mwSprite,old);
            pop.updateGalaxyPopulation(camera,{ tSim:t,overview:true,gcScene,exposure:1,pxScale:px,viewport:[w,h],dpr:1,maxPointPx:256,
                mwKeep:mwSprite,mergeMorph:f,m31Mpc,mwLum,
                mwDiskKeep:shared.uPairGas ? 1-(1-keep.mwTotal)*phot.mwDiskShare : (MW_LIGHT.halo+MW_DISK_OF_TOTAL*keep.mwTotal)/(MW_LIGHT.halo+MW_DISK_OF_TOTAL),m31DiskKeep:keep.m31 });
            // Fixed diagnostic exposure and stretch make epochs comparable.
            shared.uGainExposure.value=vol.galaxyDisplayGain(px)*exposure;
            shared.uStretch.value=.7; appearance.extragalacticExposure.stretch=.7;
            const ta0=performance.now();
            tides.updateMergerTides(camera,{ tMwGyr:tm,tM31Gyr:ta,gcScene,lum:mwLum,red:f,phot });
            const tideUpdateMs=performance.now()-ta0;
            for (const {mesh} of rows.values()) mesh.visible=false;
            const selection=onlyTides?[]:galaxy?[galaxy]:['MILKY WAY','Andromeda'];
            const identities=[];
            for(const id of selection){
                const {mesh,c,gid}=target(id,points);
                const live=parent.children[0].children.find(m=>m.userData.source.gid.includes(gid));
                mesh.material.uniforms.uCamRel.value.copy(live.material.uniforms.uCamRel.value);
                mesh.geometry.attributes.aDelta.needsUpdate=true; mesh.visible=true;
                identities.push({gid,seed:c.seed[0],type:c.t[0],axis:[...c.shape],scale:c.phot[2]});
            }
            renderer.autoClear=true;
            const direct=[];
            s.farTierGroup.getObjectByName('mergerTides').traverse(m=>{
                if (m.material) m.onBeforeRender=()=>direct.push(m.name);
            });
            const before=tides.mergerTidesStatus().linearPass?.renders || 0;
            const has=renderer.extensions.has;
            if(noFloat) renderer.extensions.has=key=>key.startsWith('EXT_color_buffer_') ? false : has.call(renderer.extensions,key);
            try {
                if (directOnly) renderer.render(s.scene,camera); // no background hook, as in direct XR dispatch
                else s.renderSceneTiered(renderer,s.scene,camera);
            }
            finally {renderer.extensions.has=has;}
            const composites=(tides.mergerTidesStatus().linearPass?.renders || 0)-before;
            const submitted=performance.now();
            gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
            const completed=performance.now();
            let sum=0,peak=0,bright=0,nonblack=0,grad=0,blue=0;
            for(let i=0;i<data.length;i+=4) {
                const y=data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722;
                sum+=y; peak=Math.max(peak,y); bright+=y>245; nonblack+=y>3;
                if(i%(w*4)) grad+=Math.abs(data[i+1]-data[i-3]);
                if(data[i+2]>data[i]+12 && y>20) blue++;
            }
            const profile=[];
            if(register) {
                // Register a face-on annulus in units of the original h.
                // Sample the same places across the point / quad / ray handoff.
                const scale=px*target(galaxy).scale/distance;
                for(let r=.8;r<3;r+=.2) for(let i=0;i<64;i++){
                    const a=i*Math.PI/32;
                    const x=Math.floor(w*.5+r*Math.cos(a)*scale), y=Math.floor(h*.5+r*Math.sin(a)*scale);
                    profile.push(data[(x+w*y)*4+1]);
                }
            }
            return {name,time,exposure,direct,composites,profile,distanceKpc:distance,identities,cameraAxis:axis.toArray(),targetKpc:aim.sub(gc).divideScalar(kpc).toArray(),
                tideUpdateMs,submitMs:submitted-start,completionMs:completed-start,
                mean:sum/(w*h),gradient:grad/(w*h),peak,bright,nonblack,blue,
                keep:[keep.mwTotal,keep.m31],gas:shared.uPairGas?.value.toArray(),mix:shared.uDebrisMix?.value,
                tides:tides.mergerTidesStatus(),glError:gl.getError(),png:renderer.domElement.toDataURL()};
        };
        return {mobile:s.renderQuality.mobile,device:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
    },[width,height]);
    assert.equal(report.renderer.mobile,mobile);
    console.log(report.renderer);
    await page.waitForFunction(()=>window.ready());
    console.log("Catalog, tides and volume ready");
    const cases=[
        {name:'point',galaxy:'NGC 253',distance:72,register:true,points:true},
        {name:'quad',galaxy:'NGC 253',distance:72,register:true},
        ...[40,24,15].map(distance=>({name:'handoff-'+distance,galaxy:'Andromeda',distance,register:true})),
        {name:'andromeda',galaxy:'Andromeda',distance:10},
        {name:'spiral',galaxy:'NGC 253',distance:10},
        {name:'elliptical',galaxy:'NGC 5128',distance:10},
        {name:'irregular',galaxy:'NGC 6822',distance:10},
        {name:'m31-disk',galaxy:'Andromeda',distance:3.2},
        {name:'m31-patch',galaxy:'Andromeda',distance:.25,offset:1.8},
        {name:'m31-edge',galaxy:'Andromeda',distance:8,edge:true},
        {name:'before',time:3.9},{name:'passage',time:4.046},{name:'tails',time:4.2},
        {name:'capture',time:7.2},{name:'remnant',time:14},
        {name:'zoom-wide',time:7.2,distance:85},{name:'zoom-close',time:7.2,distance:35},
        {name:'debris-inside',time:14,distance:2,onlyTides:true},
        {name:'debris-outside',time:14,distance:159,onlyTides:true},
        {name:'direct-only',time:14,distance:159,onlyTides:true,directOnly:true},
        {name:'ldr-fallback',time:14,distance:159,onlyTides:true,noFloat:true},
        {name:'linear-return',time:14,distance:159,onlyTides:true},
        {name:'unresolved',time:14,distance:48000,exposure:8},
        {name:'replay',time:7.2},{name:'m31-return',galaxy:'Andromeda',distance:3.2},
    ];
    const pngs=new Map(), profiles=new Map();
    for (const test of cases) {
        const result=await page.evaluate(test=>window.draw(test),test);
        const bytes=Buffer.from(result.png.split(',')[1],'base64');
        profiles.set(test.name,result.profile);
        delete result.png; delete result.profile;
        pngs.set(test.name,bytes);
        report.frames.push(result);
        await writeFile(resolve(out,test.name+'.png'),bytes);
        console.log(test.name,'mean',result.mean.toFixed(2),'peak',result.peak.toFixed(1),'blue',result.blue,'completed',result.completionMs.toFixed(1),'ms');
        assert.equal(result.glError,0);
        assert.deepEqual(report.errors,[]);
        if(!baseline){
            assert(result.peak>3, test.name+' should contain light');
            if(test.noFloat) assert.equal(result.tides.linearPass.bytesPerPixel,4);
            if(test.directOnly) {
                assert.equal(result.composites,0);
                assert.deepEqual(result.direct.sort(),['mergerTides.debris','mergerTides.tracers']);
            } else {
                assert.deepEqual(result.direct,[]);
                assert.equal(result.composites,Number(result.tides.visible>0 || result.tides.young>0));
            }
            if(result.tides.linearPass) assert(result.tides.linearPass.bytes <= (1048576+4096)*8);
        }
    }
    function correlation(a,b){
        const x=profiles.get(a),y=profiles.get(b), n=x.length;
        const mean=z=>z.reduce((a,b)=>a+b,0)/n, mx=mean(x),my=mean(y);
        let aa=0,bb=0,ab=0;
        for(let i=0;i<n;i++){aa+=(x[i]-mx)**2;bb+=(y[i]-my)**2;ab+=(x[i]-mx)*(y[i]-my);}
        return ab/Math.sqrt(aa*bb);
    }
    report.registration={pointQuad:correlation('point','quad'),outer:correlation('handoff-40','handoff-24'),inner:correlation('handoff-24','handoff-15')};
    console.log('Annulus correlation',report.registration);
    if(!baseline) {
        const find=name=>report.frames.find(f=>f.name===name);
        assert(report.registration.pointQuad>.95 && report.registration.outer>.7 && report.registration.inner>.7);
        assert.deepEqual(find('m31-disk').identities,find('m31-patch').identities);
        assert.deepEqual(find('m31-disk').identities,find('m31-edge').identities);
        assert(pngs.get('m31-disk').equals(pngs.get('m31-return')),'same stars after zoom and rewind');
        assert(pngs.get('debris-outside').equals(pngs.get('linear-return')),'restoring the linear path draws exactly one copy');
        assert(pngs.get('capture').equals(pngs.get('replay')),'same epoch after replay');
        assert(find('passage').gas.every(v=>v>0) && find('remnant').gas.every(v=>v===0));
        assert(find('remnant').keep.every(v=>v<.01));
        const ldrRatio=find('ldr-fallback').mean/find('debris-outside').mean;
        assert(ldrRatio>.45 && ldrRatio<1.8, 'LDR fallback must preserve visible low surface brightness');
        assert.equal(find('linear-return').tides.linearPass.bytesPerPixel,8);
        assert.equal(find('unresolved').mix,0);
        assert.equal(find('unresolved').tides.visible,0);
        assert(find('debris-inside').nonblack > width*height*.15);
    }
    if(!baseline) {
        report.minimal=await page.evaluate(async()=>{
            const s=await import('/src/scene.js'), cosmic=await import('/src/cosmic.js');
            const {G}=await import('/src/state.js'), {LY_SCENE}=await import('/src/constants.js');
            s.setQualityMode('minimal');
            const holder=s.farTierGroup.clone(false);
            s.cam.dist=100000*LY_SCENE;
            cosmic.initCosmicLayer(holder); cosmic.scheduleCosmicLayerBuild();
            const end=performance.now()+30000;
            while(!cosmic.isCosmicLayerBuilt() && performance.now()<end) await new Promise(r=>setTimeout(r,50));
            if(!cosmic.isCosmicLayerBuilt()) throw Error('Minimal cloud missing');
            const sample=(sprite,keep)=>{
                G.t=14*31557600e9; cosmic.updateCosmicLayer(sprite,keep);
                const rings=[]; let cloud;
                holder.traverse(m=>{
                    if(m.isLineLoop) rings.push(m.material.opacity);
                    if(m.material?.uniforms?.uDisrupt) cloud=m.material.uniforms.uOpacity.value;
                });
                return {rings,cloud,visible:holder.children[0].visible};
            };
            return {initial:sample(0,1),disrupted:sample(0,0),handoff:sample(.5,0),distant:sample(1,0)};
        });
        const {initial,disrupted,handoff,distant}=report.minimal;
        assert(initial.rings.length===2&&initial.rings.every(r=>r>0));
        assert(disrupted.rings.every(r=>r===0)&&disrupted.cloud<initial.cloud*.3);
        assert.equal(handoff.cloud,.5*disrupted.cloud);
        assert.equal(distant.visible,false);
    }
    report.passed=true;
} finally {
    await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');
    await browser?.close(); await server.close();
}
