import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { recognizeFaces } from '../src/lib/cam/recognize';
import { layouts, toModelAxes, toModelSides, toViseAxes } from '../src/lib/cam/layouts';
import { camProgram, cheaper, checkProgram } from '../src/lib/cam/program';
import { allowedCales, blankSides, blankTop, firstPick } from '../src/lib/cam/clamp';
import { sizeFits } from '../src/lib/modelCompare';
import { analyseProgram, DEFAULT_JAW_HEIGHT, STOP_PLATE, VISE } from '../src/lib/setups';
import { parseToolpath, speedsFor } from '../src/lib/toolpath';
import type { Tool } from '../src/types';
import { columnPart, heightPart } from './heightPart';

// A 40x30x12 plate with a 20x12 pocket 6 deep in its top; a 300x60x20 bar.
const plate = heightPart(Array.from({ length: 30 }, (_, j) => Array.from({ length: 40 }, (_, i) => (i >= 10 && i < 30 && j >= 9 && j < 21 ? 6 : 12))));
const bar = heightPart(Array.from({ length: 60 }, () => Array.from({ length: 300 }, () => 20)));

describe('how the part lies in the vise', () => {
  it('lists all 12 ways, best first: the pocket side up, low and flat', () => {
    const all = layouts(plate);
    expect(all).toHaveLength(12);
    expect(all[0]).toMatchObject({ side: 'Z+', fits: true, twoVises: false });
    expect(all[0].size[2]).toBeCloseTo(12, 5);
    expect(all[0].topShare).toBeGreaterThan(all.find((l) => l.side === 'Z-')!.topShare);
  });

  it('turns a long bar so one vise holds it (300 between the jaws, 60 along them)', () => {
    const best = layouts(bar)[0];
    expect(best.twoVises).toBe(false);
    expect(best.size.map((v) => Math.round(v))).toEqual([60, 300, 20]);
  });

  it('holds a block by its long faces when one vise holds it either way (22 x 40: 40 along the jaws)', () => {
    const block = heightPart(Array.from({ length: 40 }, () => Array.from({ length: 22 }, () => 15)));
    const best = layouts(block)[0];
    expect(best.size.map((v) => Math.round(v))).toEqual([40, 22, 15]);
  });

  // You (2026-12-03, "Which side first? The engineers put the counterbore face up first on 15 of 15 such parts": "Okay go
  // ahead"). The three plates (make_rule_parts.py): two pockets and a blind hole in the bottom, a Ø4 hole in the top.
  const shaped = async (name: string) => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
    return { tris, shapes: recognizeFaces(tris, faces).features };
  };
  it('puts the face of a through hole’s counterbore up first, though the other face reaches more of the part', async () => {
    const { tris, shapes } = await shaped('rule-counterbore-up');
    expect(layouts(tris)[0].side).toBe('Z-');
    expect(layouts(tris, shapes)[0]).toMatchObject({ side: 'Z+', fits: true });
    // The same ways of lying, one of the two faces moved up: nothing else of the list changes.
    expect(layouts(tris, shapes).filter((l) => l.side !== 'Z+').map((l) => [l.side, l.spin, l.score])).toEqual(layouts(tris).filter((l) => l.side !== 'Z+').map((l) => [l.side, l.spin, l.score]));
  }, 60_000);

  it.each([
    ['a counterbore over a blind hole', 'rule-counterbore-blind'],
    ['a countersink on a through hole, no counterbore', 'rule-countersink-far'],
  ])('is not pulled by %s: the whole list as without the shapes', async (_, name) => {
    const { tris, shapes } = await shaped(name);
    expect(layouts(tris, shapes)).toEqual(layouts(tris));
    expect(layouts(tris, shapes)[0].side).toBe('Z-');
  }, 60_000);

  it('excess given along the vise goes back on the model axes', () => {
    const turned = layouts(plate).find((l) => l.side === 'Z+' && l.spin)!;
    // Turned a quarter: the vise X is the model Y.
    expect(toModelAxes(turned.R, [1, 2, 3])).toEqual([2, 1, 3]);
  });

  it('gives a size along the model axes as the vise holds it (finding H1-22: the Program panel as the Stock panel)', () => {
    const turned = layouts(plate).find((l) => l.side === 'Z+' && l.spin)!;
    expect(toViseAxes(turned.R, [28, 36, 15.5])).toEqual([36, 28, 15.5]);
    expect(toViseAxes(turned.R, toModelAxes(turned.R, [40, 32, 22.5]))).toEqual([40, 32, 22.5]);
  });

  it('the planner holds a block by its long faces (the engineers: 21 of 24 clampings)', () => {
    const block = heightPart(Array.from({ length: 40 }, () => Array.from({ length: 22 }, () => 15)));
    const r = camProgram({ tris: block, material: 'ALU', tools: [], brand: 'HAAS', raw: [26, 44, 20] });
    for (const s of r.setups) expect(s.held[2] - s.held[0]).toBeGreaterThanOrEqual(s.held[3] - s.held[1]);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it('the planner follows the chosen layout', () => {
    const tools: Tool[] = [{ id: 'f', number: 1, category: 'tourteau', description: '', diameter: 40, length: 30 }];
    const r = camProgram({ tris: plate, material: 'ALU', tools, brand: 'HAAS', raw: [44, 34, 17], orient: { side: 'Z+', spin: true } });
    // Turned: the 34 side lies along the jaws (X), the 44 between them (Y).
    expect(r.code).toMatch(/M0 \(TEIL MIT 34 IN X UND 44 IN Y EINSPANNEN/);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 180_000);
});

describe('where a clamping puts the part', () => {
  it('puts the faces the vise holds at the stop and the fixed jaw, and writes their size, in every clamping (gap P1)', () => {
    // After the first clamping has cut the outside, the jaws hold the finished faces, not the raw stock above them.
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 17], orient: { side: 'Z+', spin: false } });
    const an = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT });
    expect(an.setups.length).toBeGreaterThanOrEqual(2);
    an.setups.forEach((s, k) => {
      expect(s.grip && s.clampBox, `clamping ${k + 1}`).toBeTruthy();
      // The app's reader finds the held faces where the program puts the part (straight walls: within 0.1 mm).
      expect(Math.abs(s.grip!.stop - s.clampBox!.min[0]), `clamping ${k + 1} at the stop`).toBeLessThanOrEqual(0.1);
      expect(Math.abs(s.clampBox!.max[1] - s.grip!.back), `clamping ${k + 1} at the fixed jaw`).toBeLessThanOrEqual(0.1);
    });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.misplaced).toBe(0);
    // The size written is the part's own after the turn (40 x 30), not the simulation grid's outline of it,
    // which stands up to a cell and a half further out (40.36 x 30.35 here, 0.6 mm a side on a 300 mm plate).
    const turned = r.code.match(/DREHEN\/(\d+(?:\.\d+)?) IN X UND (\d+(?:\.\d+)?) IN Y/)!;
    expect(Number(turned[1])).toBeCloseTo(40, 1);
    expect(Number(turned[2])).toBeCloseTo(30, 1);
    // Where G52 puts it (the gaps above compare the written size with the faces, both placed by G52, so
    // they cannot see it): the 40 x 30 held faces at the stop (X-50) and at the fixed jaw (Y50).
    const g52 = [...r.code.matchAll(/G52 X(-?[\d.]+) Y(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(g52[0]).toEqual([-28, 33]);
    expect(g52[1][0]).toBeCloseTo(-30, 2);
    expect(g52[1][1]).toBeCloseTo(35, 2);
    // The second clamping written with the whole stock's size (44 x 34), as CAM AI wrote it before: the
    // vise holds 40 x 30 there, the part would sit 2 mm off; the check counts it, and that locks the program.
    const wrong = r.code.replace(/(DREHEN\/)(\d+(?:\.\d+)?) IN X UND (\d+(?:\.\d+)?) IN Y/, (_m, pre: string, x: string, y: string) => `${pre}${Number(x) + 4} IN X UND ${Number(y) + 4} IN Y`);
    expect(wrong).not.toBe(r.code);
    expect(checkProgram(plate, wrong, 'HAAS', undefined, r.pose).misplaced).toBeGreaterThan(0);
  }, 300_000);

  it('places a part held by a band off its middle where the program puts it (P1: the boss the jaws grip after the turn)', () => {
    // A 30 x 30 x 8 plate with a 12 x 24 boss 6 high off the middle in X: turned over, the jaws hold the boss only.
    const boss = heightPart(Array.from({ length: 30 }, (_, j) => Array.from({ length: 30 }, (_, i) => (i >= 4 && i < 16 && j >= 3 && j < 27 ? 14 : 8))));
    const r = camProgram({ tris: boss, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 34, 19], orient: { side: 'Z+', spin: false } });
    const an = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT });
    expect(an.setups.length).toBeGreaterThanOrEqual(2);
    // The held band really is off the stock's middle (else this tests nothing).
    expect(r.setups.some((s) => Math.abs(s.held[0] + s.held[2] - s.box[0] - s.box[2]) / 2 > 2)).toBe(true);
    an.setups.forEach((s, k) => {
      expect(s.grip && s.clampBox, `clamping ${k + 1}`).toBeTruthy();
      expect(Math.abs(s.grip!.stop - s.clampBox!.min[0]), `clamping ${k + 1} at the stop`).toBeLessThanOrEqual(0.3);
      expect(Math.abs(s.clampBox!.max[1] - s.grip!.back), `clamping ${k + 1} at the fixed jaw`).toBeLessThanOrEqual(0.3);
    });
    expect(r.check.misplaced).toBe(0);
    expect(r.check.collisions).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);
});

