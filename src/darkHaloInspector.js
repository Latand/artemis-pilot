// Explore-only presentation. The optional map and comparison plots leave
// Shift+O (the saved flight/flow switch) and the live merger orbit alone.
import { G } from './state.js';
import { K, MPC_KM } from './constants.js';
import { cam, camera, farTierGroup, viewportSize } from './scene.js';
import { galaxyCenterKm } from './universe/galaxyRegistry.js';
import { worldToResidual } from './universe/renderOrigin.js';
import { rotationComparison, mergerComparison, COMPARISON_GYR } from './universe/darkHalos.js';
import { haloMembers, updateHaloMap } from './render/darkHaloMap.js';
import './darkHaloInspector.css';

let enabled = false, toggle, legend, body, mapStatus, gravityStatus, lastM31;
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

function chart({ title, min, max, step, start, unit, top, valueUnit, sample }) {
    const graph = document.createElement('div');
    graph.className = 'haloPlot';
    graph.innerHTML = `<h3>${title} · ${valueUnit}</h3>
        <svg viewBox="0 0 230 92" aria-hidden="true">
            <path class="haloGrid" d="M32 9 H222 M32 39 H222 M32 69 H222"/>
            <text x="0" y="13">${top}</text><text x="0" y="43">${top / 2}</text><text x="0" y="72">0</text>
            <text x="32" y="86">${min}</text><text text-anchor="end" x="222" y="86">${max} ${unit}</text>
            <path class="haloOn"/><path class="haloOff"/>
            <g><path class="haloCursor" d="M0 6 V71"/><circle r="3" class="haloOn"/><circle r="3" class="haloOff"/></g>
        </svg>
        <input type="range" aria-label="${title} · ${unit}" min="${min}" max="${max}" step="${step}" value="${start}">
        <output><span></span><span class="haloOn"></span><span class="haloOff"></span></output>`;
    const range = graph.querySelector('input');
    const cursor = graph.querySelector('g');
    const [label, onValue, offValue] = graph.querySelector('output').children;
    const x = v => 32 + 190 * (v - min) / (max - min);
    const y = v => 69 - 60 * v / top;
    let on = '', off = '';
    for (let i = 0; i <= 200; i++) {
        const v = min + (max - min) * i / 200;
        const point = sample(v);
        const prefix = (i ? 'L' : 'M') + x(v).toFixed(1) + ' ';
        on += prefix + y(point.on).toFixed(2);
        off += prefix + y(point.off).toFixed(2);
    }
    graph.querySelector('path.haloOn').setAttribute('d', on);
    graph.querySelector('path.haloOff').setAttribute('d', off);
    const read = () => {
        const v = range.valueAsNumber, point = sample(v);
        cursor.setAttribute('transform', `translate(${x(v)},0)`);
        cursor.querySelector('.haloOn').setAttribute('cy', y(point.on));
        cursor.querySelector('.haloOff').setAttribute('cy', y(point.off));
        label.textContent = `${v} ${unit}`;
        onValue.textContent = 'On ' + point.on.toFixed(1);
        offValue.textContent = 'Off ' + point.off.toFixed(1);
        range.setAttribute('aria-valuetext', `${v} ${unit}. With halos ${point.on.toFixed(1)} ${valueUnit}. Without ${point.off.toFixed(1)} ${valueUnit}.`);
    };
    range.addEventListener('input', read);
    read();
    return graph;
}

// Explicit camera action only. Aim across the separation so that the two
// centres are apart on screen. Allow space for the desktop inspector.
function viewGroup(panel) {
    const mw = galaxyCenterKm('mw', G.t), m31 = galaxyCenterKm('m31', G.t);
    if (!mw || !m31) return;
    const [x, y, z] = m31.map((v, i) => v - mw[i]);
    const mobile = document.body.classList.contains('compact-explorer');
    G.focus = 'free';
    cam.distTarget = null;
    // Free-camera movement preserves a previous planet's split anchor unless
    // we explicitly release it along with the old target.
    cam.preciseTarget = null;
    worldToResidual(mw[0] + x / 2, mw[1] + y / 2, mw[2] + z / 2, cam.tgt, K);
    const portrait = camera.aspect < 1;
    const tilt = portrait ? 1.2 : 0.42;
    cam.yaw = Math.atan2(x, y) - tilt;
    // In landscape the centres share a horizontal line. In portrait set
    // the separation more nearly vertical to use the narrow viewport.
    const along = Math.hypot(x, y) * Math.sin(tilt);
    cam.pitch = portrait ? -Math.atan2(along, Math.abs(z)) * Math.sign(z || 1) : Math.atan2(z, along);
    cam.dist = MPC_KM * K * (portrait ? Math.max(2.6, 1.15 / camera.aspect) : Math.max(1.45, 2.1 / camera.aspect));
    if (mobile) panel.open = false;
    if (!portrait) {
        const right = 0.08 * camera.aspect * cam.dist;
        const up = 0.1 * cam.dist;
        cam.tgt.x += -Math.sin(cam.yaw) * right + Math.cos(cam.yaw) * Math.sin(cam.pitch) * up;
        cam.tgt.z += Math.cos(cam.yaw) * right + Math.sin(cam.yaw) * Math.sin(cam.pitch) * up;
        cam.tgt.y -= Math.cos(cam.pitch) * up;
    }
}

