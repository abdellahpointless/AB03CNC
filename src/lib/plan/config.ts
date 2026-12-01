/**
 * The full-coverage planner's thresholds (the owner's brief, its planner.yaml): every number the new planner uses lives
 * here, shop-tunable through `plannerConfig(overrides)`. No other file of src/lib/plan or src/lib/verify holds a
 * threshold of its own.
 */

export interface PlannerConfig {
  /** Faces steeper than this (from horizontal) are finished by Z-level passes, flatter ones by parallel passes (30-65). */
  steepThresholdDeg: number;
  /** Overlap of the steep and shallow passes, in stepovers. */
  steepShallowOverlap: number;
  /** Cusp height targets (mm). */
  cuspFinishMm: number;
  cuspSemifinishMm: number;
  /** The most stock a finishing tool is left (mm). */
  finishStockUniformMm: number;
  /** Residual material thinner than this is no residual (mm). */
  ignoreResidualBelowMm: number;
  /** Roughing engagement per material family. */
  adaptive: Record<'al' | 'steel' | 'hardened' | 'plastic', { axialXD?: number; radialPct: number }>;
  taperMatchTolDeg: number;
  directionClusterTolDeg: number;
  /** A setup more is only suggested when it reaches this much more (the larger of the two). */
  setupAddMinGain: { mm3: number; pctPartVolume: number };
  jawClearanceZMm: number;
  jawClearanceXyMm: number;
  minGripMm: { hardJaw: number; softJaw: number; makroGrip: number; dovetail: number };
  profileOverlapMm: number;
  tab: { widthMm: number; thicknessMm: number };
  specialToolClearanceMm: number;
  edgeBreak: { enabled: boolean; sizeMm: number; maxDihedralDeg: number };
  engravingCluster: { minCount: number; maxDepthMm: number; maxWidthMm: number };
  /** Simulation grids (mm): planning, and the verification the gates use. */
  voxelMm: { planning: number; verify: number };
  holderDefault: { diaMm: number; gaugeMm: number };
  /**
   * The gates (owner, 2026-12-01, A082): a cut into the part deeper than this blocks the program; a shallower one is
   * reported. The brief's 0.001 mm³ is below what the simulation can see.
   */
  gougeBlockMm: number;
  /** A tool may go this far under the part's bottom (a drill: its tip apart): the shop's 1 mm over a parallel (H7). */
  breakthroughMm: number;
}

export const PLANNER_DEFAULTS: PlannerConfig = {
  steepThresholdDeg: 45,
  steepShallowOverlap: 2,
  cuspFinishMm: 0.005,
  cuspSemifinishMm: 0.03,
  finishStockUniformMm: 0.3,
  ignoreResidualBelowMm: 0.02,
  adaptive: { al: { axialXD: 1.5, radialPct: 30 }, steel: { radialPct: 20 }, hardened: { radialPct: 5 }, plastic: { axialXD: 1.5, radialPct: 30 } },
  taperMatchTolDeg: 0.05,
  directionClusterTolDeg: 0.5,
  setupAddMinGain: { mm3: 30, pctPartVolume: 0.3 },
  jawClearanceZMm: 1,
  jawClearanceXyMm: 1,
  minGripMm: { hardJaw: 4, softJaw: 6, makroGrip: 3, dovetail: 1.5 },
  profileOverlapMm: 0.2,
  tab: { widthMm: 4, thicknessMm: 0.8 },
  specialToolClearanceMm: 0.25,
  edgeBreak: { enabled: false, sizeMm: 0.3, maxDihedralDeg: 135 },
  engravingCluster: { minCount: 5, maxDepthMm: 1, maxWidthMm: 2 },
  voxelMm: { planning: 0.3, verify: 0.08 },
  holderDefault: { diaMm: 40, gaugeMm: 25 },
  gougeBlockMm: 0.02,
  breakthroughMm: 1,
};

type Partial2<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };

/** The defaults with a shop's own values over them (one level deep, as the settings store them). */
export function plannerConfig(overrides: Partial2<PlannerConfig> = {}): PlannerConfig {
  const out = { ...PLANNER_DEFAULTS } as PlannerConfig;
  for (const k of Object.keys(overrides) as (keyof PlannerConfig)[]) {
    const v = overrides[k];
    if (v === undefined) continue;
    const base = PLANNER_DEFAULTS[k];
    (out as unknown as Record<string, unknown>)[k] = base && typeof base === 'object' && !Array.isArray(base) ? { ...base, ...(v as object) } : v;
  }
  if (!(out.steepThresholdDeg >= 30 && out.steepThresholdDeg <= 65)) throw new Error('steepThresholdDeg must be 30-65');
  if (!(out.gougeBlockMm > 0 && out.voxelMm.verify > 0 && out.voxelMm.planning >= out.voxelMm.verify)) throw new Error('bad gate or grid size');
  return out;
}
