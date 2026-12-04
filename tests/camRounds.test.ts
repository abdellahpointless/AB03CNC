import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, modelShapes, type CamInput } from '../src/lib/cam/program';
import { haasTools } from '../src/lib/defaultTools';
import { bounds } from '../src/lib/cam/geom';
import { roundingRadius, roundTip } from '../src/lib/stockSim';
import type { Tool } from '../src/types';

/*
 * H5: rounded top edges by a corner-rounding mill (the shop's UDM), as the shop's programs run it (SCHL-RADIUS): its
 * code's Ø is the body, its tip the body less twice the radius; one pass the tip's radius off the wall, the tip the
 * radius under the edge's top. Test parts: tools/test-part/make_round_parts.py.
 */

const input = async (name: string, material: string, extra: Tool[] = []): Promise<CamInput> => {
  const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
  const b = bounds(tris);
  const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 8.5 : 4)) as [number, number, number];
  return { material, tools: [...haasTools, ...extra], brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw };
};
const plan = async (name: string, material: string, extra: Tool[] = [], edits: Partial<CamInput> = {}) => camProgram({ ...(await input(name, material, extra)), ...edits });
const rounding = (r: Awaited<ReturnType<typeof plan>>) => r.setups.flatMap((s) => s.ops.filter((o) => o.purpose === 'round'));
const R2: Tool = { id: 'r2', number: 98, category: 'fraise rayon', description: 'Fraise rayon R2', diameter: 10, length: 30 };

describe('the corner-rounding cutter in the simulation', () => {
  it('reads the shop code: the body Ø and the radius', () => {
    expect(roundTip('12MM VIERTELKREISFRAESER/30MM LANG / UDM_12.00_030_R03_KS')).toEqual({ round: 3, d: 12 });
    expect(roundTip('RADIENFRAESER R2 D10/30MM LANG / UDM_10.00_030_R02_KS')).toEqual({ round: 2, d: 10 });
    expect(roundTip('SF_08.00_044_000_KS')).toBeNull();
  });
  it('is the tip (the body less twice the radius) up a concave quarter circle to the body', () => {
    expect(roundingRadius(-0.1, 6, 3)).toBe(-1);
    expect(roundingRadius(0, 6, 3)).toBeCloseTo(3, 9);
    expect(roundingRadius(3, 6, 3)).toBeCloseTo(6, 9);
    expect(roundingRadius(10, 6, 3)).toBe(6);
    // Concave: at half the radius up, more than half way out (6 - √(9 - 2.25) = 3.40).
    expect(roundingRadius(1.5, 6, 3)).toBeCloseTo(6 - Math.sqrt(6.75), 9);
  });
});

