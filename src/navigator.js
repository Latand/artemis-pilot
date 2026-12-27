import { gasStateAt } from "./universe/gasFormation.js";
import { galaxyCatalogReady, galaxyCatalogRevision, searchGalaxies } from "./universe/galaxyRegistry.js";
import { foreignCameraStars } from "./render/foreignStarField.js";
import { activeStarFocusValue } from "./universe/activeStars.js";
import { generateSystem } from "./universe/planetarySystem.js";
// "Go to" navigator: a single searchable list of every focusable destination —
// ship, Earth + Moon, Sun, the planets with their moons nested under them, any
// active black holes, and the nearby named stars. Picking a row flies the
// camera there. Replaces the cycle-only focus model (F / ⇧F / U) with direct
// selection, and works the same on desktop and as a mobile bottom sheet.
import { PL, STARS, K } from "./constants.js";
import { MOONS, moonFocusValue } from "./moons.js";
import { BH, G } from "./state.js";
import { fmtKm } from "./format.js";
import { NEBULAE, NEBULA_ARCHETYPES, nebulaArchetypeIndex, nebulaRadiusLy } from "./universe/nebulaeData.js";

const $ = id => document.getElementById(id);
const hex = c => "#" + (c >>> 0).toString(16).padStart(6, "0").slice(-6);
// curated named stars (skip the appended HYG physical bulk — that has the catalog search)
const CURATED = STARS.map((s, i) => ({ s, i })).filter(o => o.s.catalog === "nearby-real");

let hooks = { flyTo() {} };
let panel = null, listEl = null, queryEl = null, open = false;

function makeRow(name, sub, focusValue, depth, color) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "navItem" + (depth ? " navItem--sub" : "");
    if (sameFocus(focusValue)) b.classList.add("navItem--active");
    const dot = document.createElement("i");
    dot.className = "navDot";
    if (color) dot.style.background = color;
    const nm = document.createElement("b");
    nm.textContent = name;
    const sb = document.createElement("span");
    sb.textContent = sub;
    b.append(dot, nm, sb);
    b.addEventListener("click", () => { hooks.flyTo(focusValue); setOpen(false); });
    return b;
}

function sameFocus(fv) {
    return G.focus === fv || (typeof fv === "number" && G.focus === fv);
}

function rebuild() {
    if (!listEl) return;
    const f = (queryEl?.value || "").trim().toUpperCase();
    const has = name => !f || name.toUpperCase().includes(f);
    listEl.textContent = "";
    const add = (...a) => listEl.appendChild(makeRow(...a));
    const heading = text => {
        const h = document.createElement("div");
        h.className = "navSecHdr"; h.textContent = text; listEl.appendChild(h);
    };

    if (G.uiMode === "observe") {
        // Sparse dwarfs may have no bright point in the current field of
        // view. The closest systems are reachable without rotating to hunt.
        const nearby = foreignCameraStars().filter(s => has(s.name)).slice(0, 6);
        if (nearby.length) heading("NEAR THE CAMERA");
        for (const s of nearby) {
            const count = generateSystem(s).planets.length;
            add(s.name, count === 1 ? "1 planet" : count + " planets", activeStarFocusValue(s), 0, hex(s.color));
        }
    }

    if (G.uiMode === "pilot" && has("SHIP")) add("SHIP", "your vehicle", "ship", 0, "#ffd9d1");
    if (has("EARTH")) add("EARTH", "home planet", "earth", 0, "#9fe8ff");
    if (has("MOON")) add("MOON", "Earth's moon", "moon", 1, "#cdd6df");
    if (has("SUN")) add("SUN", "home star", "sun", 0, "#ffe3a8");

    if (G.uiMode === "observe") {
        const galaxies = searchGalaxies(f);
        if (galaxies.length) heading("GALAXIES · NAME OR G NUMBER");
        for (const g of galaxies) {
            const label = g.gid === undefined ? "approach" : "approach · G" + g.gid;
            add(g.name, label, "galaxy:" + g.id, 0, "#e7c59d");
        }
    }

    for (let i = 0; i < PL.length; i++) {
        const p = PL[i];
        const moons = MOONS.map((m, mi) => ({ m, mi })).filter(o => o.m.p === i);
        const planetHit = has(p.name);
        const moonHits = moons.filter(o => has(o.m.name));
        if (planetHit || moonHits.length) {
            add(p.name, "planet" + (moons.length ? " · " + moons.length + (moons.length === 1 ? " moon" : " moons") : ""), i, 0, hex(p.color));
            for (const o of (planetHit ? moons : moonHits)) add(o.m.name, p.name + " moon", moonFocusValue(o.mi), 1, hex(o.m.color));
        }
    }

    for (let i = 0; i < BH.n; i++) {
        const label = BH.kind[i] === 1 ? "QUASAR " : BH.kind[i] === 2 ? "PULSAR " : "BLACK HOLE ";
        if (has("BLACK HOLE") || has("BH") || has(label.trim())) add(label + (i + 1), "r_s " + fmtKm(BH.rs[i]), "bh:" + i, 0, "#c9b6ff");
    }

    for (let i = 0; i < NEBULAE.length; i++) {
        const n = NEBULAE[i];
        if (n.formation) {
            const s = gasStateAt(n, G.t);
            if (has("GAS") || has("STAR") || has(s.phase)) add(s.phase.toUpperCase() + " " + (i+1), n.formation.massSolar + " M☉ · numerical SPH", "neb:"+i, 0, "#edbd79");
            continue;
        }
        const archetype = NEBULA_ARCHETYPES[nebulaArchetypeIndex(n.archetype)];
        const sizeLy = nebulaRadiusLy(n.radiusKm).toFixed(n.radiusKm >= 10 * 9.4607e12 ? 0 : 1);
        if (has("NEBULA") || has(archetype)) add("NEBULA " + (i + 1), archetype + " · " + sizeLy + " ly", "neb:" + i, 0, "#7fd8c8");
    }

    let starHdr = false;
    for (const o of CURATED) if (has(o.s.name)) {
        if (!starHdr) { heading("NEAR THE SUN"); starHdr = true; }
        add(o.s.name, o.s.dLy.toFixed(o.s.dLy < 100 ? 1 : 0) + " ly" + (o.s.bh ? " · black hole" : ""), "star:" + o.i, 0, hex(o.s.color));
    }
}

function setOpen(v) {
    open = !!v;
    if (!panel) return;
    panel.classList.toggle("open", open);
    if (open) {
        rebuild(); queryEl?.focus?.();
        // A search entered while the population worker is building should
        // complete without requiring a second keystroke.
        if (!galaxyCatalogRevision()) galaxyCatalogReady().then(ready => { if (ready && open && G.uiMode === "observe") rebuild(); });
    }
    else document.getElementById(G.uiMode === "observe" ? "exploreSearch" : "navBtn")?.focus();
}

export function toggleNavigator() { setOpen(!open); }
export function openNavigator() { setOpen(true); }
export function isNavigatorOpen() { return open; }

export function initNavigator(h) {
    hooks = h || hooks;
    panel = $("navPanel");
    listEl = $("navList");
    queryEl = $("navQuery");
    if (!panel) return;
    $("navClose")?.addEventListener("click", () => setOpen(false));
    $("navBtn")?.addEventListener("click", () => toggleNavigator());
    queryEl?.addEventListener("input", rebuild);
    queryEl?.addEventListener("keydown", e => {
        if (e.key === "Escape") setOpen(false);
        // enter picks the first row
        if (e.key === "Enter") { listEl?.querySelector(".navItem")?.click(); }
    });
}
