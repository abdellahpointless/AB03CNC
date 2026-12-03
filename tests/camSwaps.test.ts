import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, editProgram, gougeOf, type CamInput, type CamOp } from '../src/lib/cam/program';
import { catalog, cutData, LIBRARY, MILLS, swapKeepsPath, type CamTool } from '../src/lib/cam/tools';
import type { ToolDb } from '../src/lib/cam/toolDb';
import { haasTools } from '../src/lib/defaultTools';
import { bounds } from '../src/lib/cam/geom';
import { feedPoints } from '../src/lib/cam/depthCheck';
import { plateWithBlindHole, plateWithHoles } from './heightPart';

/*
 * You (2026-12-03): a tool changed to another diameter gets its path planned again for it, and a drill just drills
 * (CamInput.swaps). On the synthetic parts (tools/test-part): a 30 x 20 pocket 8 deep with R3 corners and a Ø6 hole
 * through its floor (feat-pocket-hole: the outline and the pocket's middle by the big mill, its ends and corners by a Ø6,
 * the hole by a Ø6 drill), a blind Ø6 hole drawn with its point (feat-countersinks), a Ø11 counterbore from the back
 * over a Ø6.6 hole (cat-back-counterbore) and a Ø10 one open at the part's edge (feat-counterbore-break); and two plates
 * (tests/heightPart.ts) in aluminium: a flat-bottomed blind Ø3 hole, a Ø5 and a Ø3.2 hole through.
 * Tools are named by type and Ø only, each looked up in the catalogue as the planner has it.
 */

type Plan = ReturnType<typeof camProgram>;
const made = new Map<string, Promise<Plan>>();
const model = async (name: string) => {
  const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
  const b = bounds(tris);
  const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
  return { material: 'POM', tools: haasTools, brand: 'HAAS' as const, orient: { side: 'Z+', spin: false }, tris, faces, raw };
};
const plan = async (name: string, edits: Partial<CamInput> = {}) => camProgram({ ...(await model(name)), ...edits });
/** The part as the planner makes it on its own (once a test file: the tests compare against it). */
const asMade = (name: string, edits: Partial<CamInput> = {}, key = name) => made.get(key) ?? made.set(key, plan(name, edits)).get(key)!;

const opsOf = (r: Plan, side: string) => r.setups.find((s) => s.side === side)!.ops;
const isMill = (o: CamOp) => MILLS.includes(o.tool.type) && o.kind !== 'face';
const toolOf = (r: Plan, side: string, type: string, d: number) => opsOf(r, side).find((o) => o.tool.type === type && Math.abs(o.tool.diameter - d) < 0.01 && o.kind !== 'face')!.tool;
/** A tool of the shop of that type and Ø (the longest), as the page hands one to the planner. */
const shop = (list: CamTool[], type: string, d: number) => {
  const t = list.filter((x) => x.type === type && Math.abs(x.diameter - d) < 0.01).sort((a, b) => b.length - a.length)[0];
  return { code: t.code, d: t.diameter, l: t.length };
};
const swapNotes = (r: Plan) => r.notes.filter((n) => n.key.startsWith('swap'));
const points = (o: CamOp) => {
  const out: [number, number, number][] = [];
  feedPoints(o.lines, (x, y, z) => out.push([x, y, z]));
  return out;
};
/** A drilling operation's holes: each cycle line's X, Y and depth. */
const cycles = (o: CamOp) => o.lines.flatMap((l) => (/G(81|83|73)\b/.test(l) ? [{ x: Number(/X(-?[\d.]+)/.exec(l)![1]), y: Number(/Y(-?[\d.]+)/.exec(l)![1]), z: Number(/Z(-?[\d.]+)/.exec(l)![1]) }] : []));
/** No feed move at all but its cycles' own: not one G01, G02 or G03 word outside a comment. */
const onlyDrills = (o: CamOp) => !o.lines.some((l) => /\bG0?[123]\b/.test(l.replace(/\(.*?\)/g, '')));
/** The same clampings, the same blank: a swap never chooses the plan. */
const sameLayout = (r: Plan, base: Plan) => {
  expect(r.setups.map((s) => s.side)).toEqual(base.setups.map((s) => s.side));
  expect(r.centred).toBe(base.centred);
  expect(r.blank).toEqual(base.blank);
};
// feat-pocket-hole in its clamping's frame (the part centred, its top at Z0): the pocket 30 x 20 round the middle, R3.
/** How far inside the pocket's wall a point is (mm; under 0: outside it). */
const offWall = (x: number, y: number) => {
  const [qx, qy] = [Math.abs(x) - 12, Math.abs(y) - 7];
  return 3 - (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0));
};
const inHole = (p: number[], r: number, under: number) => p[2] < under && Math.hypot(p[0], p[1]) < r;
/** A depth as the program writes it (three decimals). */
const z3 = (v: number) => Math.round(v * 1000) / 1000;

