// Isolate catalog publication from active-neighbourhood discovery, graphics,
// shader warmup and asset loading. Point the same script at a baseline tree.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] || '.');
const load = path => import(pathToFileURL(resolve(root, path)));
const { SEC_YEAR, STARS } = await load('src/constants.js');
const { syncGalacticFrame } = await load('src/universe/galacticClock.js');

function measure(count, timeAt) {
    const cpu = process.cpuUsage(), start = performance.now();
    for (let i = 0; i < count; i++) syncGalacticFrame(timeAt(i));
    const wall = performance.now() - start, used = process.cpuUsage(cpu);
    assert(STARS.every(s => Number.isFinite(s.x + s.y + s.z)));
    return { count, wallMsPerCall: wall / count, cpuMsPerCall: (used.user + used.system) / (1000 * count) };
}

syncGalacticFrame(0);
const billion = 1e9 * SEC_YEAR;
const coldForward = measure(1, () => billion);
const coldReverse = measure(1, () => -billion);
const signed = i => (i % 2 === 0 ? 1 : -1) * (i % 1000) * 1e6 * SEC_YEAR;
measure(1000, signed);
const playback = measure(10000, signed);
const fine = measure(10000, i => i * 3600);
console.log(JSON.stringify({ node: process.version, stars: STARS.length, coldForward, coldReverse, playback, fine }, null, 2));
