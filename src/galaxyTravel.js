// Travel uses the ordinary camera controller. No ship movement or clock writes.
import { Vector3 } from 'three';
import { aimExplorationCamera } from './universe/cameraNavigation.js';
import { G } from './state.js';
import { cam, camera } from './scene.js';
import { K, LY_SCENE } from './constants.js';
import { galaxyById, galaxyEntryPc, galaxyWorldKm } from './universe/galaxyRegistry.js';
import { getOrigin } from './universe/renderOrigin.js';
import { activeStarForFocus } from './universe/activeStars.js';
import { getSystemForTarget } from './universe/exploredSystem.js';
import { recordStarImpulse, starEditCount, undoStarImpulse } from './universe/universeJournal.js';
import { toast } from './achievements.js';

export function galaxyForFocus(focus) {
    return typeof focus === 'string' && focus.startsWith('galaxy:') ? galaxyById(focus.slice(7)) : null;
}
export function galaxyFocusPosition(focus, t, out) {
    const g = galaxyForFocus(focus);
    if (!g) return null;
    const p = galaxyWorldKm(g.id, galaxyEntryPc(g), t), o = getOrigin();
    return out.set((p[0] - o.x) * K, (p[2] - o.z) * K, -(p[1] - o.y) * K);
}
export function approachGalaxy(id) {
    if (G.uiMode !== 'observe') return false;
    const target = galaxyFocusPosition('galaxy:' + id, G.t, cam.tgt.clone());
    if (!target) return false;
    G.focus = 'galaxy:' + id; G.cosmicOverview = false;
    aimExplorationCamera(cam, camera, { origin: target, offset: new Vector3() }, id === 'mw' ? LY_SCENE * 120000 : LY_SCENE * 5);
    return true;
}

// Never apply an edit to a retained but unselected system or a ship neighbour.
function selectedHost() {
    const star = activeStarForFocus(G.focus) || getSystemForTarget(G.focus)?.hostStar;
    return star?.galaxyId && G.uiMode === 'observe' ? star : null;
}
function changeMotion(undo) {
    const host = selectedHost();
    if (!host) return;
    if (undo) undoStarImpulse(host.id);
    else {
        const normal = galaxyById(host.galaxyId).frame.n;
        try { recordStarImpulse(host.id, G.t, normal.map(v => 10 * v)); }
        catch (error) { toast(error.message); return; }
    }
    updateGalaxyTravel();
}
export function updateGalaxyTravel() {
    const exposure = document.getElementById('exploreExposure');
    const label = G.cosmicOverview ? 'Exposure: deep-sky overview' : 'Exposure: bounded travel';
    if (exposure && exposure.textContent !== label) exposure.textContent = label;
    const panel = document.getElementById('exploreStarMotion');
    if (!panel) return;
    const host = selectedHost();
    if (panel.hidden !== !host) panel.hidden = !host;
    if (!host) return;
    const count = starEditCount(host.id);
    const status = document.getElementById('exploreImpulseStatus');
    const text = host.name + ' · ' + count + (count === 1 ? ' impulse' : ' impulses') +
        ' recorded. Advance time to see the system drift. Quicksave keeps your changes.';
    if (status.textContent !== text) status.textContent = text;
    const undo = document.getElementById('exploreUndoImpulse');
    if (undo.disabled !== !count) undo.disabled = !count;
}
export function initGalaxyTravel() {
    document.getElementById('exploreAndromeda')?.addEventListener('click', () => approachGalaxy('m31'));
    document.getElementById('exploreMilkyWayReturn')?.addEventListener('click', () => approachGalaxy('mw'));
    document.getElementById('exploreTravelStop')?.addEventListener('click', () => { cam.distTarget = null; });
    document.getElementById('exploreExposure')?.addEventListener('click', () => { G.cosmicOverview = !G.cosmicOverview; updateGalaxyTravel(); });
    document.getElementById('exploreImpulse')?.addEventListener('click', () => changeMotion(false));
    document.getElementById('exploreUndoImpulse')?.addEventListener('click', () => changeMotion(true));
}