describe('the jaws of a later clamping', () => {
  // A 30 x 34 x 8 plate with a 12 x 24 boss 6 high (cells i 4..16, j 5..29), and a hole from the plate's
  // bottom: through the plate beside the boss, up into the boss 1 mm short of its top. Turned over, the
  // jaws hold the boss and the stop touches its X- face (i 4): a hole across one of its faces stands half
  // over a jaw or the stop, and its part in the boss goes below the jaw top.
  const bossPlate = (hole: (i: number, j: number) => boolean, plate = (_i: number, _j: number) => true) => {
    const boss = (i: number, j: number) => i >= 4 && i < 16 && j >= 5 && j < 29;
    const lo = Array.from({ length: 34 }, (_, j) => Array.from({ length: 30 }, (_, i) => (hole(i, j) && boss(i, j) ? 13 : 0)));
    const hi = Array.from({ length: 34 }, (_, j) => Array.from({ length: 30 }, (_, i) => (hole(i, j) && !boss(i, j) ? 0 : boss(i, j) ? 14 : plate(i, j) ? 8 : 0)));
    return columnPart(lo, hi);
  };
  // The hole across the boss's X- face, at the stop after the turn (6 x 6, i 1..7).
  const atStop = bossPlate((i, j) => i >= 1 && i < 7 && j >= 14 && j < 20);
  /** Points (every 0.5 mm along each move) where the tool goes into the stop plate below the jaw top, between the jaws (the plate before the face the G52 puts at the stop). */
  const intoStop = (tp: ReturnType<typeof parseToolpath>, s: ReturnType<typeof analyseProgram>['setups'][number]) =>
    tp.moves.filter((m) => m.setup === s.index).flatMap((m) => {
      const r = (m.dia ?? tp.tools.find((t) => t.tool === m.tool)?.diameter ?? 0) / 2 || 1;
      const along = m.points.flatMap((p, k) => {
        const q = m.points[k - 1] ?? p;
        const n = Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 0.5));
        return Array.from({ length: n }, (_, t) => q.map((v, d) => v + ((p[d] - v) * (t + 1)) / n));
      });
      return along.filter((p) => p[2] < s.jawTopZ! - 0.01 && p[0] - r < s.clampBox!.min[0] && p[0] + r > s.clampBox!.min[0] - STOP_PLATE && p[1] + r > s.clampBox!.min[1] && p[1] - r < s.clampBox!.max[1]);
    });

  // These on the stop itself: its untercalle forbidden ("stops" 0), else CAM AI puts one there to mill into (2026-12-05).
  it('counts a tool into the X stop below the jaw top as a collision (a review found the check blind there)', () => {
    const r = camProgram({ tris: atStop, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38, 19], stops: [null, 0], orient: { side: 'Z+', spin: false } });
    const an = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT });
    const s = an.setups[1];
    const [x0, y, z] = [s.clampBox!.min[0] - STOP_PLATE, ((s.clampBox!.min[1] + s.clampBox!.max[1]) / 2).toFixed(3), (s.jawTopZ! - 1).toFixed(3)];
    // The program with moves more at its end, 1 mm below the jaw top: a plunge into the middle of the stop
    // plate, a rapid one into it, and a cut along X from before the plate through it into the hole (its ends
    // clear of the plate: only the points between them go into it).
    const end = r.code.indexOf('\n', r.code.lastIndexOf('M09')) + 1;
    for (const moves of [
      `G00 X${(x0 + STOP_PLATE / 2).toFixed(3)} Y${y}\nG01 Z${z} F300.\nG00 Z50.\n`,
      `G00 X${(x0 + 1.5).toFixed(3)} Y${y}\nG00 Z${z}\nG00 Z50.\n`,
      `G00 X${(x0 - 3).toFixed(3)} Y${y}\nG01 Z${z} F300.\nG01 X${(s.clampBox!.min[0] + 2.5).toFixed(3)}\nG00 Z50.\n`,
    ]) {
      const c = checkProgram(atStop, r.code.slice(0, end) + moves + r.code.slice(end), 'HAAS', undefined, r.pose);
      expect(c.stops, moves).toBeGreaterThan(r.check.stops);
      expect(c.collisions, moves).toBeGreaterThan(r.check.collisions);
    }
  }, 300_000);

  it('looks for the stop where the G52 puts it, not where the simulation has the part (a review found a tool 0.075 mm into it unseen)', () => {
    // A seal cage whose first clamping's finishing the operator left out: 0.15 mm stays on the faces held next,
    // so the part sits that far from where the program puts it. The stop stands at the G52's face.
    const input = { tris: atStop, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38, 19] as [number, number, number], partType: 'sealCage' as const, orient: { side: 'Z+', spin: false } };
    const all = camProgram(input);
    const r = camProgram({ ...input, skip: all.setups[0].ops.filter((o) => o.kind === 'finish').map((o) => o.key!) });
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const s = analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT }).setups[1];
    expect(s.clampBox!.min[0] - s.grip!.stop).toBeGreaterThan(0.1);
    expect(r.check.stops).toBe(0);
    // A plunge 1 mm below the jaw top, its edge 0.075 mm past the G52's face: in the stop on the machine.
    const last = tp.moves.filter((m) => m.setup === 1 && m.tool != null).at(-1)!;
    const radius = (last.dia ?? tp.tools.find((t) => t.tool === last.tool)!.diameter!) / 2;
    const end = r.code.indexOf('\n', r.code.lastIndexOf('M09')) + 1;
    const plunge = `G00 X${(s.clampBox!.min[0] + radius - 0.075).toFixed(3)} Y${((s.clampBox!.min[1] + s.clampBox!.max[1]) / 2).toFixed(3)}\nG01 Z${(s.jawTopZ! - 1).toFixed(3)} F300.\nG00 Z50.\n`;
    const c = checkProgram(atStop, r.code.slice(0, end) + plunge + r.code.slice(end), 'HAAS', undefined, r.pose);
    expect(c.stops).toBeGreaterThan(r.check.stops);
  }, 300_000);

  // Each as a plain part and as a top plate, whose walls are roughed 0.15 mm out and finished by other calls.
  it.each([undefined, 'topPlate' as const])('keeps every tool off the X stop below the jaw top where the part above stands out past the face it touches (a review found 3 mm into it; part type %s)', (partType) => {
    const r = camProgram({ tris: atStop, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38, 19], partType, stops: [null, 0], orient: { side: 'Z+', spin: false } });
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const an = analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT });
    // The case itself: held by the boss (12 along the jaws), a mill cutting the hole in it below the jaw top.
    expect(r.setups[1].held[2] - r.setups[1].held[0]).toBeCloseTo(12, 0);
    const s = an.setups[1];
    expect(tp.moves.some((m) => m.setup === 1 && m.kind === 'feed' && m.points.some((p) => p[2] < s.jawTopZ! - 0.5 && p[0] < s.clampBox!.min[0] + 3))).toBe(true);
    expect(intoStop(tp, s)).toEqual([]);
    expect(r.check.stops).toBe(0);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it('puts the shop’s 15 mm untercalle at the stop where the hole across the face there would leave a wall, and mills into it, never into the stop (you, 2026-12-05)', () => {
    const r = camProgram({ tris: atStop, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38, 19], orient: { side: 'Z+', spin: false } });
    expect(r.setups[1].notes).toContain('15 MM ZWISCHENLAGE IN X-');
    expect(r.notes.map((n) => n.key)).not.toContain('jawWall');
    // The reader finds it (the stop that much further out) and nothing reaches the stop past it.
    const s = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT }).setups[1];
    expect(s.spacers.find((x) => x.side === 'X-')?.mm).toBe(15);
    expect(r.check.stops).toBe(0);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it.each([undefined, 'topPlate' as const])('keeps every tool off the jaws below their top where the part above overhangs what they hold (the validation found 270 hits; part type %s)', (partType) => {
    // The hole across the boss's Y- face (4 x 4): half beside the boss, half in it.
    const tris = bossPlate((i, j) => i >= 8 && i < 12 && j >= 3 && j < 7);
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38, 19], partType, orient: { side: 'Z+', spin: false } });
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const an = analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT });
    expect(an.setups.length).toBeGreaterThanOrEqual(2);
    // The case itself: the second clamping held by the boss (24 mm between the jaws, of the part's 34), and
    // a mill cutting there below the jaw top.
    expect(r.setups[1].held[3] - r.setups[1].held[1]).toBeCloseTo(24, 0);
    const top = an.setups[1].jawTopZ!;
    expect(tp.moves.some((m) => m.setup === 1 && m.kind === 'feed' && m.points.some((p) => p[2] < top - 0.5))).toBe(true);
    expect(an.setups.flatMap((s) => s.collisions).filter((h) => h.what !== 'spacer')).toEqual([]);
    // What it leaves across the hole's opening on the held face, where the mill keeps off the jaw: noted.
    expect(r.notes).toContainEqual(expect.objectContaining({ key: 'jawWall', side: r.setups[1].side }));
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it('a spacer in the moving jaw (shop: "15 MM ZWISCHENLAGE IN Y-") frees the face it holds: a pocket opening onto it is cut through into the spacer, no wall left', () => {
    // The boss plate above, the hole across the boss's other long face: after the turn it opens onto the face the
    // moving jaw (Y-) holds, under the jaw tops.
    const tris = bossPlate((i, j) => i >= 5 && i < 15 && j >= 27 && j < 31);
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38.1, 19], orient: { side: 'Z+', spin: false } });
    expect(r.code).toMatch(/M0 \(15 MM ZWISCHENLAGE IN Y-\)/);
    expect(r.notes.map((n) => n.key)).not.toContain('jawWall');
    // The part stays where the program puts it (a spacer at Y- moves nothing), nothing hits the jaws.
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    // Only the clamping that needs it has it.
    expect(r.setups.filter((s) => s.notes.some((n) => /ZWISCHENLAGE/.test(n)))).toHaveLength(1);
  }, 300_000);

  it('the designer\'s "None" in that clamping forbids the spacer CAM AI would add: the wall is left and noted, nothing hits', () => {
    const tris = bossPlate((i, j) => i >= 5 && i < 15 && j >= 27 && j < 31);
    const input = { tris, material: 'ALU' as const, tools: [], brand: 'HAAS' as const, raw: [34, 38.1, 19] as [number, number, number], orient: { side: 'Z+', spin: false } };
    const at = camProgram(input).setups.findIndex((s) => s.notes.some((n) => /ZWISCHENLAGE IN Y-/.test(n)));
    expect(at).toBeGreaterThan(-1);
    const r = camProgram({ ...input, spacersY: Array.from({ length: at + 1 }, (_, i) => (i === at ? 0 : null)) });
    expect(r.code).not.toMatch(/ZWISCHENLAGE IN Y-/);
    expect(r.notes).toContainEqual(expect.objectContaining({ key: 'jawWall' }));
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
  }, 600_000);

  // Each part stands out past one held side only: its plate as wide as the boss (past the face at the
  // stop), or as long as it (over the jaws). Either alone must keep the tools off.
  it.each([
    { past: 'the stop', hole: (i: number, j: number) => i >= 1 && i < 7 && j >= 14 && j < 20, plate: (_i: number, j: number) => j >= 5 && j < 29, raw: [34, 28, 19] as [number, number, number] },
    { past: 'the jaws', hole: (i: number, j: number) => i >= 8 && i < 12 && j >= 3 && j < 7, plate: (i: number) => i >= 4 && i < 16, raw: [16, 38, 19] as [number, number, number] },
  ])('keeps every tool off what the part stands out past, $past only (a review found either half of that test untested)', ({ past, hole, plate, raw }) => {
    const r = camProgram({ tris: bossPlate(hole, plate), material: 'ALU', tools: [], brand: 'HAAS', raw, orient: { side: 'Z+', spin: false } });
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const s = analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT }).setups[1];
    // The case: held by the boss (12 x 24), a mill cutting the hole below the jaw top next to that held face. Past the
    // stop: the jaws may also grip the plate, its faces they hold running on (as deep as the cuts allow, you), and the
    // stop then touches the plate's end: no tool goes into it either way.
    const held = r.setups[1].held;
    if (past === 'the jaws') expect([held[2] - held[0], held[3] - held[1]].map(Math.round)).toEqual([12, 24]);
    else expect(Math.round(held[3] - held[1])).toBe(24);
    expect(intoStop(tp, s)).toEqual([]);
    // (after the turn the hole across the boss's Y- face may lie at either jaw)
    const near = (p: number[]) => (past === 'the stop' ? p[0] < s.clampBox!.min[0] + 3 : p[1] < s.clampBox!.min[1] + 3 || p[1] > s.clampBox!.max[1] - 3);
    // (held by the boss alone, a mill cuts next to that face below the jaw tops: the case; the stop case alone is also
    // 'keeps every tool off the X stop below the jaw top where the part above stands out...', above)
    if (Math.round(held[2] - held[0]) === 12) expect(tp.moves.some((m) => m.setup === 1 && m.kind === 'feed' && m.points.some((p) => p[2] < s.jawTopZ! - 0.5 && near(p)))).toBe(true);
    expect(r.check.stops).toBe(0);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  // The hole across the boss's Y- face (at a jaw after the turn) and across its X- face (at the stop).
  it.each([
    ['a jaw', bossPlate((i, j) => i >= 8 && i < 12 && j >= 3 && j < 7)],
    ['the stop', atStop],
  ])('notes no wall that lies in the side stock the operator leaves on the held face, at %s (a review found it noted)', (_at, tris) => {
    const plan = (sideStock: number) => camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38, 19], sideStock, stops: [null, 0], orient: { side: 'Z+', spin: false } });
    // Without side stock the wall is there, and noted.
    expect(plan(0).notes.some((n) => n.key === 'jawWall')).toBe(true);
    const r = plan(0.3);
    expect(r.notes.filter((n) => n.key === 'jawWall')).toEqual([]);
    expect(r.check.collisions).toBe(0);
  }, 300_000);

  it('asks for no smaller end mill for what lies where no tool may go (a review found a Ø1 asked for)', () => {
    // The hole across the boss's Y- face, 10 wide; a blank whose grid shows the cut face a quarter cell out.
    const tris = bossPlate((i, j) => i >= 5 && i < 15 && j >= 3 && j < 7);
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 39.3, 19], orient: { side: 'Z+', spin: false } });
    expect(r.setups[1].held[3] - r.setups[1].held[1]).toBeCloseTo(24, 0);
    expect(r.missing.filter((m) => m.why.key === 'narrow')).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  // As bossPlate, len mm long: the boss 10 mm shorter than the plate (i 4..len-6).
  const longBossPlate = (len: number, hole: (i: number, j: number) => boolean, plate = (_j: number) => true) => {
    const boss = (i: number, j: number) => i >= 4 && i < len - 6 && j >= 5 && j < 29;
    const lo = Array.from({ length: 34 }, (_, j) => Array.from({ length: len }, (_, i) => (hole(i, j) && boss(i, j) ? 13 : 0)));
    const hi = Array.from({ length: 34 }, (_, j) => Array.from({ length: len }, (_, i) => (hole(i, j) && !boss(i, j) ? 0 : boss(i, j) ? 14 : plate(j) ? 8 : 0)));
    return columnPart(lo, hi);
  };

  it('keeps off the jaws only where they stand: not past their end, 125 mm from the stop (a review found the whole length kept off)', () => {
    // A 168 mm plate with a 158 x 24 boss, and the 4 x 4 hole across the boss's Y- face from the jaws' end on,
    // 125 mm from its X- face (where the tools keep off the jaws, 1 mm past their end, it begins).
    const len = 168;
    const tris = longBossPlate(len, (i, j) => i >= 129 && i < 133 && j >= 3 && j < 7);
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [len + 4, 38, 19], orient: { side: 'Z+', spin: false } });
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const s = analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT }).setups[1];
    // Held along the jaws' whole length (the 125 mm from the stop).
    expect(r.setups[1].held[2] - r.setups[1].held[0]).toBeGreaterThanOrEqual(VISE.width);
    // The hole lies past the jaws' end: a mill wider than its half in the boss cuts it all, and no wall is left.
    expect(tp.moves.some((m) => m.setup === 1 && m.kind === 'feed' && (m.dia ?? 0) > 2 && m.points.some((p) => p[2] < s.jawTopZ! - 0.5 && p[0] - m.dia! / 2 > s.jawX[1]))).toBe(true);
    expect(r.notes.filter((n) => n.key === 'jawWall')).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it.each([undefined, 'topPlate' as const])('does not count a mill rounding the jaws\' end, clear of them, as in them (a review found 2 such hits that locked a program; part type %s)', (partType) => {
    // A 180 x 70 x 12 plate with a 170 x 34 boss 8 high (i 4..174, j 18..52), and a 36 x 30 pocket across the
    // boss's Y- face and the jaws' end (125 mm from the part's X- face): through the plate beside the boss,
    // into it 1 mm short of its top.
    const boss = (i: number, j: number) => i >= 4 && i < 174 && j >= 18 && j < 52;
    const hole = (i: number, j: number) => i >= 105 && i < 141 && j >= 2 && j < 32;
    const lo = Array.from({ length: 70 }, (_, j) => Array.from({ length: 180 }, (_, i) => (hole(i, j) && boss(i, j) ? 19 : 0)));
    const hi = Array.from({ length: 70 }, (_, j) => Array.from({ length: 180 }, (_, i) => (hole(i, j) && !boss(i, j) ? 0 : boss(i, j) ? 20 : 12)));
    const r = camProgram({ tris: columnPart(lo, hi), material: 'ALU', tools: [], brand: 'HAAS', raw: [184, 74, 25], partType, orient: { side: 'Z+', spin: false } });
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const s = analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT }).setups[1];
    // The case: a mill of Ø8 or more cutting below the jaw top past the jaws' end, next to a held face.
    const dia = (m: (typeof tp.moves)[number]) => m.dia ?? tp.tools.find((t) => t.tool === m.tool)?.diameter ?? 0;
    const nextToJaw = (p: number[], d: number) => p[1] < s.clampBox!.min[1] + d || p[1] > s.clampBox!.max[1] - d;
    expect(tp.moves.some((m) => m.setup === 1 && m.kind === 'feed' && dia(m) >= 8 && m.points.some((p) => p[2] < s.jawTopZ! - 0.5 && p[0] > s.jawX[1] && nextToJaw(p, dia(m))))).toBe(true);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it('cuts the opening beside the boss through in clamping 1 (the 0.5 mm method); after the turn nothing below the jaw tops comes within 1 mm of the jaws\' end', () => {
    // As above, the hole 12 x 6 from 2 mm before the jaws' end, 4 mm of it beside the boss (through the plate): before
    // the 0.5 mm method clamping 2 cut it, a mill running below its jaw tops along the jaws' end (a review found that
    // margin untested). Now clamping 1 cuts it through, 0.5 mm under the part (14 high); clamping 2 keeps the margin.
    const tris = longBossPlate(176, (i, j) => i >= 123 && i < 135 && j >= 1 && j < 7);
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [180, 38, 19], orient: { side: 'Z+', spin: false } });
    const low = Math.min(...r.setups[0].ops.flatMap((o) => o.lines.filter((l) => /^G0?1\b/.test(l)).flatMap((l) => [...l.matchAll(/Z(-?[\d.]+)/g)].map((m) => Number(m[1])))));
    expect(low).toBeCloseTo(-14.5, 3);
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const s = analyseProgram(tp, { jawHeight: DEFAULT_JAW_HEIGHT }).setups[1];
    const dia = (m: (typeof tp.moves)[number]) => m.dia ?? tp.tools.find((t) => t.tool === m.tool)?.diameter ?? 0;
    const pastFace = (p: number[]) => p[1] < s.clampBox!.min[1] || p[1] > s.clampBox!.max[1];
    // After the turn nothing is left to cut there: no cut below the jaw tops past the held face beyond the jaws' end
    // (so this part no longer tests that such a cut keeps 1 mm off the jaws' end; that margin has no direct test now).
    const end = s.clampBox!.min[0] + VISE.width;
    const near = tp.moves
      .filter((m) => m.setup === 1 && m.kind === 'feed')
      .flatMap((m) => m.points.filter((p) => p[2] < s.jawTopZ! - 0.5 && pastFace(p) && p[0] > end).map((p) => p[0] - dia(m) / 2 - end));
    expect(near).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it('keeps off the second vise\'s jaws too, holding a part in both (a review found it untested)', () => {
    // A 230 mm plate with a 220 x 24 boss, held in both vises, and the 4 x 4 hole across the boss's Y- face
    // 200 mm from its X- face: in the second vise (from 175 mm).
    // (the plate 1 mm narrower than the boss each side: the jaws hold the boss, the hole opens onto the face they hold)
    const tris = longBossPlate(230, (i, j) => i >= 204 && i < 208 && j >= 3 && j < 7, (j) => j >= 6 && j < 28);
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [234, 38, 19], orient: { side: 'Z+', spin: false } });
    const s = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT }).setups[1];
    expect(s.twoVises).toBe(true);
    expect(r.setups[1].notes).toContain('MIT 2 SCHRAUBSTOECKEN 50 MM ABSTAND');
    // Kept off that jaw: the hole's opening onto the held face keeps its thin wall, noted.
    expect(r.notes).toContainEqual(expect.objectContaining({ key: 'jawWall', side: r.setups[1].side }));
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);

  it('keeps the jaw tops 0.5 mm under the top face, round which the face mill and the deburring graver run (the validation found the jaws on the stock above a plate\'s face)', () => {
    // A 40 x 25 x 4 POM plate with four small pockets, from a 44 x 30 x 14 blank: turned over, the vise check
    // asks for more than a 3 mm grip, which must not lift the jaws to the face.
    const tris = heightPart(Array.from({ length: 25 }, (_, j) => Array.from({ length: 40 }, (_, i) => (i % 10 >= 3 && i % 10 < 7 && j % 10 >= 3 && j % 10 < 7 ? 1 : 4))));
    const r = camProgram({ tris, material: 'POM', tools: [], brand: 'HAAS', raw: [44, 30, 14], orient: { side: 'Z+', spin: false } });
    const an = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT });
    for (const s of an.setups) expect(s.jawTopZ!, `clamping ${s.index + 1}`).toBeLessThanOrEqual(-0.5 + 1e-6);
    expect(r.check.stops).toBe(0);
    expect(r.check.collisions).toBe(0);
  }, 300_000);

  it('holds no part so thin that its top face comes within 0.5 mm of the jaws (a 3.4 mm plate passed, its graver 0.1 mm over them)', () => {
    const tris = heightPart(Array.from({ length: 25 }, (_, j) => Array.from({ length: 40 }, (_, i) => (i % 10 >= 3 && i % 10 < 7 && j % 10 >= 3 && j % 10 < 7 ? 1 : 3.4))));
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 30, 13.4], orient: { side: 'Z+', spin: false } });
    const turned = r.setups[1];
    expect(turned.physics.issues).toContainEqual({ key: 'faceAtJaws' });
    expect(turned.physics.ok).toBe(false);
  }, 300_000);

  it('notes the thin wall the jaws leave across a pocket that opens onto a held face, and plans no clamping more for it (a review found a third one, misplaced)', () => {
    // As above, on a blank whose grid shows that wall (under 0.1 mm thick) a whole cell thick.
    const tris = bossPlate((i, j) => i >= 5 && i < 15 && j >= 3 && j < 7);
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [34, 38.1, 19], orient: { side: 'Z+', spin: false } });
    expect(r.setups).toHaveLength(2);
    expect(r.notes).toContainEqual(expect.objectContaining({ key: 'jawWall', side: r.setups[1].side }));
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 300_000);
});

