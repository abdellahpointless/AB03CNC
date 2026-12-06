import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, editProgram, gougeOf, unreachedChamfers, type CamInput } from '../src/lib/cam/program';
import { haasTools } from '../src/lib/defaultTools';
import { catalog } from '../src/lib/cam/tools';
import { bounds } from '../src/lib/cam/geom';
import { feedPoints } from '../src/lib/cam/depthCheck';
import { opParts } from '../src/lib/cam/opParts';
import { heightPart, plateWithHoles } from './heightPart';
import { analyseProgram, DEFAULT_JAW_HEIGHT } from '../src/lib/setups';
import { parseToolpath, speedsFor } from '../src/lib/toolpath';
import { buildInput, carve, KEPT } from '../src/lib/stockSim';
import { voxelize } from '../src/lib/modelCompare';

/*
 * The planner rules of 2026-11-30 (A053-A056) on their test parts (tools/test-part/make_rule_parts.py): an open arc drilled
 * before the pocket is milled, a tooth the top side mills down to and no further, a rounded edge made by the corner-radius mill
 * in the clamping before (no clamping more for it), lettering engraved by the graver, typed text engraved where it was put.
 * And (2026-12-01) a wall with square corners turned to the tool in a clamping of its own, the others leaving it its slot.
 */

const plan = async (name: string, edits: Partial<CamInput> = {}) => {
  const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
  const b = bounds(tris);
  const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
  return camProgram({ material: 'POM', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw, ...edits });
};
/** The stock left beside the model (mm³): kept by the simulation, not the model's, touching it; laid by the program's own pose. */
const leftBeside = async (name: string, r: Awaited<ReturnType<typeof plan>>) => {
  const { tris } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
  const tp = parseToolpath(r.code, speedsFor('HAAS'));
  const g = carve({ ...buildInput(tp, analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT }))!, maxVoxels: 4_000_000, surfaceMoves: false, dropLoose: false });
  const occ = voxelize(tris, r.pose!.R, r.pose!.t, g);
  const [nx, ny] = g.n;
  let n = 0;
  for (let v = 0; v < occ.length; v++) {
    if (g.removed[v] !== KEPT || occ[v]) continue;
    const [i, j, k] = [v % nx, Math.floor(v / nx) % ny, Math.floor(v / (nx * ny))];
    if ([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, c]) => occ[(k + c) * nx * ny + (j + b) * nx + (i + a)])) n++;
  }
  return n * g.step[0] * g.step[1] * g.step[2];
};
const sound = (r: Awaited<ReturnType<typeof plan>>) => {
  expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  expect(r.check.collisions).toBe(0);
  expect(gougeOf(r.check)).toBe(0);
};

