import { describe, expect, it } from 'vitest';
import { PLANNER_DEFAULTS, plannerConfig } from '../src/lib/plan/config';

describe('full-coverage planner config', () => {
  it('has the brief’s defaults', () => {
    expect(PLANNER_DEFAULTS.steepThresholdDeg).toBe(45);
    expect(PLANNER_DEFAULTS.voxelMm).toEqual({ planning: 0.3, verify: 0.08 });
    expect(PLANNER_DEFAULTS.jawClearanceZMm).toBe(1);
    expect(PLANNER_DEFAULTS.gougeBlockMm).toBe(0.02);
  });

  it('takes a shop’s values over them, one level deep, and keeps the rest', () => {
    const c = plannerConfig({ steepThresholdDeg: 60, minGripMm: { hardJaw: 5 } });
    expect(c.steepThresholdDeg).toBe(60);
    expect(c.minGripMm).toEqual({ hardJaw: 5, softJaw: 6, makroGrip: 3, dovetail: 1.5 });
    expect(PLANNER_DEFAULTS.minGripMm.hardJaw).toBe(4);
  });

  it('refuses values out of range', () => {
    expect(() => plannerConfig({ steepThresholdDeg: 80 })).toThrow();
    expect(() => plannerConfig({ gougeBlockMm: 0 })).toThrow();
    expect(() => plannerConfig({ voxelMm: { planning: 0.05 } })).toThrow();
  });
});
