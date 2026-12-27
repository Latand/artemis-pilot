// Sparse, replayable edits, independent of LOD caches. This is an extension
// point for interventions, not a galaxy-wide N-body integrator. A velocity
// impulse is a piecewise-linear residual on the prescribed host trajectory.
import { parseForeignStarId } from './foreignStarId.js';
export const JOURNAL_LIMITS = Object.freeze({ events: 4096, stars: 64 });
let entries = [], revision = 0, sequence = 0;
const byStar = new Map();
function validEvent(e) {
    return e?.type === 'star-impulse' && !!parseForeignStarId(e.starId) &&
        Number.isFinite(e.t) && Array.isArray(e.dvKmS) && e.dvKmS.length === 3 && e.dvKmS.every(Number.isFinite) &&
        (e.sequence === undefined || (Number.isSafeInteger(e.sequence) && e.sequence > 0));
}
function index(event) {
    if (!byStar.has(event.starId)) byStar.set(event.starId, []);
    byStar.get(event.starId).push(event);
}
export function journalRevision() { return revision; }
export function starEditCount(starId) { return byStar.get(starId)?.length || 0; }
export function undoStarImpulse(starId) {
    const events = byStar.get(starId);
    if (!events?.length) return false;
    const event = events.pop();
    entries.splice(entries.indexOf(event), 1);
    if (!events.length) byStar.delete(starId);
    revision++;
    return true;
}
export function recordStarImpulse(starId, t, dvKmS) {
    const event = { sequence: sequence + 1, type: 'star-impulse', starId, t, dvKmS: Array.isArray(dvKmS) ? [...dvKmS] : dvKmS };
    if (!validEvent(event)) throw new TypeError('Invalid stellar impulse');
    if (entries.length >= JOURNAL_LIMITS.events || (!byStar.has(starId) && byStar.size >= JOURNAL_LIMITS.stars)) throw new RangeError('Universe intervention journal is full');
    entries.push(event); index(event); sequence = event.sequence; revision++;
    return event.sequence;
}
export function starResidualKm(starId, t, out = [0, 0, 0], velocity) {
    out.fill(0);
    velocity?.fill(0);
    for (const event of byStar.get(starId) || []) if (t >= event.t)
        for (let i = 0; i < 3; i++) {
            out[i] += event.dvKmS[i] * (t - event.t);
            if (velocity) velocity[i] += event.dvKmS[i];
        }
    return out;
}
export function journalStarIds() { return [...byStar.keys()]; }
export function serializeUniverseJournal() { return { version: 1, events: entries.map(e => ({ ...e, dvKmS: [...e.dvKmS] })) }; }
export function validUniverseJournal(record) {
    if (record == null) return true;
    return record.version === 1 && Array.isArray(record.events) && record.events.length <= JOURNAL_LIMITS.events &&
        record.events.every(validEvent) && new Set(record.events.map(e => e.starId)).size <= JOURNAL_LIMITS.stars &&
        new Set(record.events.filter(e => e.sequence !== undefined).map(e => e.sequence)).size === record.events.filter(e => e.sequence !== undefined).length;
}
export function restoreUniverseJournal(record) {
    if (!validUniverseJournal(record)) return false;
    const restored = record?.events || [];
    sequence = Math.max(0, ...restored.map(e => e.sequence || 0));
    entries = restored.map(e => ({ ...e, sequence: e.sequence || ++sequence, dvKmS: [...e.dvKmS] }));
    byStar.clear(); for (const event of entries) index(event);
    revision++; return true;
}
