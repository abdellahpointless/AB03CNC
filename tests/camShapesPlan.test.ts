import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, type CamInput } from '../src/lib/cam/program';
import { haasTools } from '../src/lib/defaultTools';
import { bounds } from '../src/lib/cam/geom';
import { exactFaces } from '../src/lib/cam/faces';
import { SIDES, sideFeatures } from '../src/lib/cam/features';
import { recognizeFaces, shapeEditable, shapeSize } from '../src/lib/cam/recognize';

/** Phase 3, step 1: every shape of a STEP model checked against the simulated program; one left uncut is named. */
const plan = async (name: string, material = 'MS', edits: Pick<CamInput, 'ignoreShapes' | 'moveShapes'> = {}) => {
  const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
  const b = bounds(tris);
  const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 8.5 : 4)) as [number, number, number];
  return camProgram({ material, tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw, ...edits });
};
const shapeNotes = (r: Awaited<ReturnType<typeof plan>>) => r.notes.filter((n) => n.key === 'shapeLeft' || n.key === 'shapeNoReach');

describe('the program against the model’s shapes', () => {
  it('a part it cuts whole: no shape named', async () => {
    const r = await plan('feat-pocket-hole');
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(shapeNotes(r)).toEqual([]);
  }, 120_000);
  it('holes at an angle: each named as no straight tool reaching it, the general undercut note dropped', async () => {
    const r = await plan('feat-tilted-holes');
    expect(shapeNotes(r).map(({ key, shape, size, side }) => ({ key, shape, size, side }))).toEqual([
      { key: 'shapeNoReach', shape: 'hole', size: 'Ø6 × 23.09', side: '' },
      { key: 'shapeNoReach', shape: 'hole', size: 'Ø5 × 8', side: '' },
    ]);
    expect(r.notes.some((n) => n.key === 'undercut')).toBe(false);
    // Each note points at its shape (the shapes list's index: the planner's order, as the page gets it).
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-tilted-holes.step')));
    const shapes = recognizeFaces(tris, faces).features;
    for (const n of shapeNotes(r)) expect({ kind: shapes[n.i!].kind, size: shapeSize(shapes[n.i!]), from: shapes[n.i!].from }).toEqual({ kind: n.shape, size: n.size, from: [] });
  }, 120_000);
  it('the shapes list (step 4): each shape’s sizes as named (A047)', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-countersinks.step')));
    expect(recognizeFaces(tris, faces).features.map((f) => `${f.kind} ${shapeSize(f)}`)).toEqual(['hole Ø6 × 8', 'hole Ø5 × 9.9', 'countersink Ø10 100°', 'hole Ø4 × 8.54', 'countersink Ø8 60°']);
    const c = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-chamfer-holes.step')));
    expect(recognizeFaces(c.tris, c.faces).features.map((f) => `${f.kind} ${shapeSize(f)}`)).toEqual(['hole Ø6 × 15', 'hole Ø8 × 14', 'countersink Ø10 90°', 'chamfer 1 × 45°']);
  }, 60_000);
  it('a blind T-slot: its wings (no T-slot cutter here) named on the T-slot', async () => {
    const [n] = shapeNotes(await plan('feat-blind-t-slot'));
    expect({ key: n.key, shape: n.shape, size: n.size, side: n.side }).toEqual({ key: 'shapeLeft', shape: 'tslot', size: '40 × 14 × 12', side: 'Z+' });
    expect(n.mm3).toBeGreaterThan(1800);
  }, 120_000);
});

describe('which face goes up first when none was picked (you, 2026-12-03)', () => {
  // The three plates of tests/camLayouts.test.ts: the bottom is the busier face (two pockets, a blind hole).
  const first = async (name: string) => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
    const r = camProgram({ material: 'POM', tools: haasTools, brand: 'HAAS', tris, faces, raw });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    return r.setups[0].side;
  };
  it('a through hole’s counterbore: its face, not the busier one', async () => {
    expect(await first('rule-counterbore-up')).toBe('Z+');
  }, 600_000);
  it.each(['rule-counterbore-blind', 'rule-countersink-far'])('a counterbore over a blind hole, a far countersink: the busier face as before (%s)', async (name) => {
    expect(await first(name)).toBe('Z-');
  }, 600_000);
});

