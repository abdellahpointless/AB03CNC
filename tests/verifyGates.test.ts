import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, type CamInput } from '../src/lib/cam/program';
import { haasTools } from '../src/lib/defaultTools';
import { bounds } from '../src/lib/cam/geom';
import { runGates } from '../src/lib/verify/gates';

/*
 * The owner's brief's gates I1-I6 (src/lib/verify/gates.ts) on a real plan: a clean part passes every one, and each gate
 * catches the defect it is for when one is put into a copy of that plan.
 */

let input: CamInput;
let plan: ReturnType<typeof camProgram>;
const copy = () => structuredClone(plan) as typeof plan;

beforeAll(async () => {
  const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-notch-arc.step')));
  const b = bounds(tris);
  const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
  input = { material: 'ALU', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw };
  plan = camProgram(input);
}, 600_000);

describe('the brief’s gates on a planned program', () => {
  it('pass every gate on a part planned clean', () => {
    const g = runGates(input, plan);
    for (const id of ['I1', 'I2', 'I3', 'I4', 'I5', 'I6'] as const) expect(g.gates[id].detail, id).toEqual([]);
    expect(g.blocked).toBe(false);
  });

  it('I1 blocks a cut into the part deeper than 0.02 mm, not a shallower one', () => {
    const deep = copy();
    deep.notes.push({ key: 'cutInto', setup: 1, d: 0.05, used: 4 });
    expect(runGates(input, deep).gates.I1.pass).toBe(false);
    const shallow = copy();
    shallow.notes.push({ key: 'cutInto', setup: 1, d: 0.02, used: 4 });
    expect(runGates(input, shallow).gates.I1.pass).toBe(true);
  });

  it('I3 blocks a tool deeper than the part’s bottom and the 1 mm breakthrough', () => {
    const r = copy();
    const s = r.setups[0];
    const mill = s.ops.find((o) => o.purpose === 'outline' || o.purpose === 'rough')!;
    let low = Infinity;
    for (const l of mill.lines) for (const m of l.matchAll(/Z(-?[\d.]+)/g)) low = Math.min(low, Number(m[1]));
    mill.lines = [...mill.lines, `G01 Z${(low - 3).toFixed(3)} F300.`];
    const g = runGates(input, r);
    expect(g.gates.I3.pass).toBe(false);
    expect(g.blocked).toBe(true);
  });

  it('I4 blocks a collision, a misplaced part, a clamping the vise does not hold', () => {
    const a = copy();
    a.check.collisions = 1;
    expect(runGates(input, a).gates.I4.pass).toBe(false);
    const b = copy();
    b.setups[1].physics = { ...b.setups[1].physics, ok: false };
    expect(runGates(input, b).gates.I4.pass).toBe(false);
  });

  it('I5 blocks stock left that no reason explains; a shape flagged with a reason explains it', () => {
    const r = copy();
    r.check.pieces = [...r.check.pieces, { kind: 'left', mm3: 5, min: [500, 500, 500], max: [501, 501, 501], move: null }];
    const g = runGates(input, r);
    expect(g.gates.I5.pass).toBe(false);
    expect(g.unexplainedMm3).toBeCloseTo(5);
  });

  it('I6 blocks a shape left with stock and no reason; a clamping list the check missed is no silence', () => {
    const r = copy();
    r.check.made = (r.check.made ?? []).map(() => []);
    expect(runGates(input, r).gates.I6.pass).toBe(true);
    r.notes.push({ key: 'shapeLeft', shape: 'hole', i: 0, mm3: 3 });
    expect(runGates(input, r).gates.I6.pass).toBe(false);
    expect(runGates({ ...input, ignoreShapes: [0] }, r).gates.I6.pass).toBe(true);
  });

  it('I2 blocks a hole cut from a side that does not face it', () => {
    const r = copy();
    const shapes = r.check.made ?? [];
    expect(shapes.length).toBeGreaterThan(0);
    // Every shape said to be cut by every clamping: the bottom-only half hole then also by the top one.
    r.check.made = shapes.map(() => r.setups.map((_, k) => k));
    expect(runGates(input, r).gates.I2.pass).toBe(false);
  });
});
