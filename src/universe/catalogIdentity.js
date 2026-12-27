// Catalog aliases describe identity, never motion or the current position.
// Keep them separate from stableStarKey: adding a catalog alias must not reseed
// an already explored curated system or change its persisted child focus IDs.
const aliases = new Map([
    ['SIRIUS','SIRIUS A'], ['PROCYON','PROCYON A'],
    ['RIGIL KENTAURUS','ALPHA CEN A'], ['TOLIMAN','ALPHA CEN B'],
    ['PROXIMA CENTAURI','PROXIMA'], ['RAN','EPSILON ERIDANI'],
    ["BARNARD'S STAR",'BARNARD'], ['BARNARDS STAR','BARNARD'],
    ["VAN MAANEN'S STAR",'VAN MAANEN'], ['VAN MAANENS STAR','VAN MAANEN'],
]);
export function canonicalDestinationName(value) {
    const name = String(value || '').toUpperCase().replace(/[’`]/g,"'").replace(/\s+/g,' ').trim();
    return aliases.get(name) || name;
}
// Both HYG v4.1 rows are labelled "61 Cyg" and their curated records
// share an epoch barycentre. Match the distinct Hipparcos components without
// changing the curated system keys or the seeds of their planetary systems.
export function catalogComponentName(hip) {
    if (Number(hip) === 104214) return '61 CYGNI A';
    if (Number(hip) === 104217) return '61 CYGNI B';
    return '';
}

export function catalogIdentityKeys(star) {
    const keys = [];
    for (const field of ['hip','hd','hr']) if (Number(star?.[field]) > 0) keys.push(field + ':' + Number(star[field]));
    const name = catalogComponentName(star?.hip) || canonicalDestinationName(star?.name);
    if (name) keys.push('name:' + name);
    return keys;
}