describe('step 4: the shapes list', () => {
  it('each shape’s clampings, from what cut its faces: the step and the boss under the body in the second, the rest in the first', async () => {
    const r = await plan('step-foot-under-body', 'POM');
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/step-foot-under-body.step')));
    expect(recognizeFaces(tris, faces).features.map((f, i) => `${f.kind} ${r.check.made?.[i]?.join(',')}`)).toEqual(['hole 0', 'countersink 0', 'step 1', 'boss 1', 'notch 0']);
  }, 180_000);
});

describe('step 4: a shape ignored or made in another clamping (you)', () => {
  // feat-pocket-hole: 0 the Ø6 hole through the pocket's floor (from Z+ and Z-), 1 the pocket (from Z+).
  const ops = (r: Awaited<ReturnType<typeof plan>>) => r.setups.map((s) => `${s.side}: ${s.ops.map((o) => o.name).join(' ')}`);
  it('the pocket ignored: not milled, what stays in it accepted and not named; the hole still drilled', async () => {
    const r = await plan('feat-pocket-hole', 'POM', { ignoreShapes: [1] });
    expect(ops(r)).toEqual(['Z+: PLAN BOHREN_6MM FRAESEN_20MM', 'Z-: PLAN']);
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(r.check.pieces).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(shapeNotes(r)).toEqual([]);
    expect(r.check.made).toEqual([[0], []]);
  }, 180_000);
  it('the hole ignored: not drilled', async () => {
    const r = await plan('feat-pocket-hole', 'POM', { ignoreShapes: [0] });
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.purpose === 'drill')).toBe(false);
    expect(r.check.pieces).toEqual([]);
    expect(r.check.made).toEqual([[], [0]]);
  }, 180_000);
  it('the hole made with Z- up: drilled in the second clamping, the first keeps it as stock', async () => {
    const r = await plan('feat-pocket-hole', 'POM', { moveShapes: [{ i: 0, to: 'Z-' }] });
    expect(r.setups[0].ops.some((o) => o.purpose === 'drill')).toBe(false);
    expect(r.setups[1].ops.some((o) => o.purpose === 'drill')).toBe(true);
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(r.check.collisions).toBe(0);
    expect(r.check.made).toEqual([[1], [0]]);
  }, 180_000);
  it('a hole and its countersink go together: ignored, neither is drilled nor sunk; moved, only to a side both are reached from', async () => {
    // step-foot-under-body: 0 the Ø4.5 hole (from Z+ and Z-), 1 its countersink (from Z+ only).
    const r = await plan('step-foot-under-body', 'POM', { ignoreShapes: [0] });
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.purpose === 'drill' || o.purpose === 'chamfer')).toBe(false);
    expect(r.check.pieces).toEqual([]);
    expect(r.check.collisions).toBe(0);
    // Moved to Z-: its countersink is not reached from there, so neither moves.
    const m = await plan('step-foot-under-body', 'POM', { moveShapes: [{ i: 0, to: 'Z-' }] });
    expect(m.setups[0].ops.some((o) => o.purpose === 'drill')).toBe(true);
    expect(m.setups[0].ops.some((o) => o.purpose === 'chamfer')).toBe(true);
    expect(m.check.made?.[0]).toEqual([0]);
  }, 240_000);
  it('only inside shapes: one on the outline (a step, a notch, a boss) is made as planned, whatever is asked', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/step-foot-under-body.step')));
    const b = bounds(tris);
    expect(recognizeFaces(tris, faces).features.map((f) => `${f.kind} ${shapeEditable(f, b)}`)).toEqual(['hole true', 'countersink true', 'step false', 'boss false', 'notch false']);
    // The notch asked to be ignored, and to be made in a side it is not reached from: neither is.
    const r = await plan('step-foot-under-body', 'POM', { ignoreShapes: [4], moveShapes: [{ i: 0, to: 'X+' }] });
    expect(r.setups.map((s) => s.side)).toEqual(['Z+', 'Z-']);
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(r.check.made?.[4]).toEqual([0]);
  }, 180_000);
});