describe('rounded edges cut by a corner-rounding mill (H5)', () => {
  it('a block rounded R3 all round its top: the shop\'s Ø12 R3, its tip 3 under the top and 3 off the wall, nothing cut into the part', async () => {
    const r = await plan('rnd-top-r3', 'POM');
    const [op] = rounding(r);
    expect(op.tool.code).toMatch(/^UDM_12\.00_030_R03/);
    expect(op.name).toBe('SCHL-RADIUS_R3');
    // Its plunge to the tip's depth, where it starts: the middle of a long side (the block 36 wide: 18 + 3 off it).
    expect(op.lines.find((l) => /^G01 Z/.test(l))).toBe('G01 Z-3. F' + op.cut.fz + '.');
    expect(op.lines[0]).toMatch(/^G00 G90 X0\. Y21\. /);
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
    expect(r.check.collisions).toBe(0);
    // Its facets are the mill's: no graver, no note of a 3D surface left in steps.
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.name === 'FASE')).toBe(false);
    expect(r.notes.some((n) => n.key === 'surface')).toBe(false);
    expect(r.notes.some((n) => n.key === 'roundLeft')).toBe(false);
    // After the walls, before the chamfers (the shop's order).
    const names = r.setups[0].ops.map((o) => o.purpose);
    expect(names.indexOf('round')).toBeGreaterThan(names.indexOf('rough'));
  }, 240_000);
  it('aluminium, no corner-rounding mill for it: one asked for (Ø12 R3), the end mills\' levels as before', async () => {
    const r = await plan('rnd-top-r3', 'ALU');
    expect(rounding(r)).toEqual([]);
    expect(r.missing.find((m) => m.category === 'fraise rayon')).toMatchObject({ diameter: 12, why: { key: 'round', r: 3 } });
    // Left sharp till one is added, and said so (50 x 36 block, R4 corners: 2 x (42 + 28) = 140 mm of edge, 1.93 mm2 a mm).
    expect(r.notes.find((n) => n.key === 'roundLeft')?.mm3).toBeGreaterThan(200);
    // Its facets are a round's, not a chamfer: no graver round them (hunt R2B-7).
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.name === 'FASE')).toBe(false);
  }, 240_000);
  it('aluminium with the app\'s auto stock (+4, +4, +7): the edges left sharp on purpose, no side clamping steps them off (two did: hunt R3A)', async () => {
    const r = await plan('rnd-top-r3', 'ALU', [], { raw: [54, 40, 27] });
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    expect(r.notes.some((n) => n.key === 'roundLeft')).toBe(true);
  }, 240_000);
  it('a pocket\'s rim rounded R2: asked for when no R2 mill, made inside the pocket with one in the machine', async () => {
    const none = await plan('rnd-pocket-rim-r2', 'POM');
    expect(rounding(none)).toEqual([]);
    expect(none.setups.flatMap((s) => s.ops).some((o) => o.name === 'FASE')).toBe(false);
    expect(none.missing.find((m) => m.category === 'fraise rayon')?.diameter).toBe(10);
    const r = await plan('rnd-pocket-rim-r2', 'POM', [R2]);
    const [op] = rounding(r);
    expect(op.tool.code).toMatch(/^UDM_10\.00_030_R02/);
    expect(op.lines.find((l) => /^G01 Z/.test(l))).toMatch(/^G01 Z-2\. /);
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
  }, 240_000);
  it("a pocket ignored: its rim is not rounded either (the mill plunged 2 mm into its solid stock: hunt R2B-2)", async () => {
    const shapes = modelShapes(await input('rnd-pocket-rim-r2', 'POM', [R2]))!;
    const pocket = shapes.findIndex((s) => s.kind === 'pocket');
    expect(pocket).toBeGreaterThanOrEqual(0);
    // Its rim listed as a rounded edge of its own, as an outline's is (hunt R2B-9).
    expect(shapes.filter((s) => s.kind === 'round')).toMatchObject([{ r: 2, count: 4 }]);
    const r = await plan('rnd-pocket-rim-r2', 'POM', [R2], { ignoreShapes: [pocket] });
    expect(rounding(r)).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(r.notes.some((n) => n.key === 'roundLeft')).toBe(false);
  }, 240_000);

  it('a loop rounded on two of its four edges only: the mill along those two, never round the sharp ones (A054)', async () => {
    const r = await plan('rnd-partial-r2', 'POM', [R2]);
    // You (2026-11-30): the corner-radius mill in the first clamping, no ball, no clamping more.
    expect(rounding(r).map((o) => r.setups.findIndex((s) => s.ops.includes(o)))).toEqual([0]);
    expect(r.setups.length).toBe(2);
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.tool.type === 'KF')).toBe(false);
    // Nothing the model keeps is cut (the sharp edges stay sharp: hunt R2B-5), and nothing is left.
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.notes.some((n) => n.key === 'roundLeft')).toBe(false);
  }, 240_000);

  it('the same without a corner-radius mill of its radius: asked for; in aluminium left sharp and said so (no clamping more)', async () => {
    const r = await plan('rnd-partial-r2', 'ALU');
    expect(rounding(r)).toEqual([]);
    expect(r.setups.length).toBe(2);
    expect(r.missing.some((m) => m.category === 'fraise rayon')).toBe(true);
    // Left sharp, and said so on the shape (hunt R2B-5: the check is blind to it): 2 edges of 40 mm, R2 (0.86 mm2 each).
    const round = modelShapes(await input('rnd-partial-r2', 'ALU'))!.findIndex((s) => s.kind === 'round');
    const note = r.notes.find((n) => n.key === 'roundLeft');
    expect(note).toMatchObject({ i: round, shape: 'round' });
    expect(note!.mm3).toBeGreaterThan(55);
    expect(note!.mm3).toBeLessThan(85);
  }, 240_000);

  // You (2026-12-04): the edge on the part's top by the corner-rounding mill; the one too deep for it alerted, never touched.
  it("a flange's rounded edge a box standing across it breaks: never the graver's; the box's top by the R2 mill, the flange's left and said so", async () => {
    const graver = (r: Awaited<ReturnType<typeof plan>>) => r.setups.flatMap((s) => s.ops).filter((o) => o.tool.type === 'ST');
    // No chamfer drawn: the graver ran round the flange's rounded corners (its R4 blends) when no mill was there.
    expect(graver(await plan('rnd-flange-box-r2', 'ALU'))).toEqual([]);
    const r = await plan('rnd-flange-box-r2', 'ALU', [R2]);
    const ops = rounding(r);
    expect(ops.length).toBe(1);
    expect(ops[0].lines.find((l) => /^G01 Z/.test(l))).toMatch(/^G01 Z-2\. /);
    expect(graver(r)).toEqual([]);
    // The flange's, 30 under the top: past the 30 mm mill, left sharp, named, a longer one asked for.
    expect(r.notes.some((n) => n.key === 'roundLeft')).toBe(true);
    expect(r.missing.find((m) => m.category === 'fraise rayon')?.minLength).toBeGreaterThan(30);
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
  }, 240_000);
});

describe('a through hole drilled short over a parallel (hunt R2B-10)', () => {
  it('moved to OP20, where it ends over a parallel: named on its shape with what is left, not only counted', async () => {
    const all = modelShapes(await input('rnd-top-r3', 'POM'))!;
    const hole = all.findIndex((s) => s.kind === 'hole' && s.through);
    const base = await plan('rnd-top-r3', 'POM');
    expect(base.notes.some((n) => n.key === 'holeShortAt' || n.key === 'holeShort')).toBe(false);
    const r = await plan('rnd-top-r3', 'POM', [], { moveShapes: [{ i: hole, to: 'Z-' }] });
    const note = r.notes.find((n) => n.key === 'holeShortAt');
    expect(note).toMatchObject({ i: hole, shape: 'hole' });
    expect(note!.mm3).toBeGreaterThan(5);
    expect(r.notes.some((n) => n.key === 'holeShort')).toBe(false);
  }, 240_000);
});