describe('planner rules (you, 2026-11-30)', () => {
  it('drills the open arc (Ø12, 276°) before the pocket is milled, with the largest drill under its Ø', async () => {
    const r = await plan('rule-keyhole');
    sound(r);
    const ops = r.setups[0].ops;
    const drill = ops.findIndex((o) => o.purpose === 'drill');
    expect(drill).toBeGreaterThanOrEqual(0);
    expect(ops[drill].tool.diameter).toBeLessThan(12);
    expect(ops[drill].tool.diameter).toBeGreaterThanOrEqual(7.2);
    // The mill that finishes the arc comes after the drill.
    expect(ops.findIndex((o) => o.purpose === 'rest')).toBeGreaterThan(drill);
  }, 600_000);

  it('mills round a tooth from its top only down to the tooth; the turned-over clamping takes what is under it', async () => {
    const r = await plan('rule-tooth');
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    // The top side's cuts in the slot (round the tooth) stop at its underside, 3 mm down: nothing deeper there.
    const slot = r.setups[0].ops.filter((o) => o.purpose === 'rest' || o.purpose === 'rough').filter((o) => o.tool.diameter < 6);
    const zs = slot.flatMap((o) => o.lines.map((l) => /^G0?1 .*Z(-?[\d.]+)/.exec(l)).filter(Boolean).map((m) => Number(m![1])));
    expect(zs.length).toBeGreaterThan(0);
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(-3.001);
  }, 600_000);

  it('drills a tooth’s Ø1 reliefs first and stops at the tooth when a flange is under it; a side clamping takes its shadow', async () => {
    const r = await plan('rule-tooth-flange', { material: 'ALU' });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    const ops = r.setups[0].ops;
    // The tooth (centred: X-6..-4, Y8..9.5) 7 to 11 mm under the top; its shadow down to the flange, 22 under it.
    const under = (o: (typeof ops)[number]) => {
      let deep = Infinity;
      feedPoints(o.lines, (x, y, z) => {
        if (x > -8.5 && x < -1.5 && y > 7.9 && y < 11.5) deep = Math.min(deep, z);
      });
      return deep;
    };
    // Both reliefs drilled Ø1 to the tooth's underside, pecking as the shop does in aluminium, before any small mill.
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 1);
    expect(drill).toBeGreaterThanOrEqual(0);
    expect(r.code.match(/G83 Z-11\. R[\d.]+ Q\.3 /g)).toHaveLength(2);
    const small = ops.filter((o) => (o.tool.type === 'SF' || o.tool.type === 'SFH') && o.tool.diameter < 6);
    expect(small.length).toBeGreaterThan(0);
    expect(ops.indexOf(small[0])).toBeGreaterThan(drill);
    // Clamping 1's small mills stop at the tooth: none beside its shadow under it (they ran down to the flange).
    for (const o of small) expect(under(o)).toBeGreaterThanOrEqual(-11.05);
    // The shadow is a later clamping's, one turned a quarter (from below the flange covers it).
    expect(r.setups.slice(1).some((s) => !['Z+', 'Z-'].includes(s.side))).toBe(true);
  }, 600_000);

  it('rounds an R5 top edge with the corner-radius mill from the top: no clamping more for it (A054)', async () => {
    const udm = { id: 'r5', number: 95, category: 'fraise rayon' as const, description: 'Fraise rayon R5', diameter: 16, length: 30 };
    const r = await plan('rule-edge-r5', { tools: [...haasTools, udm] });
    sound(r);
    expect(r.setups.length).toBe(2);
    expect(r.setups[0].ops.some((o) => o.purpose === 'round' && o.tool.type === 'UDM')).toBe(true);
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.tool.type === 'KF')).toBe(false);
    expect(r.notes.some((n) => n.key === 'shapeLeft' || n.key === 'roundLeft')).toBe(false);
    // None of that radius: asked for, left sharp and named meanwhile, never the ball end mill (you, 2026-12-02: the
    // corner-rounding tool for an arc facing up, the ball only for very hard shapes; before, plastics got the ball).
    const without = await plan('rule-edge-r5');
    expect(without.setups.length).toBe(2);
    expect(without.missing.some((m) => m.category === 'fraise rayon')).toBe(true);
    expect(without.setups.flatMap((s) => s.ops).some((o) => o.tool.type === 'KF')).toBe(false);
    expect(without.notes.some((n) => n.key === 'roundLeft')).toBe(true);
    // In aluminium (no ball, A049): left sharp and named on its shape, still no clamping more.
    const alu = await plan('rule-edge-r5', { material: 'ALU' });
    expect(alu.setups.length).toBe(2);
    expect(alu.missing.some((m) => m.category === 'fraise rayon')).toBe(true);
    expect(alu.notes.some((n) => n.key === 'roundLeft')).toBe(true);
  }, 600_000);

  it('grips the turned-over part by its full faces over the rounded edge, not 3 mm of the round (A059)', async () => {
    const r = await plan('rule-edge-r5');
    const second = r.setups[1];
    // The part 20 high: the jaws deep on its faces (it stood 17 mm over them, held by the round), the size the full 30.
    expect(second.grip).toBeGreaterThanOrEqual(10);
    expect(second.notes.join(' ')).toMatch(/ 30 IN Y/);
    expect(second.physics.ok).toBe(true);
  }, 600_000);

  it('rests a later clamping on a step picked on the part, on the parallels asked for when they hold it (A063)', async () => {
    // The T-stem's second clamping on its shoulder 6 mm under Z0: 42 mm parallels hold it, written the engineers' way.
    const ok = await plan('step-t-stem', { steps: [null, 6], stepCales: [null, 42] });
    expect(ok.setups[1].notes.join(' ')).toMatch(/42 MM UNTERLAGE IN EP 6 MM/);
    expect(ok.notes.some((n) => n.key === 'stepRefused')).toBe(false);
    // 30 mm ones would leave its body under the vise's floor: refused and said so, the step kept on CAM AI's parallels.
    const no = await plan('step-t-stem', { steps: [null, 6], stepCales: [null, 30] });
    expect(no.notes).toContainEqual(expect.objectContaining({ key: 'stepCaleRefused', setup: 2, cale: 30, d: 6 }));
    expect(no.setups[1].notes.join(' ')).toMatch(/4\d MM UNTERLAGE IN EP 6 MM/);
  }, 600_000);

  it('rests a later clamping by a flange wider only at its ends when that face is picked: turned a quarter, parallels each end (A064)', async () => {
    // A plate 60 x 20 x 6 with a body 30 x 20 standing 20 on it across its whole width: turned over, the plate is a
    // flange 15 mm past the body at each end in X only (a seal cage's, its teeth along the long sides).
    const tris = heightPart(Array.from({ length: 20 }, () => Array.from({ length: 60 }, (_, i) => (i >= 15 && i < 45 ? 26 : 6))));
    const base = { tris, material: 'ALU', tools: haasTools, brand: 'HAAS', raw: [64, 24, 33] as [number, number, number], orient: { side: 'Z+', spin: false } };
    const picked = camProgram({ ...base, steps: [null, 6] });
    expect(picked.notes.some((n) => n.key === 'stepRefused')).toBe(false);
    const second = picked.setups[1].notes.join(' ');
    expect(second).toMatch(/MM UNTERLAGE IN EP 6 MM/);
    expect(second).toMatch(/90 GRAD UM Z/);
    expect(picked.check.collisions).toBe(0);
    expect(gougeOf(picked.check)).toBe(0);
    // Not picked, CAM AI's own hold is as before: no step only an end has.
    expect(camProgram(base).setups[1].notes.join(' ')).not.toMatch(/IN EP 6 MM/);
  }, 600_000);

  it('turns a wall with square corners to the tool in a clamping of its own, which takes the slot; the others leave it; Ø3.6 drilled Ø3.5', async () => {
    // A slot 16 wide, 4 deep, through the height, its back corners square: no end mill from above or below makes them.
    const r = await plan('rule-side-slot', { material: 'ALU' });
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-', 'Y-']);
    expect(r.notes.some((n) => n.key === 'sideForCorners')).toBe(true);
    // The top's outline mill and the hole only: no rest mill chases the slot's corners down from above or below, the
    // side clamping takes the slot down to its wall.
    for (const s of r.setups.slice(0, 2)) for (const o of s.ops) expect(['face', 'rough', 'centre', 'drill']).toContain(o.purpose);
    expect(r.setups[2].ops.some((o) => o.purpose === 'rough' || o.purpose === 'rest')).toBe(true);
    // The Ø3.6 hole drilled with the Ø3.5 (0.1 under, 2 mm and up), not milled.
    expect(r.setups[0].ops.some((o) => o.purpose === 'drill' && o.tool.diameter === 3.5)).toBe(true);
    // Two clampings asked for: two, and the slot's corners are theirs (as round as their smallest mill), slower.
    const two = await plan('rule-side-slot', { material: 'ALU', setupCount: 2 });
    expect(two.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    expect(two.notes.some((n) => n.key === 'sideForCorners')).toBe(false);
    expect(r.check.minutes).toBeLessThan(two.check.minutes);
  }, 600_000);

  it('turns a single sharp inside corner to the tool in a clamping of its own; a closed pocket’s corners, none reaches (you, 2026-12-02)', async () => {
    // A step 14 x 12, 8 deep at the X+ Y+ corner (its inside corner at X 26, Y 18) and a closed pocket 10 x 8, 4 deep.
    const r = await plan('rule-corner-notch');
    sound(r);
    const sides = r.setups.map((s) => s.side);
    expect(sides.slice(0, 2)).toEqual(['Z+', 'Z-']);
    expect(sides).toHaveLength(3);
    expect(['X+', 'Y+']).toContain(sides[2]);
    expect(r.notes.some((n) => n.key === 'sideForCorners')).toBe(true);
    // That clamping's mill reaches into the corner: 0.3 mm off both walls, halfway up the step (the top's mills leave
    // their radius there, 4 mm and more).
    const s = r.setups[2];
    const { tris } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-corner-notch.step')));
    const b = bounds(tris);
    const at = (p: number[]) => [0, 1, 2].map((k) => s.R[k * 3] * (p[0] - (b.min[0] + b.max[0]) / 2) + s.R[k * 3 + 1] * (p[1] - (b.min[1] + b.max[1]) / 2) + s.R[k * 3 + 2] * (p[2] - (b.min[2] + b.max[2]) / 2) + s.t[k]);
    const c = at([26.3, 18.3, 11]);
    let reached = false;
    for (const o of s.ops.filter((x) => ['rough', 'rest', 'finish'].includes(x.purpose)))
      feedPoints(o.lines, (x, y, z) => {
        if (Math.hypot(x - c[0], y - c[1]) <= o.tool.diameter / 2 && z <= c[2] + 0.01) reached = true;
      });
    expect(reached).toBe(true);
  }, 600_000);

  it('never finishes the outline’s arcs again with a ball end mill in a clamping they lie flat in (you, 2026-12-02)', async () => {
    // Four upright edges rounded R4 (made by clamping 1's contour) and a slot in the Y- face whose square corners take a Y-
    // clamping: there the arcs lie flat, facing up; no ball end mill runs over them (a Ø10 did: 233 lines, twice the time).
    const r = await plan('rule-round-slot');
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-', 'Y-']);
    for (const s of r.setups) for (const o of s.ops) expect(o.tool.type, `${s.side} ${o.purpose}`).not.toBe('KF');
  }, 600_000);

  it('leaves a square-ended keyway to the top when the end’s clamping reaches its end deeper: that one only squares its corners', async () => {
    // feat-open-slots: a keyway 6 wide, 5 deep, 20 long open at the X+ end, its far end square (centred: X 10..30, Y 6..12).
    const r = await plan('feat-open-slots');
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-', 'X+']);
    expect(r.notes.some((n) => n.key === 'sideForCorners')).toBe(true);
    // The top mills the keyway down to its floor (5 deep from it, 20 along it from the end).
    let floor = Infinity;
    for (const o of r.setups[0].ops.filter((x) => x.purpose === 'rest' || x.purpose === 'rough'))
      feedPoints(o.lines, (x, y, z) => {
        if (x > 12 && x < 28 && y > 7 && y < 11) floor = Math.min(floor, z);
      });
    expect(floor).toBeLessThanOrEqual(-4.9);
  }, 600_000);

  it('follows a drawn R1.4 arc in the turned-over clamping with a mill of its radius: a bigger one leaves stock along it (you, 2026-12-01)', async () => {
    // A half hole R1.4 in the Y+ face at the bottom, 5 high, round X 20, Y 30 (its bottom at Y 28.6): a Ø3 stops 0.4 short of it.
    const r = await plan('rule-notch-arc', { material: 'ALU' });
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    const s = r.setups[1];
    const { tris } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-notch-arc.step')));
    const b = bounds(tris);
    // The model's points in the clamping's frame (the planner's model is the STEP less its centre).
    const at = (p: number[]) => [0, 1, 2].map((k) => s.R[k * 3] * (p[0] - (b.min[0] + b.max[0]) / 2) + s.R[k * 3 + 1] * (p[1] - (b.min[1] + b.max[1]) / 2) + s.R[k * 3 + 2] * (p[2] - (b.min[2] + b.max[2]) / 2) + s.t[k]);
    {
      const apex = at([20, 28.6, 2.5]);
      // How close the edge of a mill comes to the arc's apex, over the notch's height.
      let gap = Infinity;
      for (const o of s.ops.filter((x) => ['outline', 'rough', 'rest', 'finish'].includes(x.purpose)))
        feedPoints(o.lines, (x, py, z) => {
          if (z < apex[2] + 2.5 && z > apex[2] - 2.5) gap = Math.min(gap, Math.hypot(x - apex[0], py - apex[1]) - o.tool.diameter / 2);
        });
      expect(gap).toBeLessThan(0.05);
    }
  }, 600_000);

  it('mills a notch open at the free end below the turned-over clamping\'s jaw tops, from its own side (CUST-D, 2026-12-02)', async () => {
    // In the bottom: 8 wide, 3 deep, open at X+, its other end round R4 (centre X 33, Y 15). The jaws stand higher than its
    // floor, out of its way: its mill comes in from the free end to the floor, nothing left (no ring there before: left half deep).
    const r = await plan('rule-end-notch', { material: 'ALU' });
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    expect(r.check.pieces.filter((p) => p.kind === 'left' && p.mm3 > 2)).toEqual([]);
    const s = r.setups[1];
    const { tris } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-end-notch.step')));
    const b = bounds(tris);
    const at = (p: number[]) => [0, 1, 2].map((k) => s.R[k * 3] * (p[0] - (b.min[0] + b.max[0]) / 2) + s.R[k * 3 + 1] * (p[1] - (b.min[1] + b.max[1]) / 2) + s.R[k * 3 + 2] * (p[2] - (b.min[2] + b.max[2]) / 2) + s.t[k]);
    const floor = at([36, 15, 3]);
    let deepest = Infinity;
    for (const o of s.ops.filter((x) => ['rough', 'rest', 'finish'].includes(x.purpose)))
      feedPoints(o.lines, (x, y, z) => {
        if (Math.hypot(x - floor[0], y - floor[1]) < 3.5) deepest = Math.min(deepest, z);
      });
    expect(deepest).toBeLessThanOrEqual(floor[2] + 0.05);
  }, 600_000);

  it('chamfers a rim whose ledge is too narrow for the usual graver pass: its tip deeper, a Ø4 where the Ø8 cuts the step (you, 2026-12-01)', async () => {
    // A step 1.5 deep and in it a pocket 4 deep from the top, its rim chamfered 0.5 (foot 2 down): the ledge is 1 wide.
    const r = await plan('rule-stepped-chamfer', { material: 'ALU' });
    sound(r);
    const ops = r.setups[0].ops.filter((o) => o.purpose === 'chamfer');
    const small = ops.find((o) => o.tool.diameter === 4);
    expect(small).toBeDefined();
    // Its tip 1 to 1.5 under the chamfer's foot, along the whole rim (80 mm round; its path a little inside it).
    let lo = Infinity, len = 0, prev: number[] | null = null;
    feedPoints(small!.lines, (x, y, z) => {
      lo = Math.min(lo, z);
      if (prev && Math.abs(z - prev[2]) < 1e-6) len += Math.hypot(x - prev[0], y - prev[1]);
      prev = [x, y, z];
    });
    expect(lo).toBeLessThanOrEqual(-3.05);
    expect(lo).toBeGreaterThanOrEqual(-3.55);
    expect(len).toBeGreaterThan(60);
  }, 600_000);

  it('makes exactly the clampings asked: fewer needed, it says so (the same program as asking those); asked again, it makes them (you, 2026-12-01)', async () => {
    // The keyhole plate needs two. Asked for three: two, and it says so; its program is the one asked for two (Keep 2
    // makes nothing again).
    const three = await plan('rule-keyhole', { setupCount: 3 });
    expect(three.setups.length).toBe(2);
    expect(three.notes).toContainEqual(expect.objectContaining({ key: 'setupsFewer', count: 3, used: 2 }));
    expect((await plan('rule-keyhole', { setupCount: 2 })).code).toBe(three.code);
    // Asked again for three: three, the one added facing its side's stock, every clamping held, nothing hit.
    const forced = await plan('rule-keyhole', { setupCount: 3, setupForce: true });
    sound(forced);
    expect(forced.setups.length).toBe(3);
    expect(forced.setups.every((st) => st.physics.ok)).toBe(true);
    expect(forced.check.misplaced).toBe(0);
    expect(forced.check.stops).toBe(0);
    expect(forced.check.holders).toBe(0);
    const added = forced.setups[2];
    expect(forced.notes).toContainEqual(expect.objectContaining({ key: 'sideForced', side: added.side }));
    expect(added.ops.length).toBeGreaterThan(0);
    // A blank with no stock on that side: nothing left for it, said so (no clamping said to be made for it).
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-keyhole.step')));
    const b = bounds(tris);
    const tight = camProgram({ material: 'POM', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw: [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2] + 7], setupCount: 3, setupForce: true });
    expect(tight.notes).toContainEqual(expect.objectContaining({ key: 'setupsShort', count: 3, used: tight.setups.length }));
    expect(tight.notes.some((n) => n.key === 'sideForced' && !tight.setups.some((st) => st.side === n.side))).toBe(false);
  }, 900_000);

  it('ignores a chamfer no tool reaches from any side and names it; a chamfer a side reaches is not ignored (you, 2026-12-01)', async () => {
    // Two inside a closed T-slot's wings, under its lips: no straight tool along any axis comes at them. Two more of the
    // same size on the top's outer edges, which the top reaches: one chamfer shape of 4 faces.
    const r = await plan('rule-hidden-chamfer');
    const ignored = r.notes.filter((n) => n.key === 'chamferIgnored');
    expect(ignored).toEqual([expect.objectContaining({ shape: 'chamfer', count: 2, of: 4 })]);
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-chamfer-slot.step')));
    expect(unreachedChamfers({ tris, faces, material: 'POM', tools: haasTools, brand: 'HAAS', raw: [1, 1, 1] })).toEqual([]);
  }, 600_000);

  it('engraves the model’s lettering with the graver, on the top and on a pocket floor; a seal groove stays an end mill’s', async () => {
    const r = await plan('rule-lettered');
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    const engrave = r.setups[0].ops.filter((o) => o.purpose === 'engrave');
    expect(engrave.length).toBe(1);
    const depths = engrave[0].lines.map((l) => /^G01 Z(-?[\d.]+)/.exec(l)).filter(Boolean).map((m) => Number(m![1]));
    // The top's letters 0.3 deep, the pocket floor's 0.2 under its 3 mm.
    expect(Math.min(...depths)).toBeCloseTo(-3.2, 2);
    expect(depths.some((z) => Math.abs(z + 0.3) < 0.001)).toBe(true);
    // The seal groove (1 deep, 1.5 wide, round the pocket) is milled.
    expect(r.setups[0].ops.some((o) => (o.purpose === 'rest' || o.purpose === 'rough') && o.tool.diameter <= 1.5)).toBe(true);
  }, 600_000);

  it('engraves typed text where it was put, on the top and on a side; refuses one off the face; its cuts are no gouge', async () => {
    const r = await plan('rule-lettered', {
      texts: [
        { text: 'Ab 1', font: 'bold', at: [12, 24, 8], side: 'Z+', height: 4, depth: 0.8, turn: 0 },
        { text: 'Side', font: 'script', at: [30, 0, 4], side: 'Y-', height: 3, depth: 0.2, turn: 0 },
        { text: 'Off the edge', font: 'plain', at: [58, 24, 8], side: 'Z+', height: 3, depth: 0.2, turn: 0 },
      ],
    });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(gougeOf(r.check)).toBe(0);
    expect(r.setups.map((s) => s.side)).toContain('Y-');
    expect(r.setups.find((s) => s.side === 'Y-')!.ops.some((o) => o.purpose === 'engrave')).toBe(true);
    // The model's lettering and the typed text on the top: two engravings there.
    expect(r.setups[0].ops.filter((o) => o.purpose === 'engrave').length).toBe(2);
    expect(r.notes).toContainEqual(expect.objectContaining({ key: 'textOff', index: 3 }));
  }, 600_000);
});

