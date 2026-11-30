import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cutsInto, depthIn, heightField, liftClear, MIN_INTO } from '../src/lib/cam/depthCheck';
import { IDENTITY } from '../src/lib/orient';
import { stepMesh } from '../src/lib/step';
import { camProgram } from '../src/lib/cam/program';
import { layouts } from '../src/lib/cam/layouts';
import { haasTools } from '../src/lib/defaultTools';
import type { CamTool } from '../src/lib/cam/tools';

/*
 * You (2026-11-30, A061): no cut into what the part keeps. The exact check (every feed point against the model's top
 * surface, the tool's own shape) and the lift that keeps a tool clear of it.
 */

/** A box's 12 triangles (x0..x1, y0..y1, z0..z1). */
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number[] => {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return f.flatMap((t) => t.flatMap((i) => v[i]));
};
const mill = (d: number): CamTool => ({ type: 'SF', diameter: d, length: 40, code: `SF_${d}` }) as CamTool;

describe('the exact depth check', () => {
  // A block 20 x 20, its top at Z0.
  const f = heightField(box(-10, -10, -10, 10, 10, 0), IDENTITY, [0, 0, 0]);
  const flat = () => 4;

  it('measures a tool in the model by the lesser of how far down and how far in', () => {
    // Over the block, 2 mm down: 2 mm in.
    expect(depthIn(f, flat, 4, 0, 0, -2)).toBeCloseTo(2 - 0.035, 2);
    // Beside it, its edge on the wall: clear.
    expect(depthIn(f, flat, 4, 14, 0, -2)).toBe(0);
    // Its edge 0.3 mm over the wall, 5 mm down: 0.3 in (not 5).
    const graze = depthIn(f, flat, 4, 13.7, 0, -5);
    expect(graze).toBeGreaterThan(0.15);
    expect(graze).toBeLessThan(0.3);
    // Over the top: clear.
    expect(depthIn(f, flat, 4, 0, 0, 0.5)).toBe(0);
  });

  it('lifts a feed move that would go into the model clear of it, and keeps one that does not', () => {
    const into = ['G00 X-20. Y0.', 'G00 Z-2.', 'G01 X20. F500.'];
    const lifted = liftClear(into, f, mill(8))!;
    expect(lifted).not.toBeNull();
    const zs = lifted.slice(2).map((l) => Number(/Z(-?[\d.]+)/.exec(l)?.[1] ?? NaN)).filter(Number.isFinite);
    // Over the block it rides on its top (just over Z0); the feed kept on the first line.
    expect(Math.max(...zs)).toBeGreaterThan(-0.05);
    expect(lifted[2]).toMatch(/F500\./);
    expect(liftClear(['G00 X-20. Y0.', 'G00 Z-2.', 'G01 X-20. Y20. F500.'], f, mill(8))).toBeNull();
  });

  it('drills a hole of a cycle only as deep as the drill clears; the next one back to its own depth', () => {
    const drill = { type: 'SB', diameter: 5, length: 55, code: 'SB_5' } as CamTool;
    const lines = ['G00 X-30. Y0.', 'G00 Z2.', 'G98 G81 X-30. Y0. Z-5. R1. F300.', 'X0. Y0.', 'X-30. Y5.', 'G80'];
    const out = liftClear(lines, f, drill)!;
    expect(out[2]).toBe(lines[2]);
    // Its point stops at the block's top (within the model's facets).
    expect(Number(/Z(-?[\d.]+)/.exec(out[3])![1])).toBeGreaterThan(-0.15);
    expect(out[4]).toBe('X-30. Y5. Z-5.');
  });
});

describe('a plan never cuts into the part', () => {
  it('lifts the mills clear of a tilted hole’s overhanging rim (0.2 mm in before): nothing in, what is left named', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-tilted-holes.step')));
    const ls = layouts(tris);
    const l = ls[Math.max(0, ls.findIndex((x) => x.fits))];
    const raw = l.size.map((v, k) => Math.round((v + [4, 4, 7][k]) * 10) / 10) as [number, number, number];
    const r = camProgram({ tris, faces, material: 'POM', tools: haasTools, brand: 'HAAS', raw, orient: { side: l.side, spin: l.spin } });
    expect(cutsInto(tris, r.setups).filter((c) => c.depth > MIN_INTO)).toEqual([]);
    expect(r.notes.some((n) => n.key === 'cutInto')).toBe(false);
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
    expect(r.notes.some((n) => n.key === 'shapeNoReach')).toBe(true);
  }, 600_000);
});
