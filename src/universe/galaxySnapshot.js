// Quicksaves can arrive before the population worker. Resolve every external
// reference before replacing the live universe. M31 works without the worker.
import { galaxyById, galaxyCatalogReady } from './galaxyRegistry.js';
import { parseForeignStarId } from './foreignStarId.js';
import { parseSystemFocus } from './planetarySystem.js';

export function requiredCatalogGalaxies(record) {
    const ids = new Set();
    const collect = focus => {
        if (typeof focus !== 'string') return;
        if (focus.startsWith('galaxy:g')) ids.add(focus.slice(7));
        const child = parseSystemFocus(focus);
        const id = (child?.starId || focus).replace(/^proc:/, '');
        const star = parseForeignStarId(id);
        if (star?.galaxyId.startsWith('g')) ids.add(star.galaxyId);
    };
    collect(record.g?.focus ?? record.focus);
    collect(record.exploredSystem?.starId);
    collect(record.focusProcedural?.id);
    for (const id of record.procStars || []) collect(id);
    for (const event of record.universeJournal?.events || []) collect(event.starId);
    return [...ids];
}
export async function resolveCatalogGalaxies(record, timeoutMs = 10000) {
    const ids = requiredCatalogGalaxies(record);
    return !ids.length || (await galaxyCatalogReady(timeoutMs) && ids.every(id => galaxyById(id)));
}