describe('where a clamping puts the part, with side stock', () => {
  it('writes the size the jaws hold with the side stock the operator asked for (walls left 0.3 mm out)', () => {
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 17], sideStock: 0.3, orient: { side: 'Z+', spin: false } });
    const turned = r.code.match(/DREHEN\/(\d+(?:\.\d+)?) IN X UND (\d+(?:\.\d+)?) IN Y/)!;
    // The walls stand 0.3 mm out of the model: the jaws hold 40.6 x 30.6, not the model's 40 x 30.
    expect(Number(turned[1])).toBeCloseTo(40.6, 1);
    expect(Number(turned[2])).toBeCloseTo(30.6, 1);
  }, 300_000);
});

describe('turning the part over', () => {
  it('lays clamping 1 turned a quarter about Z when the operator turns it so (you: +90 or -90 about Z), its side up the same', () => {
    const Rz: number[] = [0, -1, 0, 1, 0, 0, 0, 0, 1];
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 19], orient: { side: 'Z+', spin: false }, frames: [Rz] });
    expect(r.setups[0].side).toBe('Z+');
    expect(Array.from(r.setups[0].R)).toEqual(Rz);
    // The 40 mm side now lies along the machine's Y; the part is still made whole.
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
  }, 300_000);

  it('reaches a later clamping with one turn where one will do (a review found two after the turn about X)', () => {
    // A 40 x 30 x 12 block with an off-centre pocket and a step on its top, laid X+ up first.
    const tris = heightPart(Array.from({ length: 30 }, (_, j) => Array.from({ length: 40 }, (_, i) => (i >= 4 && i < 16 && j >= 5 && j < 14 ? 6 : i >= 30 && i < 38 && j >= 20 && j < 28 ? 9 : 12))));
    // The shop's allowance (X 4.5, Y 5, Z 7.5), X 5 for clamping 1 (4.5 under the part at the least, you).
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [45, 35, 19.5], orient: { side: 'X+', spin: false } });
    expect(r.setups.length).toBeGreaterThanOrEqual(3);
    expect(r.setups[1].notes[0]).toMatch(/^TEIL 180 GRAD UM X DREHEN\//);
    for (const s of r.setups.slice(2)) expect((s.notes[0].match(/DREHEN/g) ?? []).length, s.notes[0]).toBe(1);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
  }, 300_000);

  it('turns it about X, as the shop mostly does (docs/knowledge: second clamping X180 in 63 of 100, Y180 in 31), laid along X or across', () => {
    for (const spin of [false, true]) {
      const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 17], orient: { side: 'Z+', spin } });
      expect(r.setups[1].notes[0], `spin ${spin}`).toMatch(/^TEIL 180 GRAD UM X DREHEN\//);
      expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    }
  }, 600_000);
});