describe('a mill changed to one of another Ø: its path planned for it (you, 2026-12-03)', () => {
  it('a Ø8 for the pocket’s Ø6: its own radius off the walls, nothing cut out of the part, the R3 corners left to a smaller mill', async () => {
    const base = await asMade('feat-pocket-hole');
    const from = toolOf(base, 'Z+', 'SF', 6);
    const r = await plan('feat-pocket-hole', { swaps: [{ side: 'Z+', from: from.code, to: { d: 8, l: 40 } }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    const ops = opsOf(r, 'Z+');
    expect(ops.some((o) => o.tool.code === from.code)).toBe(false);
    const op = ops.find((o) => isMill(o) && o.tool.diameter === 8)!;
    // A tool typed by hand: of the old one's type, in no machine, a T number no other tool of the program has.
    expect(op.tool).toMatchObject({ type: 'SF', diameter: 8, length: 40, inMachine: false, template: null });
    expect(op.tool.code.endsWith('_HAND')).toBe(true);
    expect(op.tool.number).toBeLessThanOrEqual(99);
    expect(haasTools.some((t) => t.number === op.tool.number)).toBe(false);
    expect(r.setups.flatMap((s) => s.ops).filter((o) => o.tool.number === op.tool.number).every((o) => o.tool === op.tool)).toBe(true);
    // Its cutting data is what the planner gives a Ø8 of that type, not the Ø6's.
    expect(op.cut.ae).toBe(cutData(op.tool, 'pocket', 'POM').ae);
    expect(op.cut.ae).toBeGreaterThan(opsOf(base, 'Z+').find((o) => o.tool === from)!.cut.ae);
    // Every feed move in the pocket stays its radius off the walls (the rings start 0.02 in).
    const inside = points(op).filter((p) => p[2] < -0.01);
    expect(inside.length).toBeGreaterThan(100);
    expect(Math.min(...inside.map((p) => offWall(p[0], p[1])))).toBeGreaterThanOrEqual(4 - 0.02 - 1e-3);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
    expect(gougeOf(r.check)).toBe(0);
    // What a Ø8 cannot enter (the R3 corners): a smaller mill after it goes nearer the walls there, or it is said left.
    const smaller = ops.filter((o) => isMill(o) && o.tool.diameter < 8 && ops.indexOf(o) > ops.indexOf(op));
    const taken = smaller.some((o) => points(o).some((p) => p[2] < -0.01 && offWall(p[0], p[1]) < 4 - 0.5));
    const said = r.notes.some((n) => n.key === 'shapeLeft') || r.missing.some((m) => m.why.key === 'narrow') || r.check.pieces.some((p) => p.kind === 'left');
    expect(taken || said).toBe(true);
  }, 600_000);

  it('a Ø4 for it: another path, as near the walls as its own radius, more passes; nothing cut out of the part', async () => {
    const base = await asMade('feat-pocket-hole');
    const from = toolOf(base, 'Z+', 'SF', 6);
    const was = opsOf(base, 'Z+').filter((o) => o.tool === from);
    const r = await plan('feat-pocket-hole', { swaps: [{ side: 'Z+', from: from.code, to: { d: 4, l: 40 } }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    const ops = opsOf(r, 'Z+').filter((o) => isMill(o) && o.tool.diameter === 4);
    expect(ops).toHaveLength(was.length);
    expect(opsOf(r, 'Z+').some((o) => o.tool.code === from.code)).toBe(false);
    const [now, before] = [ops.flatMap(points).filter((p) => p[2] < -0.01), was.flatMap(points).filter((p) => p[2] < -0.01)];
    // Planned for its radius: 2 mm off the walls where the Ø6 ran 3 mm off them (the old path would stay 3 off).
    expect(Math.min(...now.map((p) => offWall(p[0], p[1])))).toBeGreaterThanOrEqual(2 - 0.02 - 1e-3);
    expect(Math.min(...now.map((p) => offWall(p[0], p[1])))).toBeLessThan(2.1);
    expect(Math.min(...before.map((p) => offWall(p[0], p[1])))).toBeGreaterThanOrEqual(3 - 0.02 - 1e-3);
    // A narrower tool: more of it (its own step-over and depth).
    expect(now.length).toBeGreaterThan(before.length);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
    expect(gougeOf(r.check)).toBe(0);
  }, 600_000);
});

describe('a mill changed to an end mill of the shop of another Ø (picked in the list, the page’s usual way)', () => {
  for (const d of [8, 4])
    it(`the machine’s Ø${d} for the pocket’s Ø6: planned with its own cutting data, its radius off the walls, nothing cut out of the part`, async () => {
      const base = await asMade('feat-pocket-hole');
      const from = toolOf(base, 'Z+', 'SF', 6);
      // The machine's own of that Ø, the shortest: a tool the planner also has among its candidates.
      const tool = catalog('POM', haasTools).filter((x) => x.type === 'SF' && Math.abs(x.diameter - d) < 0.01 && x.inMachine).sort((p, q) => p.length - q.length)[0];
      const r = await plan('feat-pocket-hole', { swaps: [{ side: 'Z+', from: from.code, to: { code: tool.code, d: tool.diameter, l: tool.length } }] });
      sameLayout(r, base);
      expect(swapNotes(r)).toEqual([]);
      const ops = opsOf(r, 'Z+');
      expect(ops.some((o) => o.tool.code === from.code)).toBe(false);
      const mine = ops.filter((o) => o.tool.code === tool.code);
      expect(mine.length).toBeGreaterThan(0);
      // The shop's tool as it is: its own number, its own cutting data (never the Ø6's), each operation once.
      expect(mine.every((o) => o.tool.number === tool.number && o.tool.inMachine)).toBe(true);
      expect(mine.every((o) => o.cut.ae === cutData(tool, 'pocket', 'POM').ae)).toBe(true);
      expect(new Set(mine.map((o) => o.lines.join('\n'))).size).toBe(mine.length);
      const inside = mine.flatMap(points).filter((p) => p[2] < -0.01);
      expect(inside.length).toBeGreaterThan(100);
      expect(Math.min(...inside.map((p) => offWall(p[0], p[1])))).toBeGreaterThanOrEqual(d / 2 - 0.02 - 1e-3);
      expect(r.check.match).toBeGreaterThanOrEqual(0.99);
      expect(r.check.collisions).toBe(0);
      expect(gougeOf(r.check)).toBe(0);
    }, 600_000);
});

describe('a drill changed to a drill of another Ø: the same holes, drilled at its own Ø', () => {
  // The through hole: 20 mm of part, the drill's point 0.3 x its Ø and half a mm past it.
  for (const d of [8, 5])
    it(`a Ø${d} for the Ø6 through hole: one cycle at its centre, its point past the bottom, said on its tool, no X/Y feed`, async () => {
      const base = await asMade('feat-pocket-hole');
      const from = toolOf(base, 'Z+', 'SB', 6);
      expect(cycles(opsOf(base, 'Z+').find((o) => o.tool === from)!)).toEqual([{ x: 0, y: 0, z: -22.3 }]);
      const r = await plan('feat-pocket-hole', { swaps: [{ side: 'Z+', from: from.code, to: { d, l: 60 } }] });
      sameLayout(r, base);
      expect(swapNotes(r)).toEqual([]);
      const drills = opsOf(r, 'Z+').filter((o) => o.kind === 'drill');
      expect(drills).toHaveLength(1);
      const op = drills[0];
      expect(op.tool).toMatchObject({ type: 'SB', diameter: d, length: 60, inMachine: false });
      expect(cycles(op)).toEqual([{ x: 0, y: 0, z: z3(-(20 + 0.3 * d + 0.5)) }]);
      expect(onlyDrills(op)).toBe(true);
      expect(op.sizes).toEqual([{ d: 6, used: d }]);
      // The hole is the drill's alone: no mill goes into it under the pocket's floor to make it the drawn size.
      expect(opsOf(r, 'Z+').filter(isMill).some((o) => points(o).some((p) => inHole(p, 3, -8.05)))).toBe(false);
      // The rest of the clamping as it was.
      expect(opsOf(r, 'Z+').filter((o) => o.kind !== 'drill').map((o) => o.lines)).toEqual(opsOf(base, 'Z+').filter((o) => o.kind !== 'drill').map((o) => o.lines));
      expect(r.check.collisions).toBe(0);
      // Wider than drawn: the check shows what it cuts out of the part (never lifted clear of it: the user's call).
      if (d > 6) expect(gougeOf(r.check)).toBeGreaterThan(100);
      else expect(gougeOf(r.check)).toBe(0);
    }, 600_000);

  it('a blind hole drawn with its point: a smaller drill to its own point, a bigger one never deeper than drawn', async () => {
    const base = await asMade('feat-countersinks');
    const from = toolOf(base, 'Z+', 'SB', 6);
    // 8 mm deep, its drawn point 0.3 x Ø6 lower.
    expect(cycles(opsOf(base, 'Z+').find((o) => o.tool === from)!)).toEqual([{ x: 0, y: 0, z: -9.8 }]);
    for (const [d, z] of [[5, -9.5], [7, -9.8]]) {
      const r = await plan('feat-countersinks', { swaps: [{ side: 'Z+', from: from.code, to: { d, l: 60 } }] });
      const op = opsOf(r, 'Z+').find((o) => o.kind === 'drill' && o.tool.code.endsWith('_HAND'))!;
      expect(op.tool.diameter).toBe(d);
      expect(cycles(op)).toEqual([{ x: 0, y: 0, z }]);
      expect(onlyDrills(op)).toBe(true);
      expect(op.sizes).toEqual([{ d: 6, used: d }]);
      // The other drills' holes are theirs as before.
      expect(opsOf(r, 'Z+').filter((o) => o.kind === 'drill' && o !== op).map((o) => o.lines)).toEqual(opsOf(base, 'Z+').filter((o) => o.kind === 'drill' && o.tool !== from).map((o) => o.lines));
      expect(r.check.collisions).toBe(0);
    }
  }, 600_000);
});

describe('a drill put in by hand only drills; the spot drill, the face mill and the graver changed like any tool', () => {
  // 40 x 30 x 12 in aluminium, a Ø3 hole 6 deep drawn flat at its middle: spot drilled, drilled, its point flattened.
  const input = { tris: plateWithBlindHole(40, 30, 12, { c: [20, 15], d: 3, depth: 6, point: false }), material: 'ALU', tools: [], brand: 'HAAS' as const, raw: [44, 34, 17] as [number, number, number], orient: { side: 'Z+', spin: false } };
  const flat = () => made.get('flat hole') ?? made.set('flat hole', Promise.resolve().then(() => camProgram(input))).get('flat hole')!;

  it('a flat-bottomed blind hole: one cycle to its bottom, bigger or smaller, and no end mill flattens its point after it', async () => {
    const base = await flat();
    expect(opsOf(base, 'Z+').some((o) => o.purpose === 'flatten')).toBe(true);
    const from = opsOf(base, 'Z+').find((o) => o.kind === 'drill')!.tool;
    for (const d of [2.5, 3.5]) {
      const r = camProgram({ ...input, swaps: [{ side: 'Z+', from: from.code, to: { d, l: 50 } }] });
      sameLayout(r, base);
      expect(swapNotes(r)).toEqual([]);
      const op = opsOf(r, 'Z+').find((o) => o.kind === 'drill')!;
      expect(op.tool).toMatchObject({ type: 'SB', diameter: d, length: 50, inMachine: false });
      expect(cycles(op)).toEqual([{ x: 0, y: 0, z: -6 }]);
      expect(onlyDrills(op)).toBe(true);
      expect(op.sizes).toEqual([{ d: 3, used: d }]);
      expect(opsOf(r, 'Z+').some((o) => o.purpose === 'flatten')).toBe(false);
      expect(opsOf(r, 'Z+').filter(isMill).some((o) => points(o).some((p) => inHole(p, 2, -0.05)))).toBe(false);
      // Numbered as the hand editor numbers a typed tool, and written so in the program.
      expect(op.tool.number).toBe(99);
      expect(r.code).toMatch(/T99 M6/);
      expect(r.code).toMatch(/G43 H99 /);
      expect(r.check.collisions).toBe(0);
    }
  }, 600_000);

  it('the spot drill and the face mill: each its own depth and passes in that clamping, the other clamping’s as they were', async () => {
    const base = await flat();
    const [spot, face] = [opsOf(base, 'Z+').find((o) => o.kind === 'centre')!, opsOf(base, 'Z+').find((o) => o.kind === 'face')!];
    const r = camProgram({ ...input, swaps: [{ side: 'Z+', from: spot.tool.code, to: { d: 4, l: 40 } }, { side: 'Z+', from: face.tool.code, to: { d: 50, l: 30 } }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    const [spot2, face2] = [opsOf(r, 'Z+').find((o) => o.kind === 'centre')!, opsOf(r, 'Z+').find((o) => o.kind === 'face')!];
    // The spot 0.8 x the smaller radius deep (the hole's 1.5 mm under a Ø4 spot drill's 2).
    expect(spot2.tool).toMatchObject({ type: spot.tool.type, diameter: 4, length: 40, inMachine: false });
    expect(cycles(spot2)).toEqual([{ x: 0, y: 0, z: -1.2 }]);
    // A Ø50 over the 34 mm blank: one pass where the smaller face mill took more.
    expect(face2.tool).toMatchObject({ type: 'MK', diameter: 50, length: 30, inMachine: false });
    expect(face2.lines.length).toBeLessThan(face.lines.length);
    expect(new Set([spot2.tool.number, face2.tool.number])).toEqual(new Set([99, 98]));
    expect(opsOf(r, 'Z-').map((o) => o.lines)).toEqual(opsOf(base, 'Z-').map((o) => o.lines));
    expect(opsOf(r, 'Z-').some((o) => o.tool.code === face.tool.code)).toBe(true);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
    expect(gougeOf(r.check)).toBe(0);
  }, 600_000);

  it('a graver of another Ø chamfers in the old one’s place, which does not come back for a spare pass', async () => {
    const base = await asMade('feat-countersinks');
    const from = opsOf(base, 'Z+').find((o) => o.tool.type === 'ST')!.tool;
    for (const d of [from.diameter - 2, from.diameter + 2]) {
      const r = await plan('feat-countersinks', { swaps: [{ side: 'Z+', from: from.code, to: { d, l: 40 } }] });
      sameLayout(r, base);
      expect(swapNotes(r)).toEqual([]);
      const gravers = opsOf(r, 'Z+').filter((o) => o.tool.type === 'ST');
      expect(gravers.length).toBeGreaterThan(0);
      expect(gravers.every((o) => o.tool.diameter === d && o.tool.code.endsWith('_HAND'))).toBe(true);
      expect(r.check.match).toBeGreaterThanOrEqual(0.99);
      expect(r.check.collisions).toBe(0);
      expect(gougeOf(r.check)).toBe(0);
    }
  }, 600_000);
});

describe('a mill changed to a drill: it drills the round holes that mill made, nothing else', () => {
  // No Ø6 drill in the shop: the hole is milled, by the Ø6 that also makes the pocket's ends and corners.
  const noDrill: ToolDb = { POM: Object.fromEntries(LIBRARY.POM.filter((t) => t.type === 'SB' && Math.abs(t.d - 6) < 0.15).map((t) => [t.code, { removed: true as const }])) };
  const tools = haasTools.filter((t) => !(t.category === 'foret' && Math.abs(t.diameter - 6) < 0.15));

  it('a milled hole: one cycle at its centre and no X/Y feed in it; the pocket’s corners still the mill’s', async () => {
    const base = await asMade('feat-pocket-hole', { toolDb: noDrill, tools }, 'feat-pocket-hole, no Ø6 drill');
    expect(opsOf(base, 'Z+').some((o) => o.kind === 'drill')).toBe(false);
    const from = toolOf(base, 'Z+', 'SF', 6);
    const millWas = opsOf(base, 'Z+').filter((o) => o.tool === from);
    expect(millWas.some((o) => points(o).some((p) => inHole(p, 3, -8.05)))).toBe(true);
    const to = shop(catalog('POM', tools, { toolDb: noDrill }), 'SB', 6.4);
    const r = await plan('feat-pocket-hole', { toolDb: noDrill, tools, swaps: [{ side: 'Z+', from: from.code, to }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    const drills = opsOf(r, 'Z+').filter((o) => o.kind === 'drill');
    expect(drills).toHaveLength(1);
    expect(drills[0].tool.code).toBe(to.code);
    expect(cycles(drills[0])).toEqual([{ x: 0, y: 0, z: z3(-(20 + 0.3 * 6.4 + 0.5)) }]);
    expect(onlyDrills(drills[0])).toBe(true);
    expect(drills[0].sizes).toEqual([{ d: 6, used: 6.4 }]);
    // The mill stays for what is not a round hole: the pocket's ends and corners, as near its walls as before, and
    // not one feed move of any mill in the hole.
    const mill = opsOf(r, 'Z+').filter((o) => o.tool.code === from.code);
    expect(mill.length).toBeGreaterThan(0);
    const near = mill.flatMap(points).filter((p) => p[2] < -0.01);
    expect(Math.min(...near.map((p) => offWall(p[0], p[1])))).toBeLessThan(3.1);
    expect(opsOf(r, 'Z+').filter(isMill).some((o) => points(o).some((p) => inHole(p, 3, -8.05)))).toBe(false);
    // Nor a mill to flatten anything after the drill.
    expect(opsOf(r, 'Z+').some((o) => o.purpose === 'flatten')).toBe(false);
    // The hole is no longer one milled for want of its drill: that drill is not listed as missing any more.
    expect(base.missing.some((m) => m.category === 'foret' && m.diameter === 6 && m.why.key === 'holeMilled')).toBe(true);
    expect(r.missing.some((m) => m.category === 'foret' && m.diameter === 6)).toBe(false);
    expect(r.check.collisions).toBe(0);
  }, 600_000);

  it('a counterbore from the back: drilled to its floor at its centre; the hole under it still milled', async () => {
    const base = await asMade('cat-back-counterbore');
    // The Ø11 counterbore 6 deep by the Ø8, the Ø6.6 hole under it by the Ø6 (the shop has no Ø6.6 drill).
    const from = toolOf(base, 'Z-', 'SF', 8);
    const to = shop(catalog('POM', haasTools), 'SB', 10);
    const r = await plan('cat-back-counterbore', { swaps: [{ side: 'Z-', from: from.code, to }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    const drills = opsOf(r, 'Z-').filter((o) => o.kind === 'drill');
    expect(drills).toHaveLength(1);
    expect(cycles(drills[0])).toEqual([{ x: 0, y: 0, z: -6 }]);
    expect(onlyDrills(drills[0])).toBe(true);
    expect(drills[0].sizes).toEqual([{ d: 11, used: 10 }]);
    // The Ø8 made nothing else there: gone with its only work. The Ø6 still mills the hole under the counterbore.
    expect(opsOf(r, 'Z-').some((o) => o.tool.code === from.code)).toBe(false);
    const small = opsOf(r, 'Z-').filter((o) => isMill(o) && o.tool.diameter === 6);
    expect(small.length).toBeGreaterThan(0);
    expect(small.flatMap(points).every((p) => p[2] > -0.01 || Math.hypot(p[0], p[1]) < 3.3 - 3 + 0.05)).toBe(true);
    // A drill's point where the drawing has a flat floor, a Ø10 for a Ø11: left, and shown by the check (the user's call).
    expect(r.check.pieces.some((p) => p.kind === 'left')).toBe(true);
    expect(r.check.collisions).toBe(0);
    expect(gougeOf(r.check)).toBe(0);
  }, 600_000);

  it('a counterbore open at the part’s edge: drilled too, and no clamping more for what the drill leaves', async () => {
    const base = await asMade('feat-counterbore-break');
    const from = toolOf(base, 'Z+', 'SF', 8);
    const r = await plan('feat-counterbore-break', { swaps: [{ side: 'Z+', from: from.code, to: shop(catalog('POM', haasTools), 'SB', 10) }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    const op = opsOf(r, 'Z+').find((o) => o.kind === 'drill' && o.tool.diameter === 10)!;
    // Its centre 4 mm from the part's Y- face (the part 20 wide, centred), its floor 5 down.
    expect(cycles(op)).toEqual([{ x: 0, y: -6, z: -5 }]);
    expect(onlyDrills(op)).toBe(true);
    expect(opsOf(r, 'Z+').some((o) => o.tool.code === from.code)).toBe(false);
    expect(r.check.collisions).toBe(0);
  }, 600_000);
});

describe('a drill changed to an end mill: the hole milled by it', () => {
  it('a Ø4 mill for the Ø6 hole’s drill: no drilling left, the mill round inside the hole down through the part', async () => {
    const base = await asMade('feat-pocket-hole');
    const from = toolOf(base, 'Z+', 'SB', 6);
    const to = shop(catalog('POM', haasTools), 'SF', 4);
    const r = await plan('feat-pocket-hole', { swaps: [{ side: 'Z+', from: from.code, to }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    expect(opsOf(r, 'Z+').some((o) => o.kind === 'drill' || o.kind === 'centre')).toBe(false);
    const op = opsOf(r, 'Z+').find((o) => o.tool.code === to.code)!;
    const pts = points(op);
    // Its centre never further out than the hole's radius less its own (the rings start 0.02 in), down past the bottom.
    expect(Math.max(...pts.map((p) => Math.hypot(p[0], p[1])))).toBeLessThanOrEqual(3 - 2 + 0.02 + 1e-3);
    expect(Math.min(...pts.map((p) => p[2]))).toBeLessThanOrEqual(-20);
    // The other mills leave the hole to it.
    expect(opsOf(r, 'Z+').filter((o) => isMill(o) && o !== op).some((o) => points(o).some((p) => inHole(p, 3, -8.05)))).toBe(false);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
    expect(gougeOf(r.check)).toBe(0);
  }, 600_000);
});

describe('a drill changed to an end mill where the material takes no plunge (aluminium)', () => {
  it('the mill goes down the hole in a helix: no straight feed down into the material', () => {
    // 40 x 30 x 8, a Ø5 and a Ø3.2 hole through: the Ø5's drill changed to a Ø4 end mill.
    const input = { tris: plateWithHoles(40, 30, 8, [{ c: [12, 15], d: 5 }, { c: [28, 15], d: 3.2 }]), material: 'ALU', tools: [], brand: 'HAAS' as const, raw: [44, 34, 14.5] as [number, number, number], orient: { side: 'Z+', spin: false } };
    const base = camProgram(input);
    const from = toolOf(base, 'Z+', 'SB', 5);
    const to = shop(catalog('ALU', []), 'SF', 4);
    const r = camProgram({ ...input, swaps: [{ side: 'Z+', from: from.code, to }] });
    sameLayout(r, base);
    expect(swapNotes(r)).toEqual([]);
    // The other hole keeps its drill; the Ø5 one has none left.
    expect(opsOf(r, 'Z+').filter((o) => o.kind === 'drill').map((o) => o.lines)).toEqual(opsOf(base, 'Z+').filter((o) => o.kind === 'drill' && o.tool !== from).map((o) => o.lines));
    const op = opsOf(r, 'Z+').find((o) => o.tool.code === to.code)!;
    // Down by arcs that go round and down at once (its hole 8 mm left of the middle), the only straight feed in Z its
    // way to the material's top (Z0).
    expect(op.lines.filter((l) => /^G0[23] .*Z-[\d.]+ I/.test(l)).length).toBeGreaterThan(10);
    const plunges = op.lines.filter((l) => /^G0?1 Z(-?[\d.]+)/.test(l)).map((l) => Number(/Z(-?[\d.]+)/.exec(l)![1]));
    expect(Math.min(...plunges)).toBeGreaterThanOrEqual(-1e-6);
    const pts = points(op);
    expect(Math.max(...pts.map((p) => Math.hypot(p[0] + 8, p[1])))).toBeLessThanOrEqual(2.5 - 2 + 0.02 + 1e-3);
    expect(Math.min(...pts.map((p) => p[2]))).toBeLessThanOrEqual(-8);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
    expect(gougeOf(r.check)).toBe(0);
  }, 600_000);
});

describe('a swap the planner cannot honour: said, and the program as it was', () => {
  it('a drill for a mill that makes no round hole there (swapNoHole)', async () => {
    const base = await asMade('feat-pocket-hole');
    const from = toolOf(base, 'Z+', 'SF', 20);
    const r = await plan('feat-pocket-hole', { swaps: [{ side: 'Z+', from: from.code, to: shop(catalog('POM', haasTools), 'SB', 10) }] });
    expect(swapNotes(r)).toEqual([{ key: 'swapNoHole', side: 'Z+', code: from.code, d: 10 }]);
    expect(r.code).toBe(base.code);
  }, 600_000);

  it('an end mill too big for its drill’s hole, and one too big to enter the pocket (swapRefused)', async () => {
    const base = await asMade('feat-pocket-hole');
    const [drill, mill] = [toolOf(base, 'Z+', 'SB', 6), toolOf(base, 'Z+', 'SF', 6)];
    const r = await plan('feat-pocket-hole', { swaps: [{ side: 'Z+', from: drill.code, to: shop(catalog('POM', haasTools), 'SF', 8) }, { side: 'Z+', from: mill.code, to: { d: 60, l: 80 } }] });
    expect(swapNotes(r)).toEqual(expect.arrayContaining([{ key: 'swapRefused', side: 'Z+', code: drill.code, d: 8 }, { key: 'swapRefused', side: 'Z+', code: mill.code, d: 60 }]));
    expect(swapNotes(r)).toHaveLength(2);
    expect(r.code).toBe(base.code);
  }, 600_000);

  it('a tool the shop does not have, a size no hand would type, a kind that cannot stand in, a clamping that is not made', async () => {
    const base = await asMade('feat-pocket-hole');
    const [drill, mill, big] = [toolOf(base, 'Z+', 'SB', 6), toolOf(base, 'Z+', 'SF', 6), toolOf(base, 'Z+', 'SF', 20)];
    const graver = shop(catalog('POM', haasTools), 'ST', 4);
    const r = await plan('feat-pocket-hole', {
      swaps: [
        { side: 'Z+', from: mill.code, to: { code: 'SF_08.00_040_000_NOT_THE_SHOPS', d: 8, l: 40 } },
        { side: 'Z+', from: big.code, to: { d: 500, l: 40 } },
        { side: 'Z+', from: drill.code, to: graver },
        { side: 'X+', from: mill.code, to: { d: 8, l: 40 } },
      ],
    });
    expect(swapNotes(r)).toEqual(
      expect.arrayContaining([
        { key: 'swapUnknown', side: 'Z+', code: mill.code, d: 8 },
        { key: 'swapUnknown', side: 'Z+', code: big.code, d: 0 },
        { key: 'swapKind', side: 'Z+', code: drill.code, d: 4 },
        { key: 'swapRefused', side: 'X+', code: mill.code, d: 8 },
      ]),
    );
    expect(swapNotes(r)).toHaveLength(4);
    expect(r.code).toBe(base.code);
  }, 600_000);
});

describe('a tool of the same Ø and kind: on the old path by OpEdit.tool, as before', () => {
  it('tells which swap keeps the path (the shop’s code pattern: type_Ø_length_...)', () => {
    const from = 'SF_06.00_033_000_XX';
    expect(swapKeepsPath(from, { d: 6 })).toBe(true);
    expect(swapKeepsPath(from, { d: 6, code: 'SF_06.00_055_000_XX' })).toBe(true);
    expect(swapKeepsPath(from, { d: 6, code: 'SFH_06.00_044_000_XX' })).toBe(true);
    expect(swapKeepsPath(from, { d: 8 })).toBe(false);
    expect(swapKeepsPath(from, { d: 5.9 })).toBe(false);
    expect(swapKeepsPath(from, { d: 6, code: 'SB_06.00_045_000_XX' })).toBe(false);
    expect(swapKeepsPath('SB_06.00_045_000_XX', { d: 6, code: 'SB_06.00_055_000_XX' })).toBe(true);
    expect(swapKeepsPath('SB_06.00_045_000_XX', { d: 6.4, code: 'SB_06.40_055_000_XX' })).toBe(false);
  });

  it('a Ø6 of another length on the pocket’s Ø6: the very same lines under the new tool, no plan made again', async () => {
    const base = await asMade('feat-pocket-hole');
    const input = await model('feat-pocket-hole');
    const k = opsOf(base, 'Z+').findIndex((o) => isMill(o) && o.tool.diameter === 6);
    const op = opsOf(base, 'Z+')[k];
    const r = editProgram(input, base, { [op.key!]: { tool: { d: 6, l: 50 } } });
    const now = opsOf(r, 'Z+')[k];
    expect(now.lines).toEqual(op.lines);
    expect(now.tool).toMatchObject({ diameter: 6, length: 50, inMachine: false });
    expect(now.tool.code.endsWith('_HAND')).toBe(true);
    // Every other operation is the one made.
    expect(opsOf(r, 'Z+').filter((_, i) => i !== k)).toEqual(opsOf(base, 'Z+').filter((_, i) => i !== k));
  }, 600_000);
});
