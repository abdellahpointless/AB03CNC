import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, editProgram, gougeOf, unreachedChamfers, type CamInput } from '../src/lib/cam/program';
import { haasTools } from '../src/lib/defaultTools';
import { catalog } from '../src/lib/cam/tools';
import { bounds } from '../src/lib/cam/geom';
import { feedPoints } from '../src/lib/cam/depthCheck';
import { heightPart, plateWithHoles } from './heightPart';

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
    // Two slots 5 wide, their round ends drilled first with the largest drill under 5 (A056). Centred: the short one's
    // ends at X -16 and -10.8 (5.2 apart), the long one's at X 2 and 11.
    const drill = ops.findIndex((o) => o.purpose === 'drill');
    expect(ops[drill].tool.diameter).toBeGreaterThanOrEqual(4.8);
    expect(ops[drill].tool.diameter).toBeLessThan(5);
    const at = new Set<number>();
    feedPoints(ops[drill].lines, (x) => at.add(Math.round(x * 10) / 10));
    // Both ends of the short one were drilled: 0.3 mm left between the two holes, the second drill running into the first.
    expect([...at].filter((x) => x < -5)).toHaveLength(1);
    expect([...at].filter((x) => x > -5).sort((p, q) => p - q)).toEqual([2, 11]);
    // The slot's mill makes the end not drilled (nothing left there: above), after the drill.
    expect(ops.findIndex((o) => o.kind === 'pocket' && o.purpose !== 'outline')).toBeGreaterThan(drill);
  }, 600_000);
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
