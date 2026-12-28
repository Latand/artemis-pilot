import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
let browser;
try {
    browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    for (const mobile of [false, true]) {
        const page = await browser.newPage({
            isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1,
            viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 600 },
        });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '' }));
        await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/?compile=0&np=128', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__AP_READY);
        const result = await page.evaluate(async () => {
            const { renderer, cam, camera, viewportSize, renderQuality } = await import('/src/scene.js');
            const { G } = await import('/src/state.js');
            const b = await import('/src/bodies.js');
            const { AU_KM, K } = await import('/src/constants.js');
            const canvas = renderer.domElement;
            const touch = (type, id, x, y = 100) => canvas.dispatchEvent(new PointerEvent('pointer' + type, {
                pointerType: 'touch', pointerId: id, clientX: x, clientY: y, bubbles: true,
            }));
            const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
            G.uiMode = 'observe';
            G.focus = 'earth';
            cam.dist = 100;
            touch('down', 1, 100); touch('down', 2, 200);
            touch('move', 1, 90); touch('move', 2, 210);
            await frame();
            const pinch = { focus: G.focus, distance: cam.dist };
            touch('move', 1, 100); touch('move', 2, 220);
            touch('up', 2, 220); touch('up', 1, 100);
            const pan = G.focus;
            G.focus = 'sun';
            touch('down', 1, 100); touch('down', 2, 200);
            touch('move', 2, 240);
            window.dispatchEvent(new Event('ap:releaseflightinput'));
            await frame();
            const cancelled = { focus: G.focus, distance: cam.dist };
            touch('down', 1, 100); touch('down', 2, 200);
            touch('move', 1, 149); touch('move', 2, 151);
            touch('up', 2, 151); touch('up', 1, 149);
            const coincident = cam.dist;
            touch('down', 1, 100); touch('down', 2, 200);
            touch('move', 1, 55); touch('move', 2, 245);
            touch('up', 2, 245); touch('up', 1, 55);
            const quick = { focus: G.focus, distance: cam.dist };
            touch('down', 1, 100); touch('down', 2, 200);
            touch('move', 1, 50);
            touch('cancel', 1, 50); touch('cancel', 2, 200);
            await frame();
            const aborted = { focus: G.focus, distance: cam.dist };
            // Put Earth under the second finger and release it first. A small
            // pinch ends inside the tap radius but must not select the disk.
            camera.position.set(0, 0, 100);
            camera.lookAt(0, 0, 0);
            camera.updateMatrixWorld();
            b.earthG.position.set(0, 0, 0);
            const rect = canvas.getBoundingClientRect();
            const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
            touch('down', 1, x - 80, y); touch('down', 2, x - 3, y);
            touch('move', 1, x - 83, y); touch('move', 2, x, y);
            touch('up', 2, x, y); touch('up', 1, x - 83, y);
            const afterPinch = G.focus;
            touch('down', 3, x, y); touch('up', 3, x, y);
            const afterTap = G.focus;
            // Project the sprite diameter using an independently transformed
            // view position, with the camera rotated away from its default axis.
            const depth = 4 * AU_KM * K;
            camera.position.set(depth, 0, 0);
            camera.lookAt(0, 0, 0);
            camera.updateMatrixWorld();
            const widths = [];
            for (const ndc of [0, .9, -.9]) {
                b.earthG.visible = b.plGroups[0].visible = true;
                b.earthG.position.set(0, 0, ndc * depth * viewportSize.w / (2 * viewportSize.pxScale));
                b.plGroups[0].position.copy(b.earthG.position);
                b.updateBodyShaders(camera, 0);
                for (const [group, sprite] of [[b.earthG, b.earthBeacon], [b.plGroups[0], b.plGlows[0]]]) {
                    const z = -group.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
                    widths.push(sprite.scale.x * viewportSize.h * camera.projectionMatrix.elements[5] / (2 * z));
                }
            }
            return { pinch, pan, cancelled, coincident, quick, aborted, afterPinch, afterTap, widths, mobile: renderQuality.mobile };
        });
        assert.equal(result.mobile, mobile);
        assert.equal(result.pinch.focus, 'earth');
        assert(Math.abs(result.pinch.distance - 100 / 1.2) < 1e-8);
        assert.equal(result.pan, 'free');
        assert.deepEqual(result.cancelled, { focus: 'sun', distance: result.pinch.distance });
        assert.equal(result.coincident, result.pinch.distance);
        assert.equal(result.quick.focus, 'sun');
        assert(Math.abs(result.quick.distance - result.pinch.distance * Math.exp(-.22)) < 1e-8);
        assert.deepEqual(result.aborted, result.quick);
        assert.equal(result.afterPinch, 'sun');
        assert.equal(result.afterTap, 'earth');
        for (const width of result.widths) assert(Math.abs(width - (mobile ? 12 : 10)) < 1e-6);
        assert.deepEqual(errors, []);
        console.log('PASS navigation', result);
        await page.close();
    }
} finally {
    await browser?.close();
    await server.close();
}
