// Persistent identity grammar shared by catalog lookup and journal validation.
// Catalog GIDs refer to the unpermuted population, never to a GPU slot.
const format = /^gx:(m31|g[1-9]\d{0,8}):(0|[1-9]\d{0,9}):(-?\d{1,6}):(-?\d{1,6}):(-?\d{1,6}):(\d{1,2})$/;
export function parseForeignStarId(id) {
    const m = typeof id === 'string' && format.exec(id);
    if (!m || +m[2] > 0xffffffff || +m[6] >= 80) return null;
    return { galaxyId: m[1], seed: +m[2], x: +m[3], y: +m[4], z: +m[5], index: +m[6] };
}
export function isForeignStarId(id) {
    return typeof id === 'string' && id.startsWith('gx:') && format.test(id);
}