describe('the outline', () => {
  // You: the outline is cut whole in the first clamping, 0.5 mm under the part (a 10 high part from 12: 10.5 down);
  // after the turn only the face is cut, never the outline again (it would not meet the first one exactly).
  // A 40 x 30 x 12 plate with a pocket, the blank 7 mm higher (the page's default): 0.5 over the part, 6.5 under it.
  it('is cut whole in the first clamping, 0.5 mm under the part; the second only faces', () => {
    const r = camProgram({ tris: plate, material: 'POM', tools: [], brand: 'HAAS', raw: [44, 34, 19], orient: { side: 'Z+', spin: false } });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.setups.length).toBe(2);
    const zs = (o: { lines: string[] }) => o.lines.flatMap((l) => (/^G01/.test(l) && / Z(-?[\d.]+)/.test(l) ? [Number(l.match(/ Z(-?[\d.]+)/)![1])] : []));
    const first = r.setups[0].ops.filter((o) => o.kind === 'pocket');
    expect(Math.min(...first.flatMap(zs))).toBeLessThanOrEqual(-12.5 + 1e-6);
    // The jaw tops 1 mm or more under the outline's bottom (you: the gap): 5 mm gripped at most.
    expect(r.setups[0].grip).toBeLessThanOrEqual(5 + 1e-6);
    expect(r.setups[1].ops.filter((o) => o.kind === 'pocket' || o.kind === 'finish')).toEqual([]);
  }, 300_000);
});