describe('phase 3: holes from the shapes, a ball end mill for round 3D shapes', () => {
  it('3.2: a keyway’s round end is no hole (the cylinder finder took it for one); a hole a slot cuts in two is drilled whole', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-open-slots.step')));
    const exact = exactFaces(tris, faces);
    const shapes = recognizeFaces(tris, faces, exact).features;
    const z = SIDES.find((x) => x.name === 'Z+')!;
    expect(sideFeatures(tris, z, false, undefined, exact).holes.length).toBeGreaterThan(0);
    expect(sideFeatures(tris, z, false, undefined, exact, shapes).holes).toEqual([]);
    const r = await plan('feat-slot-cross-holes');
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(shapeNotes(r)).toEqual([]);
  }, 600_000);
  it('3.4: the ball’s recess cut by a ball end mill, nothing cut that the part has; round the cone pin in its tight pocket as far as the ball goes, the rest (and the taper) named', async () => {
    // POM: HAAS-1's ball end mills are the plastics' (its aluminium tools have none).
    const r = await plan('feat-cones-balls', 'POM');
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.purpose === 'slope' && o.name.startsWith('KUGEL'))).toBe(true);
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
    expect(shapeNotes(r).map((n) => n.shape).sort()).toEqual(['cone', 'taper']);
  }, 180_000);
});

describe('the graver (FASE)', () => {
  it('a faceted chamfer\'s bands that share a foot: each loop cut once, nothing cut into the part', async () => {
    const r = await plan('feat-chamfer-holes', 'POM');
    const fase = r.setups.flatMap((s) => s.ops.filter((o) => o.name === 'FASE'));
    // Each pass: from its plunge to the next lift; no two the same.
    const passes = fase.flatMap((o) => o.lines.join('\n').split(/\nG00 Z/).map((p) => p.split('\n').filter((l) => /^G01 [XY]/.test(l)).join(' ')).filter(Boolean));
    expect(new Set(passes).size).toBe(passes.length);
    expect(r.check.match).toBeGreaterThan(0.999);
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
  }, 180_000);
});

describe('the owner’s tool rules (2026-11-28)', () => {
  it('countersinks of 60° and 100°: made with the 90° graver, the difference accepted, nothing named', async () => {
    const r = await plan('feat-countersinks', 'POM');
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.name === 'FASE')).toBe(true);
    expect(r.setups.some((s) => s.sunk?.length)).toBe(true);
    expect(r.check.pieces).toEqual([]);
    expect(shapeNotes(r)).toEqual([]);
  }, 180_000);
  it('aluminium: no ball end mill asked for, no ball shape cut (the admin adds one to have them)', async () => {
    const r = await plan('feat-cones-balls', 'ALU');
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.name.startsWith('KUGEL'))).toBe(false);
    expect(r.missing.some((m) => m.category === 'fraise boule')).toBe(false);
  }, 180_000);
  it('aluminium with a ball end mill for it (an admin added one): the ball shapes cut with it', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-cones-balls.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 8.5 : 4)) as [number, number, number];
    const ball = { id: 'alu-ball', number: 99, category: 'fraise boule' as const, description: 'Fraise boule ALU', diameter: 6, length: 40, materials: ['ALU' as const] };
    const r = camProgram({ material: 'ALU', tools: [...haasTools, ball], brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw });
    expect(r.setups.flatMap((s) => s.ops).some((o) => o.name.startsWith('KUGEL') && o.tool.number === 99)).toBe(true);
    expect(r.check.pieces.filter((p) => p.kind === 'cut')).toEqual([]);
  }, 180_000);
});