/*
 * 2026-12-03 (the owner's two pictures): a drill's shape left on a bore's flat floor, and a pass outside the part for a
 * counterbore open at its edge.
 */
describe('planner rules (you, 2026-12-03)', () => {
  const reach = (o: { lines: string[] }) => {
    const lo = [Infinity, Infinity, Infinity];
    feedPoints(o.lines, (x, y, z) => [x, y, z].forEach((v, k) => (lo[k] = Math.min(lo[k], v))));
    return lo;
  };

  it('drills a bore with a small hole beside its axis in its floor to the floor, flattens it, and drills the small hole first', async () => {
    const r = await plan('rule-stepped-bore', { material: 'ALU' });
    sound(r);
    // Nothing of the drill's cone stays on the floor (it was read as a drawn point: 27 mm³ left, "shape left").
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    expect(r.notes.filter((n) => n.key === 'shapeLeft')).toEqual([]);
    const ops = r.setups[0].ops;
    const drill = (d: number) => ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === d);
    // The Ø2 hole starts in the Ø7 bore's floor, 0.7 mm off its axis: from the solid top, before the Ø7's cone is there.
    expect(drill(2)).toBeGreaterThanOrEqual(0);
    expect(drill(7)).toBeGreaterThan(drill(2));
    // The Ø7 drill stops at the floors (10 and 9 under the top), its point not in them.
    expect(reach(ops[drill(7)])[2]).toBeCloseTo(-10, 2);
    // An end mill under the drill's Ø flattens both floors, after the drills.
    const flat = ops.findIndex((o) => o.purpose === 'flatten');
    expect(flat).toBeGreaterThan(drill(7));
    expect(ops[flat].tool.diameter).toBeLessThan(7);
    expect(reach(ops[flat])[2]).toBeCloseTo(-10, 2);
  }, 600_000);

  it('drills a flat-bottomed hole with a short narrow slot under its middle to its floor and flattens it (no drawn point)', async () => {
    const r = await plan('rule-hole-over-slot', { material: 'ALU' });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    const ops = r.setups[0].ops;
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 4);
    // The floor is 8 under the top: the drill's tip on it (it went 0.37 past, into the floor round the slot), then the mill.
    expect(reach(ops[drill])[2]).toBeCloseTo(-8, 2);
    const flat = ops.findIndex((o) => o.purpose === 'flatten');
    expect(flat).toBeGreaterThan(drill);
    expect(reach(ops[flat])[2]).toBeCloseTo(-8, 2);
  }, 600_000);

  it.each(['ALU', 'POM'])('cuts a counterbore open at the part’s edge from inside only: no pass outside the part (%s)', async (material) => {
    const r = await plan('rule-open-counterbore', { material });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    // The part's Y- face is at Y-15 (centred); the counterbore's axis 3.9 mm in. The mill's centre never leaves the part
    // (it ran along the outside to "finish" the mouth the cut from inside had already made).
    const inner = r.setups[0].ops.filter((o) => o.kind === 'pocket' && o.tool.diameter < 16);
    expect(inner.length).toBeGreaterThan(0);
    for (const o of inner) expect(reach(o)[1]).toBeGreaterThan(-15);
  }, 600_000);

  it('cuts a bore open through a mouth narrower than the mill from inside only', async () => {
    const r = await plan('rule-open-bore', { material: 'ALU' });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    // The X- face at X-15; the Ø18 bore's axis 8.3 mm in. The bore's mill ran an arc outside the mouth.
    const inner = r.setups[0].ops.filter((o) => o.kind === 'pocket' && o.tool.diameter < 18);
    expect(inner.length).toBeGreaterThan(0);
    for (const o of inner) expect(reach(o)[0]).toBeGreaterThan(-15);
  }, 600_000);

  it('takes the wall under a window for no rounded edge: no corner-radius mill asked for it, none run along it', async () => {
    const r = await plan('rule-window-sill');
    sound(r);
    // The window's sill is 0.5 mm over the axes of the two R2 rounds: the wall under it has nothing just inside it at
    // the rounds' height and read as an edge rounded R2 along 10 mm. The rounds themselves are 3 mm long: no pass.
    expect(r.missing.filter((m) => m.category === 'fraise rayon')).toEqual([]);
    const udm = { id: 'r2', number: 98, category: 'fraise rayon' as const, description: 'Fraise rayon R2', diameter: 10, length: 30 };
    const withMill = await plan('rule-window-sill', { tools: [...haasTools, udm] });
    sound(withMill);
    expect(withMill.setups.flatMap((s) => s.ops).filter((o) => o.purpose === 'round')).toEqual([]);
  }, 600_000);

  it('counts a drilled hole’s drawn point as no 3D surface: the note names the sloped face only', async () => {
    const r = await plan('rule-drill-points');
    sound(r);
    // Two Ø6 holes drawn with a 118° point (their cones 32 mm² each, counted too: 108) and a corner cut off by a face
    // sloping to all three axes (45 mm²): a 3D surface, still said.
    expect(r.setups[0].ops.some((o) => o.purpose === 'drill' && o.tool.diameter === 6)).toBe(true);
    const said = r.notes.filter((n) => n.key === 'surface');
    expect(said.map((n) => n.side)).toEqual(['Z+']);
    expect(said[0].mm2).toBeGreaterThan(40);
    expect(said[0].mm2).toBeLessThan(50);
  }, 600_000);

  it('asks for no drill of a Ø the shop has none of for a bore it mills; a drill the operator does not have is still asked for', async () => {
    // A Ø18 bore: the shop's list has no drill near that Ø at any length. Milled as before, nothing asked.
    const r = await plan('rule-open-bore', { material: 'ALU' });
    sound(r);
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.purpose === 'drill')).toBe(false);
    expect(r.missing.filter((m) => m.category === 'foret')).toEqual([]);
    // Ø7 bores, the shop's Ø7 drills struck off: milled too, and that drill is asked for (it would drill them).
    const sevens = catalog('ALU', haasTools).filter((t) => t.type === 'SB' && t.diameter === 7).map((t) => t.code);
    expect(sevens.length).toBeGreaterThan(0);
    const without = await plan('rule-stepped-bore', { material: 'ALU', exclude: sevens });
    expect(without.setups.flatMap((s) => s.ops).some((o) => o.purpose === 'drill' && o.tool.diameter === 7)).toBe(false);
    expect(without.missing.find((m) => m.category === 'foret' && m.diameter === 7)?.why.key).toBe('holeMilled');
  }, 600_000);

  it('asks for a thin mill for a through window’s far end only when no clamping comes from its other end', async () => {
    // A window 2.2 wide through 40 mm along X: the Ø2 mill stops short from X+; a clamping added from X- takes the rest.
    const r = await plan('rule-side-window', { material: 'ALU' });
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-', 'X+', 'X-']);
    expect(r.missing).toEqual([]);
    // Three clampings asked: none from X-, the far end stays, and the mill that would reach it is asked for.
    const three = await plan('rule-side-window', { material: 'ALU', setupCount: 3 });
    expect(three.setups.map((s) => s.side)).toEqual(['Z+', 'Z-', 'X+']);
    expect(three.missing.filter((m) => m.why.key === 'narrow')).toHaveLength(1);
  }, 600_000);

  it('makes a through window’s corners down to its far face: the level under the part keeps the corner arcs (2026-12-05)', async () => {
    // A window 16 x 8 through 26 mm along X, corners R2.5, cut from one end: before, the Ø5 stopped one level short of
    // the Ø8 (4.8 mm in POM, its corners left at the far face) and the check, blind to so thin a skin, said 100 %.
    for (const material of ['POM', 'ALU']) {
      const r = await plan('rule-window-corners', { material });
      sound(r);
      const side = r.setups.find((s) => s.side.startsWith('X'))!;
      const deepest = (purpose: string) => {
        let z = Infinity;
        for (const o of side.ops.filter((x) => x.purpose === purpose)) feedPoints(o.lines, (_x, _y, h) => (z = Math.min(z, h)));
        return z;
      };
      expect(side.ops.find((o) => o.purpose === 'rest')!.tool.diameter).toBeLessThanOrEqual(5);
      expect(deepest('rest')).toBeCloseTo(deepest('rough'), 2);
    }
  }, 900_000);

  it('drills a relief under a tooth from the turned-over side into whole stock: the first clamping leaves a post round it (2026-12-05)', async () => {
    // R1 reliefs 0.3 into the wall at the tooth's root, from the bottom up to 14 under a whole wall: only Z- reaches them.
    // Before, Z+'s outline cut left a tenth of their circle in stock and they were milled; now Z+ leaves a post round each
    // up to the tooth's top, Z- drills them with the Ø2 (the arc's own) first, then mills the post with the rest.
    const r = await plan('rule-relief-posts', { material: 'ALU' });
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    expect(r.check.pieces.filter((p) => p.kind === 'left' && p.mm3 > 0.5)).toEqual([]);
    // No small mill chases the posts in the first clamping.
    expect(r.setups[0].ops.filter((o) => o.purpose === 'rest')).toEqual([]);
    const ops = r.setups[1].ops;
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 2);
    expect(drill).toBeGreaterThanOrEqual(0);
    // Both reliefs (X 13 and 17 on the part: 4 apart).
    expect(new Set(ops[drill].lines.flatMap((l) => [...l.matchAll(/X(-?[\d.]+)/g)].map((m) => Number(m[1])))).size).toBe(2);
    expect(ops.findIndex((o) => o.kind === 'pocket')).toBeGreaterThan(drill);
    // The drill removed by hand: the mills take the post and the reliefs as before.
    const less = await plan('rule-relief-posts', { material: 'ALU', skip: [ops[drill].key!] });
    sound(less);
    expect(less.check.pieces.filter((p) => p.kind === 'left' && p.mm3 > 0.5)).toEqual([]);
  }, 900_000);

  it('turns the corner clamping a quarter when its slot runs out to the held faces in its grip band, the slot’s end at the stop on an untercalle it mills into (2026-12-05)', async () => {
    // A slot 5 wide through the height, open to X+, its square end 1.95 mm over the X- face: the X+ clamping (for its
    // corners) grips 3 mm, its tools 0.5 mm over the jaw tops, so near the faces the vise holds it never reached that end.
    // Before: the jaws on the Z faces, a skin left at both ends of the slot (1.6 mm³ beside the model).
    const r = await plan('rule-held-slot', { material: 'ALU' });
    sound(r);
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-', 'X+']);
    // Turned a quarter: the jaws on the Y faces (18 apart), one end of the slot free, the other at the stop on the shop's
    // 15 mm untercalle (you: "made that way to be milled into").
    expect(r.setups[2].notes[0]).toMatch(/12 IN X UND 18 IN Y/);
    expect(r.setups[2].notes).toContain('15 MM ZWISCHENLAGE IN X-');
    expect(r.setups[2].physics.ok).toBe(true);
    // Into the untercalle 10 mm at the most (its other 5 before the stop's steel), never into the stop.
    expect(r.check.stops).toBe(0);
    const s = r.setups[2];
    let into = 0;
    for (const o of s.ops) feedPoints(o.lines, (x, _y, z) => {
      if (z < s.bottom! + s.grip) into = Math.max(into, s.held[0] - (x - o.tool.diameter / 2));
    });
    expect(into).toBeGreaterThan(0.5);
    expect(into).toBeLessThanOrEqual(10.01);
    expect(await leftBeside('rule-held-slot', r)).toBeLessThan(0.01);
  }, 900_000);

  it('still asks for a thin mill for a through slot narrower than every end mill: neither clamping cuts it', async () => {
    const r = await plan('rule-thin-through', { material: 'ALU' });
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    // 0.6 wide, 6 long, through 12 mm: open to the turned-over clamping too, whose grid is blind to so thin a slot.
    expect(r.missing.filter((m) => m.why.key === 'narrow')).toHaveLength(1);
  }, 600_000);

  it('asks for no thin mill for holes drilled through over a parallel: under the part only the drill’s point is left', async () => {
    const r = await plan('rule-holes-over-parallel', { material: 'ALU' });
    sound(r);
    // The turned-over clamping drills the four Ø1.8 holes from their counterbores, the point 0.95 mm into the parallel.
    const drill = r.setups[1].ops.find((o) => o.purpose === 'drill' && o.tool.diameter === 1.8)!;
    expect(reach(drill)[2]).toBeCloseTo(-12.95, 2);
    expect(r.missing).toEqual([]);
  }, 600_000);

  it.each(['ALU', 'POM'])('mills a counterbore 0.5 mm wider than its drilled hole in a side clamping: its ring is under the grid’s skin (%s)', async (material) => {
    const r = await plan('rule-side-seat', { material });
    sound(r);
    // The Y- clamping (the hole's axis at X0 Y0, its face at Z0): the Ø3 hole drilled, then an end mill at the seat's
    // floor, 0.5 down, its edge on the Ø4 wall (no mill came: the ring had vanished in the stock grid's skin).
    const ops = r.setups.find((s) => s.side === 'Y-')!.ops;
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 3);
    expect(drill).toBeGreaterThanOrEqual(0);
    const edge = (o: (typeof ops)[number]) => {
      let far = 0;
      feedPoints(o.lines, (x, y, z) => {
        if (Math.abs(z + 0.5) < 0.01) far = Math.max(far, Math.hypot(x, y) + o.tool.diameter / 2);
      });
      return far;
    };
    const seat = ops.findIndex((o) => o.kind === 'pocket' && Math.abs(edge(o) - 2) < 0.03);
    expect(seat).toBeGreaterThan(drill);
  }, 600_000);

  it('names a counterbore no mill reached, where the check’s grid sees nothing missing', async () => {
    const r = await plan('rule-side-seat');
    expect(r.notes.filter((n) => n.key === 'shapeLeft')).toEqual([]);
    const seat = r.setups.find((s) => s.side === 'Y-')!.ops.find((o) => o.kind === 'pocket')!;
    // Its mill removed by the operator: the ring left round the Ø3 hole, π (2² - 1.5²) 0.5 = 2.7 mm³, is thinner than a
    // cell of the check (no piece left, a match of 1): named on the shape all the same.
    const less = await plan('rule-side-seat', { skip: [seat.key!] });
    expect(less.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    expect(less.notes.filter((n) => n.key === 'shapeLeft').map((n) => ({ shape: n.shape, size: n.size, side: n.side, mm3: n.mm3 }))).toEqual([{ shape: 'counterbore', size: 'Ø4 × 0.5', side: 'Y-', mm3: 3 }]);
  }, 600_000);

  it('drills a hole through a wall on to the floor of the cavity under it and flattens nothing there', async () => {
    const r = await plan('rule-hole-into-cavity', { material: 'ALU' });
    sound(r);
    const ops = r.setups[0].ops;
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 4);
    // Drilled on across the cavity to where the model closes, 14 under the top, as before (A023).
    expect(drill).toBeGreaterThanOrEqual(0);
    expect(reach(ops[drill])[2]).toBeCloseTo(-14, 1);
    // Round the drill's point there is only the cavity: no floor of the hole's own (a Ø3 mill "flattened" it, in air).
    expect(r.setups.flatMap((s) => s.ops).filter((o) => o.purpose === 'flatten')).toEqual([]);
  }, 600_000);

  it('still flattens a bore whose floor has a relief groove round it: the groove is no cavity', async () => {
    const r = await plan('rule-groove-bore', { material: 'ALU' });
    const ops = r.setups[0].ops;
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 4);
    // Round the drill's point is the groove, Ø6, and the part all round that: the cone on the floor, 8 down, is the bore's.
    expect(reach(ops[drill])[2]).toBeCloseTo(-8, 2);
    const flat = ops.findIndex((o) => o.purpose === 'flatten');
    expect(flat).toBeGreaterThan(drill);
    expect(reach(ops[flat])[2]).toBeCloseTo(-8, 2);
  }, 600_000);

  it('drills a through hole whose rim in the far face is chamfered through, not short by the chamfer and flattened', async () => {
    const r = await plan('rule-far-chamfer-hole', { material: 'ALU' });
    sound(r);
    const ops = r.setups[0].ops;
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 4);
    expect(drill).toBeGreaterThanOrEqual(0);
    // The part is 12 thick, the hole's wall ends 0.2 over its bottom (it was drilled to 11.8): the drill's point past it.
    expect(reach(ops[drill])[2]).toBeLessThan(-12.5);
    expect(r.setups.flatMap((s) => s.ops).filter((o) => o.purpose === 'flatten')).toEqual([]);
  }, 600_000);

  it('takes a rim thinner than the samples it chooses its sides on for the part, not for stock left: no side clamping', async () => {
    const r = await plan('rule-thin-rim', { material: 'ALU' });
    // The rim's long walls (0.25 mm) lie between two rows of the 0.35 mm samples: they read as stock left on the Y sides, a
    // third clamping came to mill them away, and the exact check lifted its cuts off the part (1,055 lines for nothing).
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    expect(r.notes.filter((n) => n.key === 'cutInto')).toEqual([]);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(gougeOf(r.check)).toBe(0);
  }, 600_000);
});

