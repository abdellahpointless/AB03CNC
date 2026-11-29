import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, forgetPlans } from '../src/lib/cam/program';
import { memoStats } from '../src/lib/cam/clear';
import { haasTools } from '../src/lib/defaultTools';
import { bounds } from '../src/lib/cam/geom';
import { carve, rememberCarves, type SimInput } from '../src/lib/stockSim';

// A make again with one clamping changed reuses what the clampings before it planned and cut (the worker keeps it): the
// program and its check must be exactly those of a make from nothing.
afterAll(() => rememberCarves(false));

describe('a make again reuses the clampings before the one changed', () => {
  it('the last clamping turned: the same program and check as a cold make, and the first clamping not planned again', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-pocket-hole.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => Math.ceil(b.max[k] - b.min[k]) + (k === 2 ? 7 : 4)) as [number, number, number];
    const base = { material: 'ALU', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw };
    forgetPlans();
    rememberCarves(true);
    const made = camProgram(base);
    const turns = made.setups.map((_, i) => (i === made.setups.length - 1 ? { quarter: 1 as const } : null));
    const was = { ...memoStats };
    const warm = camProgram({ ...base, turns });
    // Every pocket ring of the clampings before the turned one came back from the first make.
    expect(memoStats.hits - was.hits).toBeGreaterThan(0);
    forgetPlans();
    rememberCarves(true);
    const cold = camProgram({ ...base, turns });
    expect(warm.code).toBe(cold.code);
    expect(warm.check).toEqual(cold.check);
    expect(warm.notes).toEqual(cold.notes);
  }, 300_000);

  it('the simulation resumed where a clamping begins gives the grid a full run gives', () => {
    const I: SimInput['setups'][number]['orient'] = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const line = (setup: number, y: number, z: number) => ({ setup, tool: 1, points: [[-20, y, z], [20, y, z]] as [number, number, number][] });
    const input = (second: number): SimInput => ({
      moves: [line(0, -5, -1), line(0, 0, -2), line(1, second, -3), line(1, 4, -1)],
      setups: [{ orient: I, offset: [0, 0, 0] }, { orient: I, offset: [0, 0, 0] }],
      part: { min: [-20, -10, -10], max: [20, 10, 0] },
      tools: [{ tool: 1, radius: 2, slope: null }],
      maxVoxels: 40_000,
    });
    rememberCarves(true);
    carve(input(3));
    const resumed = carve(input(-6));
    rememberCarves(false);
    const full = carve(input(-6));
    expect(Array.from(resumed.removed)).toEqual(Array.from(full.removed));
    expect(Array.from(resumed.share)).toEqual(Array.from(full.share));
  });
});
