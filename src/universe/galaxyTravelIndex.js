// The worker already orders chunks along a Morton curve. Index short runs of
// those same packed rows instead of allocating a 240k-object travel catalog.
// A bound unit expands with a(t) while its proper offset stays unscaled.
const BLOCK = 64;
const STRIDE = 7; // min/max of each unit coordinate, allowance for proper offsets

export function galaxyReachMpc(hKpc) {
    // Six scale lengths in radius and at most six vertically. Include
    // the stellar query radius and a cell for the smallest catalog dwarfs.
    return 9 * hKpc * .001 + .000024;
}

export function indexGalaxyChunk(chunk) {
    const bounds = new Float64Array(Math.ceil(chunk.count / BLOCK) * STRIDE);
    for (let start = 0, b = 0; start < chunk.count; start += BLOCK, b += STRIDE) {
        for (let j = 0; j < 3; j++) {
            bounds[b + j] = Infinity;
            bounds[b + 3 + j] = -Infinity;
        }
        for (let k = start; k < Math.min(start + BLOCK, chunk.count); k++) {
            let offset = 0;
            for (let j = 0; j < 3; j++) {
                const x = chunk.center[j] + chunk.unit[k * 3 + j];
                bounds[b + j] = Math.min(bounds[b + j], x);
                bounds[b + 3 + j] = Math.max(bounds[b + 3 + j], x);
                offset = Math.max(offset, Math.abs(chunk.delta[k * 3 + j]));
            }
            bounds[b + 6] = Math.max(bounds[b + 6], offset + galaxyReachMpc(chunk.phot[k * 4 + 2]));
        }
    }
    return bounds;
}

// xyz is the observer relative to the Galactic centre in proper world Mpc.
// Dynamic Local Group offsets are handled separately by the registry.
export function nearbyCatalogRows(chunks, xyz, scale, visit) {
    for (const c of chunks) {
        if (c.lg) continue;
        const bounds = c.travelBounds;
        blocks: for (let b = 0, start = 0; b < bounds.length; b += STRIDE, start += BLOCK) {
            for (let j = 0; j < 3; j++) {
                if (xyz[j] < scale * bounds[b + j] - bounds[b + 6] ||
                    xyz[j] > scale * bounds[b + j + 3] + bounds[b + 6]) continue blocks;
            }
            rows: for (let k = start; k < Math.min(start + BLOCK, c.count); k++) {
                const reach = galaxyReachMpc(c.phot[k * 4 + 2]);
                for (let j = 0; j < 3; j++) {
                    const p = scale * (c.center[j] + c.unit[k * 3 + j]) + c.delta[k * 3 + j];
                    if (Math.abs(p - xyz[j]) > reach) continue rows;
                }
                visit(c.gid[k]);
            }
        }
    }
}