/*
 * 2026-12-03 (the study of 27 real parts, which side goes up first): a small mill under ground left at a higher level.
 */
describe('planner rules (the 27-part study, 2026-12-03): a rest mill under ground left above it', () => {
  it('runs a small mill down a gap in a wall once, not from the top again at every level', async () => {
    const r = await plan('rule-wall-notch');
    sound(r);
    // The notch through the X- wall (centred: X -22 to -18, Y ±4): its top 6 mm, in front of its back wall, are left to
    // the X- clamping (square corners); under them clamping 1's small mill cuts the gap into the cavity, level by level.
    expect(r.setups[0].side).toBe('Z+');
    expect(r.setups.some((s) => s.side === 'X-')).toBe(true);
    const cuts = (lo: number, hi: number) => {
      let n = 0;
      for (const o of r.setups[0].ops.filter((o) => o.kind === 'pocket' && o.tool.diameter <= 8))
        feedPoints(o.lines, (x, y, z) => {
          if (x < -17 && Math.abs(y) < 5 && z > lo && z <= hi) n++;
        });
      return n;
    };
    // The band left above is still there over every ring: each level's ring started from the stock's top again, the gap's
    // top run once for every level under it (three times its bottom). Now the first one cuts through it, the others go on.
    const [top, low] = [cuts(-6, 0), cuts(-30.5, -24.5)];
    expect(low).toBeGreaterThan(0);
    expect(top).toBeLessThanOrEqual(1.5 * low);
  }, 600_000);
});

/*
 * 2026-12-03 (the study of 27 real parts against the engineers' programs): work the engineers do not do round drilled holes.
 */