export function initHaloInspector(panel, summary) {
    legend = document.createElement('span');
    legend.className = 'haloLegend';
    legend.textContent = 'Teal · modeled halo potential over starlight';
    legend.hidden = true;
    summary.append(legend);
    const section = document.createElement('section');
    section.id = 'haloInspector';
    section.innerHTML = `<button type="button" id="haloToggle" aria-pressed="false" aria-controls="haloPanel">Dark matter map <span>Off</span></button>
        <div id="haloPanel" hidden>
            <p id="haloMapStatus"></p>
            <button type="button" id="haloGroup">View Local Group ↗</button>
            <p class="haloKey"><span class="haloOn">Halos on</span><span class="haloOff">Halos off</span></p>
            <div id="haloPlots"></div>
            <p>Each slider compares models at one radius or time. The clock and the live merger stay unchanged.</p>
            <details><summary>Mass estimates and limits</summary>
                <div id="haloMasses"></div>
                <p>The Milky Way uses its declared NFW profile. Other dark masses are inferred from assumed totals minus estimated stellar mass. Brighter teal indicates a deeper potential.</p>
                <p>The rotation comparison removes the halo from the fitted circular speed in quadrature. The second orbit uses stellar masses and zero halo drag. Both paths are scenarios.</p>
                <p id="haloGravityStatus"></p>
            </details>
        </div>`;
    summary.after(section);
    toggle = section.querySelector('#haloToggle');
    body = section.querySelector('#haloPanel');
    mapStatus = section.querySelector('#haloMapStatus');
    gravityStatus = section.querySelector('#haloGravityStatus');
    toggle.addEventListener('click', () => {
        enabled = !enabled;
        toggle.setAttribute('aria-pressed', String(enabled));
        toggle.firstElementChild.textContent = enabled ? 'On' : 'Off';
        body.hidden = legend.hidden = !enabled;
        updateHaloInspector();
    });
    section.querySelector('#haloGroup').addEventListener('click', () => viewGroup(panel));
}

function updatePlots() {
    const profiles = haloMembers();
    const m31 = profiles.find(p => p.name === 'Andromeda');
    const plots = body.querySelector('#haloPlots');
    if (plots.childElementCount && lastM31 === m31) return;
    lastM31 = m31;
    const massRows = profiles.map(p => {
        const row = document.createElement('p');
        row.textContent = `${p.name} · ${p.mass.toExponential(2)} M☉ · ${p.inferred ? 'inferred' : 'declared'}`;
        return row;
    });
    body.querySelector('#haloMasses').replaceChildren(...massRows);
    if (!plots.childElementCount) plots.append(chart({
        title: 'Milky Way rotation', min: 5, max: 25, start: 15, step: 0.1, unit: 'kpc',
        top: 250, valueUnit: 'km/s', sample: rotationComparison,
    }));
    plots.children[1]?.remove();
    if (m31) plots.append(chart({
        title: 'MW–M31 separation', min: 0, max: COMPARISON_GYR, start: 4, step: 0.01, unit: 'Gyr',
        top: 800, valueUnit: 'kpc', sample: mergerComparison(m31.stars),
    }));
    else {
        const status = document.createElement('p');
        status.textContent = 'A Local Group catalog is needed for the merger comparison.';
        plots.append(status);
    }
}

export function updateHaloInspector() {
    if (!enabled) {
        updateHaloMap(false);
        return;
    }
    const active = G.uiMode === 'observe' && !G.cabin && !document.body.matches('.mode-clean, .mode-xr');
    const visible = updateHaloMap(active, farTierGroup, camera, cam.dist, viewportSize.pxScale);
    if (!active) return;
    updatePlots();
    setText(mapStatus, visible ? 'Brighter teal traces deeper wells. Contours mark 5%, 20% and 50% of the Milky Way’s central depth.'
        : 'The map fades outside galaxy scales. View the Local Group to see its halos.');
    setText(gravityStatus, `Flight and flow halo gravity is ${G.darkMatter ? 'on' : 'off'}. Shift+O controls it separately.`);
}