describe('which plan wins', () => {
  // Minutes on the machine + 2 per clamping (you: 2 minutes per clamping is right); within a minute, fewer clampings.
  it('takes the clamping more only when it saves more than the operator\'s 2 minutes and a minute more', () => {
    expect(cheaper({ minutes: 6.6, clampings: 5 }, { minutes: 8.8, clampings: 4 })).toBe(false); // 16.6 against 16.8: a tie
    expect(cheaper({ minutes: 8.8, clampings: 4 }, { minutes: 6.6, clampings: 5 })).toBe(true);
    expect(cheaper({ minutes: 5.5, clampings: 5 }, { minutes: 8.8, clampings: 4 })).toBe(true); // 15.5 against 16.8
  });
  it('between as many clampings, the faster plan, however close', () => {
    expect(cheaper({ minutes: 8.6, clampings: 4 }, { minutes: 8.8, clampings: 4 })).toBe(true);
    expect(cheaper({ minutes: 8.8, clampings: 4 }, { minutes: 8.6, clampings: 4 })).toBe(false);
  });
});

describe('the blank, side by side (you, Beta 2)', () => {
  it('turns the stock on each side of clamping 1 into the model\'s sides, turned over and a quarter turned', () => {
    // Clamping 1 with the model's Z- up (turned over about X): its Z+ is the model's Z-, its Y+ the model's Y-.
    const over = [1, 0, 0, 0, -1, 0, 0, 0, -1] as const;
    expect(toModelSides([...over], [1, 2, 3], [4, 5, 6])).toEqual({ lo: [1, 5, 6], hi: [4, 2, 3] });
    // A quarter turn about Z: clamping 1's X is the model's Y, its Y the model's X-.
    const quarter = [0, 1, 0, -1, 0, 0, 0, 0, 1] as const;
    expect(toModelSides([...quarter], [1, 2, 3], [4, 5, 6])).toEqual({ lo: [5, 1, 3], hi: [2, 4, 6] });
  });

  it('places the blank as the designer gives it, off centre, through both clampings', () => {
    // 40 x 30 x 12: X- 1, X+ 9, Y 2 each side, 2 over the top, 5 under.
    const margins = { lo: [1, 2, 5] as [number, number, number], hi: [9, 2, 2] as [number, number, number] };
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', orient: { side: 'Z+', spin: false }, margins });
    expect(r.raw).toEqual([50, 34, 19]);
    expect(r.blank).toEqual({ lo: [-21, -17, -11], hi: [29, 17, 8] });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
  }, 300_000);

  it('refuses a blank with a side inside the part (stock under 0 on any side)', () => {
    const margins = { lo: [-3, 2, 5] as [number, number, number], hi: [5, 2, 2] as [number, number, number] };
    expect(() => camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', orient: { side: 'Z+', spin: false }, margins })).toThrow(/stock/);
  });

  it('puts the Auto blank where the page draws it (clamp.ts: blankSides), and flush with a white face', () => {
    expect(blankSides([4, 4, 7])).toEqual([2, 2, 2, 2, 6.5, 0.5]);
    // The white face on top (Z+ of clamping 1): nothing over it, all 7 mm under.
    expect(blankSides([4, 4, 7], 5)).toEqual([2, 2, 2, 2, 7, 0]);
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', orient: { side: 'Z+', spin: false }, raw: [44, 34, 19] });
    expect(r.blank).toEqual({ lo: [-22, -17, -12.5], hi: [22, 17, 6.5] });
  }, 300_000);

  it('gives the page its own rule for the stock over the top (Auto)', () => {
    // The 0.5 mm method: the stock under the part first (6.5 mm, a 5 mm grip under the 1 mm gap), 0.5 to 2 over it.
    expect(blankTop(8.5)).toBe(2);
    expect(blankTop(7)).toBe(0.5);
    expect(blankTop(5)).toBe(0.5);
    expect(blankTop(3)).toBe(0.5);
  });
});

describe('the designer\'s parallels (you, Beta 2)', () => {
  // The plate in a 50 x 34 x 20.5 blank, 2 mm over its top and 6.5 under: clamping 1 holds 20.5 mm of stock.
  const margins = { lo: [5, 2, 6.5] as [number, number, number], hi: [5, 2, 2] as [number, number, number] };
  const base = { tris: plate, material: 'ALU' as const, tools: [], brand: 'HAAS' as const, orient: { side: 'Z+', spin: false }, margins };

  it('holds clamping 1 on the parallels asked for, exactly, and says which ones CAM AI would have used', () => {
    const r = camProgram({ ...base, clamps: [42] });
    const s = r.setups[0];
    expect(s.cale).toBe(42);
    expect(s.grip).toBe(3);
    // The 0.5 mm method: 3 mm grip at least, the jaw tops 1.5 mm or more under the part's bottom (6.5 mm of the stock
    // under it): 42, 41, 40.
    expect(s.cales).toEqual([42, 41, 40]);
    // The page's numbers (clamp.ts) are the planner's: 20.5 mm of stock, its bottom 18.5 mm under the top, the part 12 tall.
    expect(allowedCales(20.5, -18.5, 12)).toEqual(s.cales);
    expect(s.own).toBe(firstPick(20.5, -18.5, 12).cale);
    expect(s.own).toBe(40);
    expect(r.code).toContain('42 MM UNTERLAGE');
    expect(r.check.sized).toBe(true);
    expect(r.notes.filter((n) => n.key.startsWith('clamp'))).toEqual([]);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
  }, 300_000);

  it('refuses clamping 1 parallels whose jaws would stand where the outline is cut (the 0.5 mm method), and says so', () => {
    // 36 mm: the jaws 9 mm up, on the part's own wall, where clamping 1 cuts the outline 0.5 mm under the part.
    const r = camProgram({ ...base, clamps: [36] });
    expect(r.setups[0].cale).toBe(40);
    expect(r.notes).toContainEqual({ key: 'clampRefused', setup: 1, cale: 36 });
    expect(r.check.collisions).toBe(0);
  }, 300_000);

  it('holds a later clamping on the parallels asked for, from those the program made offers there', () => {
    const made = camProgram(base);
    const second = made.setups[1];
    const other = second.cales.find((c) => c !== second.cale)!;
    expect(other).toBeDefined();
    const r = camProgram({ ...base, clamps: [null, other] });
    expect(r.setups[0].cale).toBe(made.setups[0].cale);
    expect(r.setups[1].cale).toBe(other);
    expect(r.setups[1].own).toBe(second.cale);
    expect(r.notes.filter((n) => n.key.startsWith('clamp'))).toEqual([]);
    expect(r.code).toContain(`${other} MM UNTERLAGE`);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
  }, 300_000);

  it('finds a part that comes out bigger than the model, as the toolpath viewer does (2 mm left on its walls)', () => {
    // The 0.5 mm method keeps clamping 1's jaws off the part's walls: the walls left 2 mm out (side stock) instead.
    const r = camProgram({ ...base, sideStock: 2 });
    expect(r.check.sized).toBe(false);
    // The viewer's own test: each axis within 1.5 mm (or 5 %) of the model's, turned any way.
    const box = { lo: [0, 0, 0] as [number, number, number], hi: [40, 30, 12] as [number, number, number] };
    expect(sizeFits(box, [40, 30, 12]).length).toBeGreaterThan(0);
    expect(sizeFits(box, [12, 40, 30]).length).toBeGreaterThan(0);
    expect(sizeFits(box, [40, 34, 12])).toEqual([]);
  }, 300_000);

  it('pushes the part off the stop by the spacer asked for (15 or 50 mm, as the shop writes it), the vise checked where it stands', () => {
    const own = camProgram(base);
    const r = camProgram({ ...base, stops: [15] });
    expect(r.code).toContain('15 MM ZWISCHENLAGE IN X-');
    expect(r.setups[0].shift[0]).toBeCloseTo(own.setups[0].shift[0] + 15, 6);
    expect(r.notes.filter((n) => n.key.startsWith('clamp') || n.key.startsWith('stop'))).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.sized).toBe(true);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    // Only the shop's two: anything else is refused, and said.
    const odd = camProgram({ ...base, stops: [20] });
    expect(odd.code).not.toContain('ZWISCHENLAGE IN X-');
    expect(odd.notes).toContainEqual({ key: 'stopRefused', setup: 1, cale: 20 });
  }, 300_000);

  it('holds a long part 50 mm off the stop on what the parallels and the jaws really reach there', () => {
    // 120 x 40 x 12, a pocket in the middle; the 125 mm parallels start at the stop: 75 mm of it rests on them.
    const long = heightPart(Array.from({ length: 40 }, (_, j) => Array.from({ length: 120 }, (_, i) => (i >= 40 && i < 80 && j >= 12 && j < 28 ? 6 : 12))));
    const at = { tris: long, material: 'ALU' as const, tools: [], brand: 'HAAS' as const, orient: { side: 'Z+', spin: false }, margins: { lo: [0, 2, 5] as [number, number, number], hi: [0, 2, 2] as [number, number, number] } };
    const own = camProgram(at);
    const r = camProgram({ ...at, stops: [50] });
    expect(r.code).toContain('50 MM ZWISCHENLAGE IN X-');
    expect(own.setups[0].contact!.rest[0]).toBeGreaterThan(115);
    expect(r.setups[0].contact!.rest[0]).toBeGreaterThan(70);
    expect(r.setups[0].contact!.rest[0]).toBeLessThan(80);
    expect(r.setups[0].contact!.stop).toBe(true);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
  }, 300_000);

  it('never uses parallels that cannot hold the part, nor the table where the jaws would grip all of it: it says so', () => {
    // Clamping 2 holds about 17 mm: 25 mm parallels would leave the jaws gripping 20 mm, all of it; on the table, 45.
    const r = camProgram({ ...base, clamps: [0, 25] });
    expect(r.notes).toContainEqual({ key: 'clampRefused', setup: 1, cale: 0 });
    expect(r.notes).toContainEqual({ key: 'clampRefused', setup: 2, cale: 25 });
    expect(r.setups.map((s) => s.cale)).not.toContain(0);
    expect(r.setups.map((s) => s.cale)).not.toContain(25);
    expect(r.check.collisions).toBe(0);
  }, 300_000);

  it('rests a part by its flange on the jaw tops, its body gripped below, as the shop writes it ("SUR L\'ETAU", you)', () => {
    // A T: a 40 x 30 flange 8 mm thick over a 14 mm wide body 20 mm deep. Clamping 1 cuts beside the body (its face up);
    // clamping 2 holds the body between the jaws, the flange resting on their tops (45 mm over the table, no parallels).
    const body = (j: number) => j >= 8 && j < 22;
    const tee = columnPart(
      Array.from({ length: 30 }, (_, j) => Array.from({ length: 40 }, () => (body(j) ? 0 : 20))),
      Array.from({ length: 30 }, () => Array.from({ length: 40 }, () => 28)),
    );
    // 5 mm under the part in clamping 1 (its Z+ side, the Z- face up): the 0.5 mm method's outline and a 4 mm grip.
    const at = { tris: tee, material: 'ALU' as const, tools: [], brand: 'HAAS' as const, orient: { side: 'Z-', spin: false }, margins: { lo: [2, 2, 2] as [number, number, number], hi: [2, 2, 5] as [number, number, number] } };
    const own = camProgram(at);
    // The flange's underside, 8 mm under clamping 2's top, is offered there.
    expect(own.setups[1].ledges).toContain(8);
    const r = camProgram({ ...at, jawRests: [null, 8] });
    const s = r.setups[1];
    expect(s.onJaw).toBe(8);
    expect(s.grip).toBeCloseTo(20, 1);
    expect(s.notes).toContain("SANS CALE / EPAISSEUR DE 8 MM SUR L'ETAU");
    expect(s.notes.some((n) => /UNTERLAGE/.test(n))).toBe(false);
    // The flange lies on both jaws (8 mm of it on each), along the whole part.
    expect(Math.min(...s.contact!.rest)).toBeGreaterThan(30);
    // The table 45 mm under the jaw tops, the body's bottom 25 mm over it.
    expect(s.vise!.floor).toBeCloseTo(-8 - 45, 1);
    const an = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT });
    expect(an.setups[1].cales ?? []).toEqual([]);
    expect(r.notes.filter((n) => n.key.startsWith('clamp') || n.key.startsWith('jaw') || n.key === 'floorHit')).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.sized).toBe(true);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
    // A depth with no flange there is refused, and said.
    const odd = camProgram({ ...at, jawRests: [null, 12] });
    expect(odd.setups[1].onJaw).toBeUndefined();
    expect(odd.notes).toContainEqual({ key: 'jawRefused', setup: 2, cale: 12 });
  }, 900_000);

  it('holds a tall part on the table after the turn, no parallels, the note says so and no tool comes within 0.5 mm of the table (you)', () => {
    // 40 x 24 x 50 with a 6 x 6 hole through it. Clamping 1 cuts the outline and the hole 0.5 mm under the part (the
    // 0.5 mm method, 5 mm under it), so the table holds it after the turn: the jaws grip 45 mm of the part itself.
    const tall = heightPart(Array.from({ length: 24 }, (_, j) => Array.from({ length: 40 }, (_, i) => (i >= 17 && i < 23 && j >= 9 && j < 15 ? 0 : 50))));
    const at = { tris: tall, material: 'ALU' as const, tools: [], brand: 'HAAS' as const, orient: { side: 'Z+', spin: false }, margins: { lo: [2, 2, 5] as [number, number, number], hi: [2, 2, 2] as [number, number, number] } };
    const r = camProgram({ ...at, clamps: [null, 0] });
    const s = r.setups[1];
    expect(s.cales).toContain(0);
    expect(s.cale).toBe(0);
    expect(s.grip).toBe(45);
    expect(r.code).toContain('OHNE UNTERLAGE / TEIL AUF DEM TISCH');
    expect(r.code).not.toContain('0 MM UNTERLAGE');
    expect(s.vise!.floor).toBeCloseTo(-50, 6);
    const zs = s.ops.flatMap((o) => o.lines.filter((l) => !/^\s*(T\d|M0|\()|G53|G28|G52|G43/.test(l)).flatMap((l) => [...l.split('(')[0].matchAll(/Z(-?\d*\.?\d*)/g)].map((m) => Number(m[1]))));
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(-49.5 - 1e-6);
    expect(r.notes.filter((n) => n.key.startsWith('clamp') || n.key === 'floorHit')).toEqual([]);
    const an = analyseProgram(parseToolpath(r.code, speedsFor('HAAS')), { jawHeight: DEFAULT_JAW_HEIGHT });
    expect(an.setups[1].rejects).toEqual([]);
    expect(an.setups[1].cales ?? []).toEqual([]);
    expect(r.check.collisions).toBe(0);
    expect(r.check.misplaced).toBe(0);
    expect(r.check.sized).toBe(true);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 600_000);
});
