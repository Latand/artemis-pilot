// Production scene and frame path. Read pixels and capture the PNG in the
// submitting task, before Chromium can discard a non-preserved backbuffer.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = resolve(process.argv[2] || '.');
const out = resolve(process.argv[3] || 'evidence/stellar-gravity');
const baseline = process.argv.includes('--baseline');
await mkdir(out, { recursive: true });
const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [{ name: 'stellar-gravity-qa', enforce: 'pre', transform(code, id) {
        if (!id.endsWith('/src/main.js')) return;
        assert(code.includes('renderer.setAnimationLoop(frame);'));
        return code.replace('renderer.setAnimationLoop(frame);', `
            window.drawStellarFrame = () => {
                const start = renderSubmissionSerial;
                clock.getDelta = () => 1 / 60;
                lastMobileFrame = -Infinity;
                frame();
                if (renderSubmissionSerial === start) throw new Error('No submitted frame');
            };`);
    } }] });
const errors = [], frames = [];
let browser;
try {
    await server.listen();
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const [device, width, height] of [['desktop', 900, 640], ['mobile', 390, 780]]) {
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: device === 'mobile' });
        page.setDefaultTimeout(120000);
        page.on('pageerror', e => errors.push(e.message));
        page.on('console', m => { if (m.type() === 'error' && /Shader|THREE|GL_INVALID|WebGL/.test(m.text())) errors.push(m.text()); });
        await page.addInitScript(() => {
            localStorage.setItem('ap_introSeen', '1');
            localStorage.setItem('ap_uiMode', 'observe');
        });
        await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ status: 200, body: '' }));
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?dpr=1&tier1=0&field=0&galaxies=0&river=0&bloom=0&compile=0&hidehelp=1`,
            { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__AP_READY && window.drawStellarFrame);
        await page.evaluate(async () => {
            const [scene, constants, state, active, catalog, clock] = await Promise.all([
                import('/src/scene.js'), import('/src/constants.js'), import('/src/state.js'),
                import('/src/universe/activeStars.js'), import('/src/render/catalogStars.js'), import('/src/universe/galacticClock.js')]);
            window.qa = { scene, constants, state, active, catalog, clock };
            Object.assign(state.G, { paused: true, dead: true, observerMode: true, landed: null, focus: 'free' });
        });
        await page.waitForFunction(() => qa.catalog.catalogStarsStatus().loaded);
        let initialPng;
        for (const [label, years] of [['start', 0], ['forward', 12], ['reverse', -12], ['return', 0]]) {
            const { png, ...row } = await page.evaluate(({ years, device }) => {
                const { scene: { cam, camera, scene, renderer }, constants: c, state, active, clock } = qa;
                const t = years * c.SEC_YEAR;
                state.setSimTime(t);
                clock.syncGalacticFrame(t);
                const stars = ['ALPHA CEN A', 'ALPHA CEN B'].map(name => c.STARS.find(s => s.name === name));
                const [a, b] = stars;
                const center = ['x', 'y', 'z'].map(k => (a.mu * a[k] + b.mu * b[k]) / (a.mu + b.mu));
                active.refreshActiveStars(...center, 'free', t);
                cam.distTarget = null;
                cam.dist = (device === 'mobile' ? 130 : 75) * c.AU_KM * c.K;
                cam.yaw = -.95; cam.pitch = .46;
                qa.fixed ??= center;
                cam.tgt.set(qa.fixed[0] * c.K, qa.fixed[2] * c.K, -qa.fixed[1] * c.K);
                drawStellarFrame();
                const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
                const named = scene.getObjectByName('curated destinations');
                const hidden = scene.getObjectByName('HYG v4.1 catalog').geometry.attributes.hidden;
                const project = v => {
                    v.project(camera);
                    return [(v.x + 1) * w / 2, (v.y + 1) * h / 2];
                };
                const points = stars.map((star, i) => {
                    const slot = c.STARS.filter(s => !s.bh).indexOf(star);
                    const [x, y] = project(camera.position.clone().set(star.x * c.K, star.z * c.K, -star.y * c.K));
                    const point = camera.position.clone().fromBufferAttribute(named.geometry.attributes.position, slot);
                    const [px, py] = project(point.applyMatrix4(named.matrixWorld));
                    const pixels = new Uint8Array(9 * 9 * 4);
                    gl.readPixels(Math.floor(x) - 4, Math.floor(y) - 4, 9, 9, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                    let peak = 0;
                    for (let k = 0; k < pixels.length; k += 4) peak = Math.max(peak, pixels[k], pixels[k+1], pixels[k+2]);
                    return { name: star.name, x, y, peak, pxError: Math.hypot(x - px, y - py),
                        hiddenTwin: hidden.getX(i ? 71451 : 71454), selected: active.GRAVITY_STARS.includes(star) };
                });
                return { points, center, w, h, error: gl.getError(), png: renderer.domElement.toDataURL() };
            }, { years, device });
            await writeFile(resolve(out, device + '-' + label + '.png'), Buffer.from(png.split(',')[1], 'base64'));
            frames.push({ device, label, years, ...row });
            initialPng ??= png;
            assert.equal(png === initialPng, baseline || years === 0, 'Signed motion and exact framebuffer replay');
            console.log(device, label, row.points);
            assert.equal(row.error, 0);
            for (const p of row.points) {
                assert(p.selected && p.hiddenTwin === 1 && p.pxError < .01, 'Gravity, named point and HYG ownership agree');
                assert(p.x > 4 && p.x < row.w - 5 && p.y > 4 && p.y < row.h - 5 && p.peak > 100, 'A stellar peak is visible at the projected source');
            }
        }
        const [start, plus, minus, back] = frames.slice(-4);
        const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        assert.deepEqual(start.points, back.points, 'Exact reverse seek');
        for (let i = 0; i < 2; i++) {
            for (const frame of [plus, minus]) {
                const moved = distance(start.points[i], frame.points[i]);
                assert(baseline ? moved < .01 : moved > 5, 'Each component moves against the stationary observer');
            }
        }
        await page.close();
    }
    assert.deepEqual(errors, []);
} finally {
    await writeFile(resolve(out, 'report.json'), JSON.stringify({ baseline, frames, errors }, null, 2));
    await browser?.close();
    await server.close();
}
