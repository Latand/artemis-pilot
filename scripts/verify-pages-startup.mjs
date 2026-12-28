// Exercise the production bundle at the same non-root path as GitHub Pages.
import assert from 'node:assert/strict';
import { access, open, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const origin = 'https://artemis.test';
const site = '/artemis-pilot/';
const dist = resolve('dist');
const entry = (await readFile(resolve(dist, 'index.html'), 'utf8'))
    .match(/<script type="module"[^>]*src="\.\/([^"]+)"/)?.[1];
assert(entry, 'production HTML must reference a built entry module');
const browserBinary = await open(resolve(dist, 'data/athyg-tier1.bin'));
const binarySize = (await browserBinary.stat()).size;
const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
    for (const name of ['fresh', 'returning', 'recover-saved', 'catalog-retry', 'no-webgl', 'no-msaa', 'first-render-error', 'missing-entry', 'missing-app']) {
        const localStorage = [];
        if (['returning', 'recover-saved', 'catalog-retry', 'no-webgl'].includes(name)) {
            localStorage.push({ name: 'ap_introSeen', value: '1' });
        }
        const galaxyCamera = JSON.stringify({ dist: 47300000000, focus: 'galaxy:g61' });
        if (name === 'catalog-retry') {
            localStorage.push({ name: 'ap_uiMode', value: 'observe' }, { name: 'ap_cam', value: galaxyCamera });
        }
        if (['recover-saved', 'no-webgl'].includes(name)) {
            localStorage.push(
                { name: 'ap_cam', value: '{"dist":321,"focus":"sun"}' },
                { name: 'ap_quality', value: 'high' },
            );
        }
        // Seed once for this context. A navigation must never restore the test values.
        const context = await browser.newContext({
            storageState: { cookies: [], origins: [{ origin, localStorage }] },
        });
        try {
            const page = await context.newPage();
            const errors = [];
            const requests = new Set();
            let binaryRanges = 0;
            let releaseCatalog;
            const catalogGate = new Promise(resolve => { releaseCatalog = resolve; });
            page.on('pageerror', error => errors.push(error.message));
            context.on('request', request => requests.add(new URL(request.url()).pathname));
            await context.route('**/*', async route => {
                const url = new URL(route.request().url());
                if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
                    // Leave the stylesheet pending until the context closes.
                    // First entry must not wait for the third-party font request.
                    return;
                }
                if (url.origin !== origin || !url.pathname.startsWith(site)) return route.fulfill({ status: 404 });
                const file = url.pathname.slice(site.length) || 'index.html';
                if (name === 'catalog-retry' && file === 'data/2mrs-manifest.json') await catalogGate;
                if ((name === 'missing-entry' && file === entry) ||
                    (name === 'missing-app' && /^assets\/main-[^/]+\.js$/.test(file))) {
                    return route.fulfill({ status: 404 });
                }
                if (file === 'data/athyg-tier1.bin') {
                    const range = route.request().headers()['range']?.match(/^bytes=(\d+)-(\d+)$/);
                    if (!range) return route.fulfill({ status: 416 });
                    const [, lo, hi] = range.map(Number);
                    if (lo > hi || hi >= binarySize) return route.fulfill({ status: 416 });
                    const body = Buffer.alloc(hi - lo + 1);
                    const { bytesRead } = await browserBinary.read(body, 0, body.length, lo);
                    assert.equal(bytesRead, body.length);
                    binaryRanges++;
                    return route.fulfill({ status: 206, body, headers: {
                        'content-range': `bytes ${lo}-${hi}/${binarySize}`,
                        'content-type': 'application/octet-stream',
                    } });
                }
                const path = resolve(dist, file);
                try { await access(path); } catch { return route.fulfill({ status: 404 }); }
                return route.fulfill({ path });
            });
            await page.addInitScript(({ name }) => {
                HTMLElement.prototype.requestFullscreen = async () => {};
                if (name === 'no-webgl' || name === 'no-msaa') {
                    const getContext = HTMLCanvasElement.prototype.getContext;
                    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
                        if (type.startsWith('webgl') && (name === 'no-webgl' || args[0]?.antialias)) return null;
                        return getContext.call(this, type, ...args);
                    };
                }
            }, { name });
            const params = name === 'recover-saved' ? '?safestart=1&quality=minimal' :
                name === 'catalog-retry' ? '?compile=0' :
                name === 'no-msaa' ? '?quality=high' : '';
            await page.goto(origin + site + params, { waitUntil: 'commit' });
            if (name === 'no-webgl' || name.startsWith('missing-')) {
                await page.waitForFunction(() => !document.getElementById('startupActions')?.hidden &&
                    !!document.getElementById('startupMessage'));
                const message = await page.locator('#startupMessage').textContent();
                assert.match(message, name === 'no-webgl' ? /WebGL could not start/ : /could not start/);
                assert.equal(await page.locator('#introEnter').isDisabled(), true);
                assert.equal(await page.locator('#startupSafe').getAttribute('href'), '?safestart=1&quality=minimal');
            } else {
                await page.waitForFunction(() => window.__AP_READY === true);
                if (name === 'first-render-error') {
                    const marker = 'Injected first-render failure';
                    await page.evaluate(marker => {
                        const fail = () => { throw new Error(marker); };
                        WebGL2RenderingContext.prototype.drawArrays = fail;
                        WebGL2RenderingContext.prototype.drawElements = fail;
                    }, marker);
                    await page.locator('#introEnter').click();
                    await page.waitForFunction(() => document.getElementById('startupActions').hidden === false);
                    assert.match(await page.locator('#startupMessage').textContent(), /could not start/);
                    assert.equal(await page.evaluate(() => Boolean(window.__AP_FIRST_FRAME)), false);
                    assert.equal(await page.locator('#introEnter').isDisabled(), true);
                    assert(errors.includes(marker), 'the original WebGL draw error is still reported');
                    console.log('PASS Pages startup:', name);
                    continue;
                }
                if (name === 'catalog-retry') {
                    await page.waitForFunction(() => window.__AP_FIRST_FRAME === true);
                    assert.equal(await page.evaluate(() => window.__galaxyStatus().building), true);
                    assert.notEqual(await page.evaluate(() => window.__G.focus), 'galaxy:g61');
                    releaseCatalog();
                    await page.waitForFunction(() => window.__galaxyStatus().ready);
                    assert.notEqual(await page.evaluate(() => window.__G.focus), 'galaxy:g61', 'Late data cannot take camera control');
                    // Real navigation exercises the outgoing page's beforeunload
                    // handler. Do not re-seed storage or set a URL focus.
                    await page.reload({ waitUntil: 'commit' });
                    await page.waitForFunction(() => window.__AP_READY && window.__AP_FIRST_FRAME);
                    assert.deepEqual(await page.evaluate(() => [
                        window.__galaxyStatus().ready, window.__G.focus, JSON.parse(localStorage.getItem('ap_cam')).focus,
                    ]), [true, 'galaxy:g61', 'galaxy:g61']);
                } else if (name === 'no-msaa') {
                    assert.equal(await page.locator('#gl canvas').evaluate(canvas =>
                        canvas.getContext('webgl2').getContextAttributes().antialias), false);
                } else {
                    if (name !== 'returning') await page.locator('#introEnter').click();
                    await page.waitForFunction(() => window.__AP_FIRST_FRAME === true);
                    assert.equal(await page.locator('#startupNotice').isHidden(), true);
                    for (const asset of ['athyg-tier1-manifest.json', 'hyg-stars-v41.json', 'hyg-stars-v41.bin']) {
                        if (name === 'fresh') await page.waitForFunction(asset =>
                            performance.getEntriesByType('resource').some(r =>
                                new URL(r.name).pathname === '/artemis-pilot/data/' + asset), asset);
                    }
                    if (name === 'fresh') assert(binaryRanges > 0, 'worker reads the Tier-1 binary under the Pages prefix');
                    if (name === 'recover-saved') {
                        const assertSavedSettings = async phase => {
                            assert.deepEqual(await page.evaluate(() => [
                                localStorage.getItem('ap_cam'), localStorage.getItem('ap_quality'), window.__renderQuality.mode,
                            ]), ['{"dist":321,"focus":"sun"}', 'high', 'minimal'], phase);
                        };
                        await assertSavedSettings('saved settings after the first recovery frame');
                        await page.reload({ waitUntil: 'commit' });
                        await page.waitForFunction(() => window.__AP_READY === true);
                        await page.locator('#introEnter').click();
                        await page.waitForFunction(() => window.__AP_FIRST_FRAME === true);
                        await assertSavedSettings('saved settings after reload and another recovery frame');
                    }
                }
                assert.deepEqual([...requests].filter(path => path.startsWith('/data/')), []);
                assert.deepEqual(errors, []);
            }
            console.log('PASS Pages startup:', name);
        } finally {
            await context.close();
        }
    }
} finally {
    await browser.close();
    await browserBinary.close();
}