describe('planner rules (the 27-part study, 2026-12-03): drilled holes', () => {
  it('locks the slot’s mill dragged before the drill of the hole in its wall (the drill would start in a hole open on one side)', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-hole-in-slot-wall.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
    const input: CamInput = { material: 'ALU', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw };
    const made = camProgram(input);
    const ops = made.setups[0].ops;
    const drill = ops.find((o) => o.purpose === 'drill')!;
    const slot = ops.find((o) => o.kind === 'pocket' && o.tool.diameter === 8)!;
    // As made the drill comes first and nothing is locked.
    expect(ops.indexOf(drill)).toBeLessThan(ops.indexOf(slot));
    expect(ops.some((o) => o.orderLocked !== undefined)).toBe(false);
    // Both mills before the drill, in their own order (the outline's mill is nowhere near the hole: only the slot's locks).
    const first = ops.find((o) => o.kind === 'pocket' && o !== slot)!;
    const r = editProgram(input, made, {}, { [made.setups[0].side]: [first.key!, slot.key!, drill.key!] });
    expect(r.setups[0].ops.find((o) => o.key === first.key)!.orderLocked).toBeUndefined();
    const moved = r.setups[0].ops.find((o) => o.key === slot.key)!;
    expect(r.setups[0].ops.indexOf(moved)).toBeLessThan(r.setups[0].ops.findIndex((o) => o.key === drill.key));
    expect(moved.orderLocked).toBe(drill.tool.number);
    expect(r.notes).toContainEqual(expect.objectContaining({ key: 'orderLocked', setup: 1 }));
  }, 600_000);

  it.each(['ALU', 'POM'])('runs the slot’s mill straight across a drilled hole standing in the slot’s wall: no small mill beside it (%s)', async (material) => {
    const r = await plan('rule-hole-in-slot-wall', { material });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    const ops = r.setups[0].ops;
    // The Ø5 hole (centred: X 0, Y 4, its axis on the slot's Y+ wall) is drilled before the slot is milled.
    const drill = ops.findIndex((o) => o.purpose === 'drill' && o.tool.diameter === 5);
    expect(drill).toBeGreaterThanOrEqual(0);
    // The Ø8 alone makes the slot: it was kept off the hole's whole circle, and a Ø2 then ran 850 lines in the two corners
    // between that circle and the wall. With the Ø8 no end mill fits into the half of the hole in the wall (A023).
    const inSlot = ops.filter((o) => o.kind === 'pocket' && o.tool.diameter < 20);
    expect(inSlot.map((o) => o.tool.diameter)).toEqual([8]);
    expect(ops.indexOf(inSlot[0])).toBeGreaterThan(drill);
    // Its pass along that wall, 4 mm off it, crosses the hole's mouth in straight moves (it swung 2.5 mm out round the hole).
    let [x, y, cut, across] = [NaN, NaN, false, 0];
    for (const l of inSlot[0].lines) {
      const [px, py] = [x, y];
      if (/^G0?[01]\b/.test(l)) cut = /^G0?1\b/.test(l);
      x = Number(/X(-?[\d.]+)/.exec(l)?.[1] ?? x);
      y = Number(/Y(-?[\d.]+)/.exec(l)?.[1] ?? y);
      if (cut && Math.abs(y - 0.02) < 0.01 && Math.abs(py - 0.02) < 0.01 && Math.min(x, px) < -2.5 && Math.max(x, px) > 2.5) across++;
    }
    expect(across).toBeGreaterThan(0);
  }, 600_000);

  it.each(['ALU', 'POM'])('drills one end only of a short slot whose two drilled ends would leave under a fifth of the drill’s Ø between them (%s)', async (material) => {
    const r = await plan('rule-short-slots', { material });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    const ops = r.setups[0].ops;
    // Two slots 5 wide, their round ends drilled first (A056). Centred: the short one's ends at X -16 and -10.8 (5.2
    // apart), the long one's at X 2 and 11. The long one's with the Ø5 drill (you, 2026-12-03: the arc's own Ø); the short
    // one's with the largest under it (Ø4.8 or Ø4.9), as before: one of its own Ø would leave the mill at the other end
    // a ring too short to ramp along, and it went straight down there.
    const drills = ops.filter((o) => o.purpose === 'drill');
    const at = new Map<number, number>();
    for (const o of drills) feedPoints(o.lines, (x) => at.set(Math.round(x * 10) / 10, o.tool.diameter));
    // Both ends of the short one were drilled: 0.3 mm left between the two holes, the second drill running into the first.
    const short = [...at].filter(([x]) => x < -5);
    expect(short).toHaveLength(1);
    expect(short[0][1]).toBeGreaterThanOrEqual(4.8);
    expect(short[0][1]).toBeLessThan(5);
    expect([...at].filter(([x]) => x > -5).sort((p, q) => p[0] - q[0])).toEqual([[2, 5], [11, 5]]);
    // The slot's mill makes the end not drilled (nothing left there: above), after the drills.
    expect(ops.findIndex((o) => o.kind === 'pocket' && o.purpose !== 'outline')).toBeGreaterThan(Math.max(...drills.map((o) => ops.indexOf(o))));
  }, 600_000);

  it.each(['ALU', 'POM'])('drills a slot’s round ends with the drill of their own Ø, a Ø1 slot’s too, and mills no second pass round them (%s)', async (material) => {
    const r = await plan('rule-slot-ends', { material });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    const ops = r.setups[0].ops;
    // Centred: the 4.5 mm slot's ends at X -7 and 7 (Y 3), 6 deep; the 1 mm slot's at X -5 and 1 (Y -5), 4 deep. Each
    // end drilled at its own Ø (you, 2026-12-03; it was Ø4.2 under the Ø4.5, and nothing under the Ø1), 0.1 over the floor.
    for (const [d, xs, z] of [[4.5, [-7, 7], -5.9], [1, [-5, 1], -3.9]] as const) {
      const drill = ops.find((o) => o.purpose === 'drill' && o.tool.diameter === d)!;
      expect(drill, `Ø${d}`).toBeDefined();
      const at: number[][] = [];
      feedPoints(drill.lines, (x, y, pz) => at.push([x, pz]));
      expect([...new Set(at.map(([x]) => x))].sort((p, q) => p - q)).toEqual(xs);
      for (const [, pz] of at) expect(pz).toBeCloseTo(z, 2);
      // Before the mill that makes its slot.
      expect(ops.findIndex((o) => o.kind === 'pocket' && o.tool.diameter <= d)).toBeGreaterThan(ops.indexOf(drill));
    }
    // The drilled circle is the arc's wall (A073): the wide slot's mill stays between the two axes (it ran round each
    // end, 0.17 mm past the axis, to finish the wall the smaller drill left), down the levels the drill's full Ø made
    // whole (to 4 mm here; the level under holds the drill's point, 4.55 down, and is milled whole as before).
    const mill = ops.find((o) => o.kind === 'pocket' && o.tool.diameter < 4.5 && o.tool.diameter > 1)!;
    let [x, y, z, cut, far] = [NaN, NaN, NaN, false, 0];
    for (const l of mill.lines) {
      if (/^G0?[0-3]\b/.test(l)) cut = !/^G0?0\b/.test(l);
      [x, y, z] = ['X', 'Y', 'Z'].map((a, k) => Number(new RegExp(`${a}(-?[\\d.]+)`).exec(l)?.[1] ?? [x, y, z][k]));
      // Its moves sideways in that slot (a feed straight down is its way to the level under, in the drilled hole).
      if (cut && /[XY]-?[\d.]/.test(l) && z > -3.99 && Math.abs(y - 3) < 2.25) far = Math.max(far, Math.abs(x));
    }
    expect(far).toBeGreaterThan(6);
    expect(far).toBeLessThanOrEqual(7.01);
  }, 600_000);
});

/*
 * 2026-12-03, the owner's answers to the study: "may an end mill of the hole's own Ø plunge straight down in aluminium and
 * PC GF? [...] I recommend allowing it when a drilled hole is underneath": "do as you recommend". On rule-plunged-bores
 * (centred, along Y 0): a Ø8 counterbore 5 deep over a Ø3 hole through (X -19), a flat-bottomed Ø4 hole 10 deep (X -7), a
 * Ø7 counterbore over a Ø3 hole (X 4: no Ø7 end mill), a flat-bottomed Ø4.5 hole 8 deep (X 15: no Ø4.5 end mill) and a
 * flat-bottomed Ø3 hole 8 deep (X 23); and a second Ø8 counterbore over a Ø3 hole at X 15, Y 8.5, which breaks out of the
 * part's Y+ face (Y 12) by 0.5 mm.
 */
