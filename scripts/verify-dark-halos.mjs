// Use the app's camera, shader, light cone, catalog, UI and frame function.
// Serialize draws in this server only, using the same seam as gravity QA.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const mobile = process.env.DEVICE === 'mobile';
const device = mobile ? 'mobile' : 'desktop';
const out = process.env.ARTEMIS_EVIDENCE || `evidence/dark-halos/${device}`;
await mkdir(out, { recursive: true });
const report = {
    revision: execFileSync('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim(),
    device, errors: [], checks: [], screenshots: [],
    omissions: ['tier-1 streaming', 'procedural resolved field', 'HYG background', 'river', 'bloom'],
};
const save = () => writeFile(`${out}/report.json`, JSON.stringify(report, null, 2));
const check = (pass, label) => {
    report.checks.push({ label, pass: !!pass });
    assert(pass, label);
};
const server = await createServer({
    logLevel: 'error', server: { host:'127.0.0.1', port:0, hmr:false },
    plugins: [{ name:'halo-qa', enforce:'pre', transform(source, id) {
        if (!id.split('?')[0].endsWith('/src/main.js')) return;
        const marker = 'const firstFrameT0 = perfStart();', loop = 'renderer.setAnimationLoop(frame);';
        for (const token of [marker, loop]) assert.equal(source.split(token).length, 2);
        return source.replace(marker, 'G.t=0;G.paused=true;G.gr=false;resetEphem();clock.getDelta=()=>1/60;' + marker)
            .replace(loop, 'window.haloThree=THREE; window.haloFrame=()=>{lastMobileFrame=-Infinity; hudReady=false; frame(); renderer.getContext().finish();};');
    }}],
});

let browser;
try {
    await server.listen();
    browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined,
        args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
    report.chromium = browser.version();
    const page = await browser.newPage({ viewport:mobile ? { width:430, height:932 } : { width:1200, height:820 },
        isMobile:mobile, hasTouch:mobile, deviceScaleFactor:1 });
    page.setDefaultTimeout(180000);
    page.on('pageerror', e => { report.errors.push(e.stack || e.message); console.error(e.message); });
    page.on('console', m => {
        if (m.type() === 'error' && /THREE|Shader|GL_INVALID/.test(m.text())) {
            report.errors.push(m.text()); console.error(m.text());
        }
    });
    await page.addInitScript(() => {
        localStorage.clear(); localStorage.setItem('ap_introSeen','1'); Date.now = () => Date.UTC(2026,9,1,12);
    });
    await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status:200, body:'' }));
    const url = `http://127.0.0.1:${server.httpServer.address().port}/?focus=earth&dist=25&hidehelp=1&tier1=0&field=0&realsky=0&river=0&bloom=0&compile=0`;
    await page.goto(url, { waitUntil:'domcontentloaded' });
    await page.waitForFunction(() => window.__AP_READY && window.haloFrame);
    const frame = async (n = 1) => {
        for (let i = 0; i < n; ++i) await page.evaluate(() => haloFrame());
    };
    const click = async selector => {
        if (mobile) await page.locator(selector).tap();
        else await page.locator(selector).click();
        await frame();
    };
    const capture = async label => {
        await page.evaluate(() => document.activeElement?.blur());
        await page.screenshot({ path:`${out}/${label}.png` });
        report.screenshots.push(label); await save(); console.log(device, label);
    };
    const flight = () => page.evaluate(() => [__G.focus, __G.t, __G.darkMatter, __G.x, __G.y, __G.z, __cam.dist]);
    report.quality = await page.evaluate(() => ({ mobile:__renderQuality.mobile, dpr:__renderQuality.dpr, renderer:__renderQuality.rendererName }));
    check(report.quality.mobile === mobile, 'Uses the intended device quality profile');
    await frame(2);
    await page.waitForFunction(() => __galaxyStatus().ready || __galaxyStatus().error);
    report.catalog = await page.evaluate(() => __galaxyStatus());
    await save();
    check(report.catalog.ready, 'Catalog ready');
    await frame(2);
    await click('#gravityInspector > summary');
    const before = await flight();
    check(await page.evaluate(() => !__gl.scene.getObjectByName('gravity.darkHaloMap')), 'Off by default and no draw allocated');
    await page.evaluate(() => {
        const el = document.querySelector('#haloToggle');
        let start;
        el.addEventListener('click', () => { start = performance.now(); }, { once:true, capture:true });
        el.addEventListener('click', () => { window.haloOpenMs = performance.now() - start; }, { once:true });
    });
    await click('#haloToggle');
    report.openMs = await page.evaluate(() => window.haloOpenMs);
    check(JSON.stringify(before) === JSON.stringify(await flight()), 'Opening map leaves camera, flight, epoch and gravity switch unchanged');
    check(await page.evaluate(() => !__gl.scene.getObjectByName('gravity.darkHaloMap')), 'Hidden at planetary scales');
    await page.evaluate(() => {
        __cam.preciseTarget = { origin:__cam.tgt.clone(), offset:__cam.tgt.clone().set(0,0,0) };
    });
    await click('#haloGroup');
    check(await page.evaluate(() => !__cam.preciseTarget), 'Explicit group view releases the previous system anchor');
    await frame(3);
    check(await page.locator('.haloLegend').isVisible(), 'Map legend remains visible after reframing');
    check(await page.evaluate(() => __gl.scene.getObjectByName('gravity.darkHaloMap')?.visible), 'Map visible on group view');
    report.initial = await page.evaluate(async () => ({
        status:__galaxyStatus(), map:(await import('/src/render/darkHaloMap.js')).haloMembers().map(p => [p.name, p.gid]),
        detail:document.querySelector('.gravityTarget').textContent,
        sampled:document.querySelector('.gravityModel').textContent,
        rows:document.querySelector('#haloMasses').textContent,
        offset:__cam.tgt.toArray(), camera:__gl.camera.position.toArray(),
    }));
    await capture('local-group');
    if (mobile) await click('#gravityInspector > summary');
    check(await page.locator('.haloPlot').count() === 2, 'Both comparison curves available');
    check(await page.locator('#haloMasses p').count() === 4, 'Four individual mass estimates');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && ['haloToggle','haloGroup'].every(id =>
        document.getElementById(id).getBoundingClientRect().height >= 44)), 'No page overflow and touch controls at least 44 px tall');
    const output = page.locator('.haloPlot output').first();
    const old = await output.textContent();
    await page.locator('.haloPlot input').first().press('ArrowRight');
    check(old !== await output.textContent() && (await flight())[1] === 0, 'Changing comparison radius preserves the epoch');
    await page.locator('#haloPlots').evaluate(el => el.scrollIntoView({ block:'center' }));
    await capture('comparisons');
    await click('#haloToggle');
    check(await page.evaluate(() => !__gl.scene.getObjectByName('gravity.darkHaloMap').visible), 'Map turns off');
    await click('#gravityInspector > summary');
    await capture('starlight');
    await click('#gravityInspector > summary');
    await click('#haloToggle');
    await click('#gravityInspector > summary');
    await frame(2);
    await capture('map');
    // Replay the actual Local Group vertex inputs independently of the map.
    // This catches using coordinate time, a stale catalog row, or an unscaled
    // offset from the camera in place of the apparent light-cone distance.
    const snapshot = () => page.evaluate(async () => {
        const { scene } = __gl;
        const { haloMembers } = await import('/src/render/darkHaloMap.js');
        const members = haloMembers(), sprite = scene.getObjectByName('galaxies.chunk.localGroup');
        const u = sprite.material.uniforms, g = sprite.geometry.attributes;
        const lc = u.uLightCone.value.image.data;
        const mesh = scene.getObjectByName('gravity.darkHaloMap');
        const a = mesh.geometry.attributes;
        const centers = [], residual = [];
        for (let i = 0; i < members.length; i++) {
            const member = members[i], j = sprite.userData.source.gid.indexOf(member.gid);
            const rel = u.uCamRel.value.clone().fromBufferAttribute(g.aUnit, j).sub(u.uCamRel.value);
            const index = Math.min(lc.length - 1, rel.length() / u.uChiMax.value * (lc.length - 1));
            const low = Math.floor(index), t = index - low;
            const ratio = Math.exp(lc[low] * (1 - t) + lc[Math.min(low + 1, lc.length - 1)] * t);
            const delta = rel.clone().fromBufferAttribute(g.aDelta, j);
            const expected = rel.multiplyScalar(u.uAObs.value * ratio).add(delta)
                .applyMatrix3(u.uWorldToView.value).multiplyScalar(1e6 / member.radiusPc);
            const actual = rel.clone().fromBufferAttribute(a.aCenter, i);
            centers.push(actual.toArray());
            residual.push(actual.distanceTo(expected) / Math.max(1, expected.length()));
        }
        return { centers, residual, instances:mesh.geometry.instanceCount, time:__G.t };
    });
    const present = await snapshot();
    const masses = await page.evaluate(async () => {
        const { galaxyFlowSources } = await import('/src/render/galaxyPopulationRender.js');
        const { haloMembers } = await import('/src/render/darkHaloMap.js');
        const sum = enabled => galaxyFlowSources(__gl.camera, __cam.dist, 1000, enabled, true, __cam.tgt)
            .reduce((total, well) => total + well.mass, 0);
        return { on:sum(true), off:sum(false), added:haloMembers().slice(1).reduce((s,p) => s + p.mass, 0) };
    });
    report.masses = masses;
    check(Math.abs(masses.on - masses.off - masses.added) < 1, 'Flow replaces stellar estimates once and leaves MW separate');

    report.perf = await page.evaluate(async () => {
        const { renderer, scene, camera } = __gl;
        const { farTierGroup, viewportSize } = await import('/src/scene.js');
        const { updateHaloMap } = await import('/src/render/darkHaloMap.js');
        const { updateHaloInspector } = await import('/src/darkHaloInspector.js');
        const { PC_KM, K } = await import('/src/constants.js');
        const mesh = scene.getObjectByName('gravity.darkHaloMap');
        const run = pc => updateHaloMap(true, farTierGroup, camera, pc * PC_KM * K, viewportSize.pxScale);
        const zoom = [100, 1500, 2500, 4750, 6800, 8000, 13000].map(pc =>
            run(pc) ? mesh.geometry.attributes.aDepth.getZ(0) : 0);
        const samples = [];
        for (let r = 0; r < 20; r++) {
            const start = performance.now();
            for (let i = 0; i < 100; i++) updateHaloInspector();
            samples.push((performance.now() - start) / 100);
        }
        // Isolate the existing geometry + shader at the app's actual drawing
        // buffer size. A 1-pixel readback serializes GPU work in both arms.
        const { Scene, WebGLRenderTarget } = window.haloThree;
        const isolated = new Scene(), copy = mesh.clone();
        isolated.add(copy);
        const { width, height } = renderer.domElement;
        const target = new WebGLRenderTarget(width, height);
        const prior = renderer.getRenderTarget();
        const pixels = new Uint8Array(width * height * 4), probe = new Uint8Array(4);
        const on = [], off = [];
        let lit = 0, draws = 0;
        try {
            renderer.setRenderTarget(target);
            for (let i = 0; i < 14; i++) {
                copy.visible = i % 2 === 1;
                const start = performance.now();
                renderer.render(isolated, camera);
                renderer.readRenderTargetPixels(target, 0, 0, 1, 1, probe);
                if (i >= 2) (copy.visible ? on : off).push(performance.now() - start);
            }
            draws = renderer.info.render.calls;
            renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
            for (let i = 1; i < pixels.length; i += 4) if (pixels[i] > 8) ++lit;
        } finally { renderer.setRenderTarget(prior); target.dispose(); }
        const median = a => a.sort((x,y) => x-y)[Math.floor(a.length/2)];
        return { zoom, updateMedianMs:median(samples), updateMaxBatchMeanMs:Math.max(...samples),
            width, height, draws, lit, gpuOnMedianMs:median(on), gpuOffMedianMs:median(off), on, off };
    });
    const { zoom, draws, lit } = report.perf;
    check(zoom[0] === 0 && zoom[1] === 0 && zoom[5] === 1 && zoom[6] === 1 &&
        zoom.slice(1, 5).every((v, i) => v < zoom[i + 2]), 'Continuous zoom handover from hidden to full strength');
    check(draws === 1 && lit > 200, 'Potential shader covers real pixels in a single draw');
    await save();
    const move = async ({ gyr, distance }) => {
        await page.evaluate(async ({ gyr, distance }) => {
            const { SEC_YEAR, K, PC_KM } = await import('/src/constants.js');
            __G.t = gyr * 1e9 * SEC_YEAR;
            if (distance) __cam.dist = distance * PC_KM * K;
            haloFrame();
        }, { gyr, distance });
        return snapshot();
    };
    const shifted = await move({ gyr:3.25 });
    await capture('approach');
    const rewound = await move({ gyr:0 });
    const distant = await move({ gyr:1, distance:12e6 });
    report.epochs = { present, shifted, rewound, distant };
    check([present, shifted, rewound, distant].every(s => s.instances === 4 && Math.max(...s.residual) < 1e-6),
        'Four positions match sprite gid, emitter-time motion and the light cone at group and distant scales');
    check(JSON.stringify(present.centers) === JSON.stringify(rewound.centers) &&
        JSON.stringify(present.centers[1]) !== JSON.stringify(shifted.centers[1]), 'Rewinding restores identical GPU positions');
    await page.evaluate(async () => {
        const { K, PC_KM } = await import('/src/constants.js');
        const { galaxyCenterKm } = await import('/src/universe/galaxyRegistry.js');
        const [x, y, z] = galaxyCenterKm('mw', 0);
        __G.t = 0; __cam.dist = 55000 * PC_KM * K; __cam.tgt.set(x * K, z * K, -y * K);
        __cam.pitch = 0.85; __cam.yaw = -0.4;
        haloFrame();
    });
    await frame(3);
    await capture('milky-way');
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('Shift+o');
    await frame();
    check(await page.evaluate(() => !__G.darkMatter && __gl.scene.getObjectByName('gravity.darkHaloMap').visible),
        'Flight/flow switch remains independent from the map');
    await page.keyboard.press('Shift+o');
    await frame();
    check(await page.evaluate(() => __G.darkMatter), 'Flight/flow switch restores');
    await click('[data-ui-mode="pilot"]');
    check(await page.evaluate(() => !__gl.scene.getObjectByName('gravity.darkHaloMap').visible), 'Hidden in pilot mode');
    console.log(device, JSON.stringify(report.perf));
    check(report.errors.length === 0, 'No runtime or shader errors');
} finally {
    await save(); await browser?.close(); await server.close();
}
