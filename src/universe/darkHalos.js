// Local Group comparison models. All masses are solar masses. These functions
// never write to the orbit cache, ship accelerations or the stellar guide.
import { DARK_MATTER, MU_S, PC_KM, SEC_YEAR } from '../constants.js';
import { darkMatterCircularSpeedKmSAtGalRadiusPc } from '../cosmology.js';
import { flowMassFromMagnitude } from '../flowScaleMath.js';
import { vCirc } from './astroConstants.js';
import { MERGER, buildMergerTable, mergerSeparationKpcAt } from './localGroupOrbit.js';

export const MW_STARS = 6e10; // existing large-scale flow estimate
// The two satellite budgets are order-of-magnitude assumptions for the map
// and qualitative flow (Patel et al. 2018). No independent satellite orbit.
export const LOCAL_GROUP_TOTALS = Object.freeze({
    Andromeda: MERGER.massM31Msun, Triangulum: 1e11, LMC: 1e11,
});

// Reuse the MW halo concentration and characteristic mean density. The
// residual after subtracting starlight also includes any unmodeled gas.
export function haloProfile(name, magnitude) {
    const mw = name === 'Milky Way';
    if (!mw && (!Number.isFinite(magnitude) || !Object.hasOwn(LOCAL_GROUP_TOTALS, name))) return null;
    const stars = mw ? MW_STARS : flowMassFromMagnitude(magnitude);
    const mass = mw ? DARK_MATTER.HALO_MASS_SOLAR : LOCAL_GROUP_TOTALS[name] - stars;
    if (!(mass > 0 && stars > 0 && Number.isFinite(mass))) return null;
    const radiusPc = DARK_MATTER.VIRIAL_RADIUS_PC * Math.cbrt(mass / DARK_MATTER.HALO_MASS_SOLAR);
    const rsPc = radiusPc / DARK_MATTER.CONCENTRATION;
    const potentialScale = MU_S * mass / (rsPc * PC_KM * DARK_MATTER.NFW_NORM);
    return { name, mass, stars, radiusPc, rsPc, potentialScale, inferred: !mw };
}

// Truncated NFW well depth relative to its virial surface, in (km/s)^2.
// The additive exterior constant cancels. This is the raw model potential,
// independent of the bound-system suppression in flight integration.
export function haloPotentialDepth(profile, radiusPc) {
    const c = DARK_MATTER.CONCENTRATION;
    const x = Math.max(0, radiusPc / profile.rsPc);
    if (x >= c) return 0;
    return profile.potentialScale * ((x > 0 ? Math.log1p(x) / x : 1) - Math.log1p(c) / c);
}

// Eilers et al. (2019) already measures the TOTAL. Subtract the NFW
// contribution in v² and stay inside the calibrated part of the fit.
export function rotationComparison(radiusKpc) {
    if (!(radiusKpc >= 5 && radiusKpc <= 25)) return null;
    const on = vCirc(radiusKpc);
    const halo = darkMatterCircularSpeedKmSAtGalRadiusPc(radiusKpc * 1000);
    return { on, off: Math.sqrt(Math.max(0, on * on - halo * halo)) };
}

export const COMPARISON_GYR = 10;
export function mergerComparison(m31Stars) {
    const starsOnly = buildMergerTable({
        massMWMsun: MW_STARS, massM31Msun: m31Stars,
        frictionEta0PerGyr: 0, tableMaxGyr: COMPARISON_GYR,
    });
    return gyr => {
        if (!(gyr >= 0 && gyr <= COMPARISON_GYR)) return null;
        const t = gyr * 1e9 * SEC_YEAR;
        return { on: mergerSeparationKpcAt(t), off: mergerSeparationKpcAt(t, starsOnly) };
    };
}