describe('planner rules (you, 2026-12-03): the end mill of a hole’s own Ø goes straight down onto a drilled hole', () => {
  /** An operation's feed moves: where each ends, and whether it went sideways on the way (its X or Y changed). */
  const feeds = (o: { lines: string[] }) => {
    const out: { x: number; y: number; z: number; side: boolean }[] = [];
    let [x, y, z, cut] = [NaN, NaN, NaN, false];
    for (const l of o.lines) {
      if (l.startsWith('(')) continue;
      if (/^G0?[0-3]\b/.test(l)) cut = !/^G0?0\b/.test(l);
      const [px, py] = [x, y];
      [x, y, z] = ['X', 'Y', 'Z'].map((a, k) => Number(new RegExp(`${a}(-?[\\d.]+)`).exec(l)?.[1] ?? [x, y, z][k]));
      if (cut) out.push({ x, y, z, side: x !== px || y !== py || /^G0?[23]\b/.test(l) });
    }
    return out;
  };
  type Op = Awaited<ReturnType<typeof plan>>['setups'][number]['ops'][number];
  /** The mill's feed moves in the hole at X `cx` (Y 0, or `cy`) of radius `r`, under the top. */
  const inHole = (o: Op, cx: number, r: number, cy = 0) => feeds(o).filter((p) => p.z < -0.05 && Math.hypot(p.x - cx, p.y - cy) < r);
  /** The operation of an end mill of Ø `d` that goes straight down at X `cx`, Y 0, and nowhere sideways there. */
  const plunge = (ops: Op[], d: number, cx: number) => ops.find((o) => (o.kind === 'pocket' || o.kind === 'finish') && o.tool.type === 'SF' && o.tool.diameter === d && inHole(o, cx, d / 2).length > 0 && inHole(o, cx, d / 2).every((p) => !p.side && p.x === cx && p.y === 0));
  const drill = (ops: Op[], d: number) => ops.find((o) => o.kind === 'drill' && o.tool.diameter === d);
  /** How deep a drilling operation drills at X `cx` (Y 0). */
  const drilledTo = (o: { lines: string[] }, cx: number) => {
    let low = NaN;
    feedPoints(o.lines, (x, y, z) => {
      if (Math.hypot(x - cx, y) < 0.01) low = z;
    });
    return low;
  };
  const input = async (edits: Partial<CamInput> = {}): Promise<CamInput> => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-plunged-bores.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
    return { material: 'ALU', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw, ...edits };
  };
  let once: Promise<{ input: CamInput; made: ReturnType<typeof camProgram> }> | undefined;
  /** The part in aluminium as the planner makes it (once: the tests below change that program or plan beside it). */
  const alu = () => (once ??= input().then((i) => ({ input: i, made: camProgram(i) })));

  it.each(['ALU', 'PCGF'])('plunges the Ø8 into its counterbore over the drilled Ø3 hole and the Ø4 and Ø3 onto their holes’ drill points; no end mill of the Ø: as before (%s)', async (material) => {
    const r = material === 'ALU' ? (await alu()).made : camProgram(await input({ material }));
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    expect(r.notes.filter((n) => n.key === 'cutInto' || n.key === 'shapeLeft')).toEqual([]);
    const ops = r.setups[0].ops;
    // The counterbore: the Ø8 straight down at its centre to the seat, 5 down, never deeper, after the Ø3 drill; the whole
    // operation moves nowhere sideways, and no other mill cuts in the counterbore (a Ø6 ramped round in it).
    const seat = plunge(ops, 8, -19)!;
    expect(seat, 'the Ø8 plunged').toBeDefined();
    expect(feeds(seat).every((p) => !p.side)).toBe(true);
    expect(Math.min(...feeds(seat).map((p) => p.z))).toBeCloseTo(-5, 3);
    expect(ops.indexOf(seat)).toBeGreaterThan(ops.indexOf(drill(ops, 3)!));
    for (const o of ops.filter((q) => q.kind === 'pocket' && q !== seat)) expect(inHole(o, -19, 4 - o.tool.diameter / 2 + 0.05)).toEqual([]);
    // The counterbore open at the part's edge: plunged by the same operation, at its own centre. The levels keep off its
    // floor only: the outline's mill passes its mouth in its straight line along that face as before (kept off the whole
    // circle it swung 0.5 mm out round it), and no small mill is sent into the mouth.
    const open = inHole(seat, 15, 4, 8.5);
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((p) => p.x === 15 && p.y === 8.5)).toBe(true);
    expect(Math.min(...open.map((p) => p.z))).toBeCloseTo(-5, 3);
    const outline = ops.find((o) => o.kind === 'pocket' && o.purpose === 'rough')!;
    expect(Math.max(...feeds(outline).map((p) => p.y))).toBeLessThan(12 + outline.tool.diameter / 2);
    expect(ops.filter((o) => o.kind === 'pocket' && o.tool.diameter < 3)).toEqual([]);
    // The flat floors: each hole drilled to its floor with the drill of its Ø, then the end mill of that Ø straight
    // down to the floor, never deeper (a Ø3 and a Ø2.5 went round in them, wider than the hole by their step).
    for (const [d, cx, floor] of [[4, -7, -10], [3, 23, -8]] as const) {
      expect(drilledTo(drill(ops, d)!, cx)).toBeCloseTo(floor, 2);
      const flat = plunge(ops, d, cx)!;
      expect(flat, `the Ø${d} plunged`).toBeDefined();
      expect(flat.purpose).toBe('flatten');
      expect(Math.min(...inHole(flat, cx, d / 2).map((p) => p.z))).toBeCloseTo(floor, 3);
      expect(ops.indexOf(flat)).toBeGreaterThan(ops.indexOf(drill(ops, d)!));
    }
    // No end mill of the Ø: as before. The Ø7 counterbore by a smaller mill going round in it; the Ø4.5 hole drilled
    // Ø4.5 and flattened by a smaller mill going round.
    expect(ops.some((o) => o.kind === 'pocket' && o.tool.diameter < 7 && inHole(o, 4, 3.5).some((p) => p.side))).toBe(true);
    expect(drilledTo(drill(ops, 4.5)!, 15)).toBeCloseTo(-8, 2);
    const round = ops.find((o) => o.purpose === 'flatten' && inHole(o, 15, 2.25).length > 0)!;
    expect(round.tool.diameter).toBeLessThan(4.5 - 0.1);
    expect(inHole(round, 15, 2.25).some((p) => p.side)).toBe(true);
  }, 600_000);

  it('never plunges onto a pin’s hole or a hole drilled under its Ø: a pin plate’s Ø3 flat hole is left as its Ø2.96 drill made it', async () => {
    // (With a Ø8 roughing mill in the machine: the machine's mills come first, but the plunge makes the counterbore's
    // size, so a plain Ø8 does it.)
    const rougher = { id: 'r8', number: 96, category: 'fraise ebauche' as const, description: 'Fraise ébauche', diameter: 8, length: 40 };
    const r = camProgram(await input({ partType: 'pinPlate', tools: [...haasTools, rougher] }));
    expect(plunge(r.setups[0].ops, 8, -19)!.tool.category).not.toBe('fraise ebauche');
    const ops = r.setups[0].ops;
    // The pin's drill is under the hole's Ø on purpose (a press fit): no mill opens it to Ø3, none flattens it (as before).
    expect(ops.find((o) => o.purpose === 'pinHoles')!.tool.diameter).toBe(2.96);
    for (const o of ops.filter((q) => q.kind === 'pocket' || q.kind === 'finish')) expect(inHole(o, 23, 1.6)).toEqual([]);
    // The Ø4 hole beside it is no pin's: plunged as on any part.
    expect(plunge(ops, 4, -7)).toBeDefined();
    expect(r.check.collisions).toBe(0);
  }, 600_000);

  it('never sends it down a counterbore open onto a held face under the jaw tops (it would go into the jaw): the levels make that one, as before', async () => {
    // rule-plunged-jaw turned over: both Ø8 counterbores, 14 deep over Ø3 holes, are the second clamping's, whose jaw tops
    // stand 4 under its top; the one at X -14, Y -8.5 breaks out of the held Y- face. Without the guard its Ø8 went down
    // into the jaw (two collisions more than the deployed planner's; the levels' own jaw wall there is not this rule's).
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-plunged-jaw.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
    const r = camProgram({ material: 'ALU', tools: haasTools, brand: 'HAAS', orient: { side: 'Z-', spin: false }, tris, faces, raw });
    const ops = r.setups[1].ops;
    expect(plunge(ops, 8, 14), 'the closed one plunged').toBeDefined();
    expect(ops.filter((o) => o.tool.type === 'SF' && o.tool.diameter === 8 && inHole(o, -14, 4, -8.5).length > 0)).toEqual([]);
  }, 600_000);

  it('locks the plunging mill dragged before its drill, and when its drilled hole’s toolpath is deleted (it would go straight into solid aluminium)', async () => {
    const { input: i, made } = await alu();
    const ops = made.setups[0].ops;
    const side = made.setups[0].side;
    const [seat, small, flat, four] = [plunge(ops, 8, -19)!, drill(ops, 3)!, plunge(ops, 4, -7)!, drill(ops, 4)!];
    expect(ops.some((o) => o.orderLocked !== undefined)).toBe(false);
    const locked = (r: ReturnType<typeof editProgram>, key: string) => r.setups[0].ops.find((o) => o.key === key)?.orderLocked;
    // The Ø3 drill dragged behind it (the operations between in their own order): locked, and said (the drill's T number).
    const first = editProgram(i, made, {}, { [side]: [...ops.slice(ops.indexOf(small) + 1, ops.indexOf(seat) + 1).map((o) => o.key!), small.key!] });
    expect(first.setups[0].ops.findIndex((o) => o.key === seat.key)).toBeLessThan(first.setups[0].ops.findIndex((o) => o.key === small.key));
    expect(locked(first, seat.key!)).toBe(small.tool.number);
    expect(first.notes).toContainEqual(expect.objectContaining({ key: 'orderLocked', setup: 1, used: seat.tool.number, d: small.tool.number }));
    // The Ø3 drill's four holes, each a toolpath of its own. One under a Ø8 counterbore deleted: the Ø8 is locked,
    // nothing else. The one under the Ø7 counterbore (a smaller mill ramps round in that one): nothing is. The
    // flat-bottomed one: its Ø3 flatten is.
    const parts = opParts(small.lines, small.tool.diameter);
    expect(parts).toHaveLength(4);
    const without = (cx: number) => editProgram(i, made, { [small.key!]: { offParts: [parts.findIndex((p) => Math.abs((p.box[0] + p.box[2]) / 2 - cx) < 0.01)] } });
    const gone = without(-19);
    expect(gone.setups[0].ops.filter((o) => o.orderLocked !== undefined).map((o) => o.key)).toEqual([seat.key]);
    expect(locked(gone, seat.key!)).toBe(small.tool.number);
    expect(gone.notes).toContainEqual(expect.objectContaining({ key: 'orderLocked', setup: 1, used: seat.tool.number, d: small.tool.number }));
    const other = without(4);
    expect(other.setups[0].ops.some((o) => o.orderLocked !== undefined)).toBe(false);
    expect(other.notes.some((n) => n.key === 'orderLocked')).toBe(false);
    expect(without(23).setups[0].ops.filter((o) => o.orderLocked !== undefined).map((o) => o.key)).toEqual([plunge(ops, 3, 23)!.key]);
    expect(without(15).setups[0].ops.filter((o) => o.orderLocked !== undefined).map((o) => o.key)).toEqual([seat.key]);
    // The plunge at that counterbore deleted with its hole (the Ø8's two counterbores are two toolpaths): nothing goes
    // down there any more, nothing is locked.
    const downs = opParts(seat.lines, seat.tool.diameter);
    expect(downs).toHaveLength(2);
    const both = editProgram(i, made, {
      [small.key!]: { offParts: [parts.findIndex((p) => Math.abs((p.box[0] + p.box[2]) / 2 + 19) < 0.01)] },
      [seat.key!]: { offParts: [downs.findIndex((p) => Math.abs((p.box[0] + p.box[2]) / 2 + 19) < 0.01)] },
    });
    expect(both.setups[0].ops.some((o) => o.orderLocked !== undefined)).toBe(false);
    // The Ø4 drill deleted from the program as made, its flatten left: locked too (the mill would drill the hole).
    const noDrill = editProgram(i, made, { [four.key!]: { off: true } });
    expect(locked(noDrill, flat.key!)).toBe(four.tool.number);
    // A drill changed by hand to a thinner one, its path as it was: the mills that go straight down its holes lock (the
    // Ø8 would stand on solid round a Ø2 hole; the Ø4 would open a Ø3.5 hole by going down it). A thicker one: nothing.
    const thinner = editProgram(i, made, { [small.key!]: { tool: { d: 2, l: 40 } }, [four.key!]: { tool: { d: 3.5, l: 50 } } });
    expect(thinner.setups[0].ops.filter((o) => o.orderLocked !== undefined).map((o) => o.key).sort()).toEqual([seat.key, flat.key, plunge(ops, 3, 23)!.key].sort());
    expect(editProgram(i, made, { [small.key!]: { tool: { d: 3.2, l: 40 } } }).setups[0].ops.some((o) => o.orderLocked !== undefined)).toBe(false);
    // A change that leaves the holes drilled before their mills locks nothing.
    expect(editProgram(i, made, { [seat.key!]: { dz: 0.2 } }).setups[0].ops.some((o) => o.orderLocked !== undefined)).toBe(false);
  }, 600_000);

  it('does not plunge where no drilled hole is under the mill: its drill removed, moved to the other clamping, or changed by hand to one too thin', async () => {
    const { input: i, made } = await alu();
    const ops = made.setups[0].ops;
    const [small, four] = [drill(ops, 3)!, drill(ops, 4)!];
    /** No Ø8 feeds straight down in the counterbore, and it is still made (by a smaller mill going round in it). */
    const ramped = (r: ReturnType<typeof camProgram>) => {
      const now = r.setups[0].ops;
      expect(now.filter((o) => o.tool.diameter === 8 && inHole(o, -19, 4).some((p) => !p.side))).toEqual([]);
      expect(now.some((o) => o.kind === 'pocket' && o.tool.diameter < 8 && inHole(o, -19, 4).some((p) => p.side))).toBe(true);
      expect(r.check.collisions).toBe(0);
    };
    // The Ø3 drill's operation removed (made again without it): solid under the counterbore.
    ramped(camProgram({ ...i, skip: [small.key!] }));
    // Its holes drilled in the turned-over clamping instead: not there yet when the counterbore is cut.
    const moved = camProgram({ ...i, moves: [{ from: 'Z+', code: small.tool.code, to: 'Z-' }] });
    expect(moved.setups[1].ops.some((o) => o.kind === 'drill' && o.tool.diameter === 3)).toBe(true);
    ramped(moved);
    // A Ø2 put in its place by hand: under a third of the Ø8, too thin a hole for the mill's centre.
    ramped(camProgram({ ...i, swaps: [{ side: 'Z+', from: small.tool.code, to: { d: 2, l: 40 } }] }));
    // The Ø4 hole's drill changed by hand to a Ø3.5: a drill put in by hand only drills, nothing flattens after it.
    const thin = camProgram({ ...i, swaps: [{ side: 'Z+', from: four.tool.code, to: { d: 3.5, l: 50 } }] });
    for (const o of thin.setups[0].ops.filter((q) => q.kind === 'pocket' || q.kind === 'finish')) expect(inHole(o, -7, 2.1)).toEqual([]);
  }, 900_000);
  // "Ø6 and Ø8 through holes on pin plates: the engineers pilot-drill, then plunge the end mill of the hole's Ø (14 of
  // 14)": "do as you recommend"; then (2026-12-03) "6 and 8 holes are not holes that are supposed to be exactly that
  // diameter, but its preferable for the app to find a tool that will exactly drill that hole with 6 or 8 diameter
  // drills". On rule-pin-plate (centred, along Y 0): Ø6 at X -18, Ø8 at X -3, the Ø3 pin hole at X 11, Ø10 at X 21,
  // through 12 mm. The shop's FH tools have a Ø6 drill and no Ø8 one.
  it('drills a pin plate’s Ø6 and Ø8 through holes with the drill of their Ø, else a pilot drill and the end mill of their Ø straight down it; on another part, as before', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-pin-plate.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
    const asked = (edits: Partial<CamInput> = {}): CamInput => ({ material: 'FH', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw, ...edits });
    const plate = (edits: Partial<CamInput> = {}) => camProgram(asked(edits));
    const r = plate({ partType: 'pinPlate' });
    sound(r);
    expect(r.check.pieces.filter((p) => p.kind === 'left')).toEqual([]);
    expect(r.missing).toEqual([]);
    const ops = r.setups[0].ops;
    const firstMill = ops.findIndex((o) => o.kind === 'pocket');
    // The Ø6: its own drill right through, no pilot, no mill down it.
    expect(drilledTo(drill(ops, 6)!, -18)).toBeLessThan(-12);
    expect([drill(ops, 5.4), plunge(ops, 6, -18)]).toEqual([undefined, undefined]);
    for (const o of ops.filter((q) => q.kind === 'pocket')) expect(inHole(o, -18, 3.1)).toEqual([]);
    // The Ø8, no drill of its Ø: the pilot (the largest drill of 0.68 to 0.9 x the hole's Ø) right through, its point past
    // the bottom, with the other drills before the first mill.
    const p = drill(ops, 7)!;
    expect(p, 'Ø7 pilot').toBeDefined();
    expect(drilledTo(p, -3)).toBeCloseTo(-(12 + 0.3 * 7 + 0.5), 2);
    expect(ops.indexOf(p)).toBeLessThan(firstMill);
    // Then the end mill of the hole's Ø straight down the pilot, 0.5 mm past the part's bottom (its flat end in the stock
    // under the part, above the pilot's point), nothing sideways; no other mill in the hole.
    const mill = plunge(ops, 8, -3)!;
    expect(mill, 'Ø8 down the pilot').toBeDefined();
    expect(feeds(mill).every((q) => !q.side)).toBe(true);
    expect(Math.min(...feeds(mill).map((q) => q.z))).toBeCloseTo(-12.5, 3);
    expect(ops.indexOf(mill)).toBeGreaterThan(ops.indexOf(p));
    for (const o of ops.filter((q) => q.kind === 'pocket' && q !== mill)) expect(inHole(o, -3, 4 - o.tool.diameter / 2 + 0.05)).toEqual([]);
    // The pin hole and the Ø10 as before: the pin's drill, the Ø10 drill, no mill in either.
    expect(ops.find((o) => o.purpose === 'pinHoles')!.tool.diameter).toBe(2.96);
    expect(drill(ops, 10)).toBeDefined();
    for (const o of ops.filter((q) => q.kind === 'pocket')) expect([...inHole(o, 11, 1.6), ...inHole(o, 21, 5.1)]).toEqual([]);
    // The Ø7 pilot deleted from the program as made (its one hole): the Ø8 that goes down it locks.
    const gone = editProgram(asked({ partType: 'pinPlate' }), r, { [p.key!]: { offParts: [0] } });
    expect(gone.setups[0].ops.filter((o) => o.orderLocked !== undefined).map((o) => o.key)).toEqual([mill.key]);
    // The pilot's operation removed and the program made again: no mill goes down where nothing is drilled.
    const less = plate({ partType: 'pinPlate', skip: [p.key!] });
    expect(less.setups[0].ops.filter((o) => o.kind === 'pocket' && inHole(o, -3, 4).length > 0)).toEqual([]);
    expect(drill(less.setups[0].ops, 6)).toBeDefined();
    // The Ø8 hole made in the turned-over clamping instead (its pilot's hole moved there): the plate lies on its parallels,
    // no stock under the hole for a flat end to stop in. As before there: no pilot, no plunge.
    const turned = plate({ partType: 'pinPlate', moves: [{ from: 'Z+', code: p.tool.code, to: 'Z-' }] });
    expect(turned.setups[0].ops.filter((o) => o.kind !== 'face' && [...inHole(o, -3, 4.1), ...(o.kind === 'drill' && Math.abs(drilledTo(o, -3)) > 0 ? [o] : [])].length > 0)).toEqual([]);
    expect(drill(turned.setups[1].ops, 7)).toBeUndefined();
    expect(turned.check.collisions).toBe(0);
    // The same plate as any other part: its holes are no fit holes. The Ø6 drilled Ø6, the Ø8 milled round as before.
    const other = plate().setups[0].ops;
    expect(drill(other, 6)).toBeDefined();
    expect([drill(other, 5.4), drill(other, 7), plunge(other, 6, -18), plunge(other, 8, -3)]).toEqual([undefined, undefined, undefined, undefined]);
    expect(other.some((o) => o.kind === 'pocket' && o.tool.diameter < 8 && inHole(o, -3, 4).some((q) => q.side))).toBe(true);
  }, 900_000);
});

/*
 * 2026-12-03 (the owner's answers to the study): finishing the operator asks for part by part, each off unless asked.
 */
describe('planner rules (the 27-part study, 2026-12-03): finishing asked for', () => {
  const all = (r: ReturnType<typeof camProgram>) => r.setups.flatMap((s) => s.ops);
  // 40 x 40 x 15, a 36 x 36 pocket 12 deep: 2 mm walls.
  const cage = heightPart(Array.from({ length: 40 }, (_, j) => Array.from({ length: 40 }, (_, i) => (i >= 2 && i < 38 && j >= 2 && j < 38 ? 3 : 15))));
  const made = (tris: Float32Array, edits: Partial<CamInput>) => camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 44, 20], orient: { side: 'Z+', spin: false }, ...edits });

  it('finishes a seal cage’s walls with one ring a level when asked (the trial), as gently as its three; no other part changes', () => {
    const three = made(cage, { partType: 'sealCage' });
    const one = made(cage, { partType: 'sealCage', oneRing: true });
    sound(one);
    const thin = (r: typeof one) => all(r).filter((o) => o.purpose === 'thinWalls');
    const cuts = (r: typeof one) => thin(r).flatMap((o) => o.lines).filter((l) => /^G0?1 /.test(l)).length;
    // The same tools finish the thin walls, in about a third of the moves (semi-finish, finish and spring pass were three).
    expect(thin(one).map((o) => o.tool.code)).toEqual(thin(three).map((o) => o.tool.code));
    expect(cuts(one)).toBeGreaterThan(0);
    expect(cuts(one)).toBeLessThan(0.5 * cuts(three));
    // As gently: the same depths a pass, the same feeds and spindle speeds along the thin walls.
    const words = (r: typeof one, w: RegExp) => [...new Set(thin(r).flatMap((o) => o.lines).flatMap((l) => l.match(w) ?? []))].sort();
    for (const w of [/Z-?[\d.]+/g, /F[\d.]+/g, /S\d+/g]) expect(words(one, w)).toEqual(words(three, w));
    // Everything before the finishing is the same program.
    const upTo = (r: typeof one) => r.setups.map((s) => s.ops.filter((o) => o.kind !== 'finish').map((o) => o.lines.join('\n')));
    expect(upTo(one)).toEqual(upTo(three));
    // Not asked: today's program; asked on another kind of part: nothing changes.
    expect(made(cage, { partType: 'sealCage', oneRing: false }).code).toBe(three.code);
    expect(made(cage, { partType: 'other', oneRing: true }).code).toBe(made(cage, { partType: 'other' }).code);
  }, 600_000);

  it('finishes the outline with one lap of the plain mill when asked, in aluminium: no pocket wall, no deeper grip; nothing in POM', () => {
    // 60 x 40 x 12, a 20 x 10 pocket 6 deep in its top (centred: the outline at X ±30, Y ±20).
    const plate = heightPart(Array.from({ length: 40 }, (_, j) => Array.from({ length: 60 }, (_, i) => (i >= 20 && i < 40 && j >= 15 && j < 25 ? 6 : 12))));
    const raw: [number, number, number] = [64, 44, 19];
    const off = made(plate, { raw });
    const on = made(plate, { raw, outlineLap: true });
    sound(on);
    expect(on.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
    // One finishing operation more, in the clamping that cuts the outline, after its roughing; every other operation as before.
    const names = (r: typeof on) => r.setups.map((s) => s.ops.filter((o) => o.kind !== 'finish').map((o) => `${o.name} ${o.tool.code}`));
    expect(names(on)).toEqual(names(off));
    expect(all(off).filter((o) => o.kind === 'finish')).toEqual([]);
    const laps = on.setups.map((s) => s.ops.filter((o) => o.kind === 'finish'));
    expect(laps.map((l) => l.length)).toEqual([1, ...on.setups.slice(1).map(() => 0)]);
    const lap = laps[0][0];
    const rough = on.setups[0].ops.find((o) => o.kind === 'pocket')!;
    expect(on.setups[0].ops.indexOf(lap)).toBeGreaterThan(on.setups[0].ops.indexOf(rough));
    // The plain mill of the roughing mill's Ø (the shop: SFH 16 roughs, SF 16 finishes).
    expect(lap.tool.type).toBe('SF');
    expect(lap.tool.diameter).toBe(rough.tool.diameter);
    // On the wall at size, all round the outside: its centre never nearer the part than its radius, and never in the pocket.
    const pts: number[][] = [];
    feedPoints(lap.lines, (x, y, z) => pts.push([x, y, z]));
    const near = Math.min(...pts.map(([x, y]) => Math.hypot(Math.max(Math.abs(x) - 30, 0), Math.max(Math.abs(y) - 20, 0))));
    expect(near).toBeGreaterThan(lap.tool.diameter / 2 - 0.005);
    expect(near).toBeLessThan(lap.tool.diameter / 2 + 0.005);
    // The whole outline, down to the roughing's lowest level: there too it passes its radius off each of the four sides
    // (the check cannot tell: 0.13 mm left on a wall is under its grid).
    let low = Infinity;
    feedPoints(rough.lines, (_x, _y, z) => (low = Math.min(low, z)));
    const deep = pts.filter((q) => q[2] < low + 0.005);
    for (const [k, half] of [[0, 30], [1, 20]]) {
      expect(Math.min(...deep.map((q) => q[k]))).toBeCloseTo(-half - lap.tool.diameter / 2, 2);
      expect(Math.max(...deep.map((q) => q[k]))).toBeCloseTo(half + lap.tool.diameter / 2, 2);
    }
    // The turned-over clamping is held as without it.
    expect(on.setups.map((s) => [s.side, s.grip, s.cale, s.physics.ok])).toEqual(off.setups.map((s) => [s.side, s.grip, s.cale, s.physics.ok]));
    // Not asked: today's program. POM (the engineers finish no outline there): the same program asked or not.
    expect(made(plate, { raw, outlineLap: false }).code).toBe(off.code);
    expect(made(plate, { raw, material: 'POM', outlineLap: true }).code).toBe(made(plate, { raw, material: 'POM' }).code);
  }, 600_000);

  it('deburrs the sharp edges round each clamping’s top face when asked, last, with the 90° graver (the shop’s ENTGRATEN: 0.3 deep, 0.2 off the edge)', () => {
    // 60 x 40 x 12 with two Ø8 holes through (centred: the outline at X ±30, Y ±20; the holes at X ±15, Y 0).
    const plate = plateWithHoles(60, 40, 12, [{ c: [15, 20], d: 8 }, { c: [45, 20], d: 8 }]);
    const raw: [number, number, number] = [64, 44, 19];
    const off = made(plate, { raw });
    const on = made(plate, { raw, deburr: true });
    sound(on);
    // A 0.1 mm break of an edge the model draws sharp: within what the exact check reads as the model's own surface.
    expect(on.notes.filter((n) => n.key === 'cutInto')).toEqual([]);
    expect(on.missing).toEqual(off.missing);
    // One operation more a clamping, its last; every other operation as before, the part held as before.
    const but = (r: typeof on) => r.setups.map((s) => s.ops.filter((o) => o.name !== 'ENTGRATEN').map((o) => o.lines.join('\n')));
    expect(but(on)).toEqual(but(off));
    expect(all(off).some((o) => o.name === 'ENTGRATEN')).toBe(false);
    expect(on.setups.map((s) => [s.side, s.grip, s.cale, s.physics.ok])).toEqual(off.setups.map((s) => [s.side, s.grip, s.cale, s.physics.ok]));
    expect(on.setups).toHaveLength(2);
    for (const s of on.setups) {
      const last = s.ops[s.ops.length - 1];
      expect(last.name, s.side).toBe('ENTGRATEN');
      expect(last.tool.type).toBe('ST');
      // Round the outline and each hole's mouth: three passes, the tip 0.3 under the face.
      expect(last.lines.filter((l) => /^G01 Z-0\.3 F/.test(l))).toHaveLength(3);
      // 0.2 outside the outline's edge, 0.2 inside each hole's mouth, nowhere else, never deeper than 0.3.
      let [worst, lifted, n] = [0, 0, 0];
      feedPoints(last.lines, (x, y, z) => {
        if (z > -0.2) return; // on its way down
        const out = Math.hypot(Math.max(Math.abs(x) - 30, 0), Math.max(Math.abs(y) - 20, 0));
        const hole = Math.min(Math.hypot(x - 15, y), Math.hypot(x + 15, y));
        worst = Math.max(worst, Math.min(Math.abs(out - 0.2), Math.abs(hole - 3.8)), -0.3 - z);
        n++;
        if (z > -0.299) lifted++;
      });
      expect(worst, s.side).toBeLessThan(0.02);
      // The exact check (A061) lifts a stretch a few hundredths where its 0.1 mm map reads the break as a cut (the break
      // sits at its limit): the pass runs at its depth all the same, but for short stretches.
      expect(lifted / n, s.side).toBeLessThan(0.25);
    }
    // Not asked: today's program.
    expect(made(plate, { raw, deburr: false }).code).toBe(off.code);
    // No 90° graver in the list: asked for as a chamfer's is, nothing cut in its place.
    const none = made(plate, { raw, deburr: true, exclude: catalog('ALU', []).filter((t) => t.type === 'ST').map((t) => t.code) });
    expect(all(none).some((o) => o.tool.type === 'ST')).toBe(false);
    expect(none.missing).toContainEqual(expect.objectContaining({ category: 'chanfrein', why: expect.objectContaining({ key: 'chamfer' }) }));
  }, 600_000);

  it('deburrs in the one graver visit of a clamping’s chamfers or lettering, never a chamfered edge or a letter; not in a side clamping of one or two mills', async () => {
    const at = (o: { lines: string[] }) => {
      const pts: number[][] = [];
      feedPoints(o.lines, (x, y, z) => z < -0.2 && pts.push([x, y, z]));
      return pts;
    };
    // Never deeper than 0.3; lifted by the exact check, where it is, by 0.05 at the most and on short stretches only.
    const depths = (o: { lines: string[] }) => {
      const zs = at(o).map((q) => q[2]);
      expect(Math.min(...zs)).toBeGreaterThan(-0.3005);
      expect(zs.filter((z) => z > -0.299).length / zs.length).toBeLessThan(0.25);
      expect(Math.max(...zs)).toBeLessThan(-0.199);
    };
    // 40 x 30 x 15, its two long top edges chamfered 0.5: the chamfers, then the deburring with their graver, straight on.
    const r = await plan('rule-chamfer-groove', { deburr: true });
    sound(r);
    const ops = r.setups[0].ops;
    const fase = ops.findIndex((o) => o.name === 'FASE');
    expect(fase).toBeGreaterThanOrEqual(0);
    expect(ops[fase + 1].name).toBe('ENTGRATEN');
    expect(ops[fase + 1].tool.code).toBe(ops[fase].tool.code);
    // Never along the two chamfered edges (Y ±14.5 to ±15): only the short ends there and the groove's rims.
    expect(at(ops[fase + 1]).length).toBeGreaterThan(0);
    expect(at(ops[fase + 1]).filter(([x, y]) => Math.abs(x) < 19.5 && Math.abs(y) > 14)).toEqual([]);
    depths(ops[fase + 1]);
    // The turned-over clamping (faced, nothing else) too; the two side clampings of two mills each not.
    expect(r.setups.map((s) => s.ops.filter((o) => o.name === 'ENTGRATEN').length)).toEqual([1, 1, 0, 0]);
    // 60 x 30 x 8 with "T L 1" engraved in its top (centred: X -25 to -12.2, Y ±2.5): after the engraving, same graver,
    // and no pass round a letter's groove (0.6 wide: the graver's own cut).
    const l = await plan('rule-lettered', { deburr: true });
    const top = l.setups[0].ops;
    const engraved = top.findIndex((o) => o.purpose === 'engrave');
    expect(top[engraved + 1].name).toBe('ENTGRATEN');
    expect(top[engraved + 1].tool.code).toBe(top[engraved].tool.code);
    expect(at(top[engraved + 1]).filter(([x, y]) => x > -25.6 && x < -11.6 && Math.abs(y) < 3.1)).toEqual([]);
    depths(top[engraved + 1]);
    expect(l.check.collisions).toBe(0);
    expect(gougeOf(l.check)).toBe(0);
    // 40 x 30 x 20 with round bores Ø10 and Ø7 from the top, in aluminium: round their mouths too, no cut into the part.
    const b = await plan('rule-stepped-bore', { material: 'ALU', deburr: true });
    sound(b);
    expect(b.notes.filter((n) => n.key === 'cutInto')).toEqual([]);
    const passes = b.setups.flatMap((s) => s.ops).filter((o) => o.name === 'ENTGRATEN');
    expect(passes).toHaveLength(2);
    passes.forEach(depths);
  }, 600_000);
});

/*
 * 2026-12-03, the owner's answer ("ok") to "keep the one rest mill a clamping (A053) only where it costs no time": a
 * clamping planned again with one rest mill keeps it only when its levels mill no longer than in the usual plan.
 */
describe('planner rules (you, 2026-12-03): one rest mill a clamping only where it mills no longer', () => {
  it('keeps the usual mills where the one smallest would mill longer (cat-through-cutout in POM: the Ø8 and the Ø6, not the Ø6 alone)', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/cat-through-cutout.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
    const r = camProgram({ material: 'POM', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw });
    expect(r.check.collisions).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    // The Ø6 alone after the Ø20 took longer than the Ø8 then the Ø6 (the planner's own timing of the two plans).
    const mills = r.setups.map((s) => new Set(s.ops.filter((o) => o.kind === 'pocket').map((o) => o.tool.diameter)));
    expect(mills.some((m) => m.has(8) && m.has(6))).toBe(true);
  }, 600_000);
});
