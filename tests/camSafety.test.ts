import { describe, expect, it } from 'vitest';
import { camProgram, checkProgram, commentSafe, fineCuts, finerRapids, gougeOf } from '../src/lib/cam/program';
import type { Tool } from '../src/types';
import { heightPart, plateWithCounterbore, plateWithHoles, pocketWithHole } from './heightPart';
import { parseToolpath, speedsFor } from '../src/lib/toolpath';

// A 40x30x12 plate with a 20x12 pocket 6 deep in its top.
const plate = heightPart(Array.from({ length: 30 }, (_, j) => Array.from({ length: 40 }, (_, i) => (i >= 10 && i < 30 && j >= 9 && j < 21 ? 6 : 12))));

describe('the safety double check', () => {
  const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 17], orient: { side: 'Z+', spin: false } });
  const lines = r.code.split('\n');

  it("CAM AI's own program: no holder in the material, no rapid through it", () => {
    expect(r.check).toMatchObject({ holders: 0, rapids: 0, collisions: 0 });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  });

  it('catches a rapid planted through the stock', () => {
    // Straight across the plate 3 mm down, at rapid, before the first end mill starts cutting.
    const at = lines.findIndex((l) => /TOOLPATH FRAESEN/.test(l));
    const start = lines.findIndex((l, i) => i > at && /G00 G90 X/.test(l));
    const planted = [...lines.slice(0, start + 1), 'N9 G00 Z-3.', 'N9 G00 X60.', ...lines.slice(start + 1)].join('\n');
    const check = checkProgram(plate, planted, 'HAAS', undefined, r.pose);
    expect(check.rapids).toBeGreaterThan(0);
    // Straight down into the solid stock and across it: never taken for a graze (never run at feed).
    expect(check.grazes).toEqual([]);
  }, 300_000);

  it("catches a drilling cycle whose R plane is inside the stock (its rapid down to R goes through it)", () => {
    // Right after the first end mill is loaded, before it has cut anything: a hole in the middle of
    // the pocket, its R plane 2 mm under the top that is still there. Not a graze: G01 cannot fix it.
    const at = lines.findIndex((l) => /TOOLPATH FRAESEN/.test(l));
    const start = lines.findIndex((l, i) => i > at && /G00 G90 X/.test(l));
    const planted = [...lines.slice(0, start + 1), 'N9 G00 Z5.', 'N9 G98 G81 X0. Y0. Z-4. R-2. F100.', 'N9 G80', ...lines.slice(start + 1)].join('\n');
    const check = checkProgram(plate, planted, 'HAAS', undefined, r.pose);
    expect(check.rapids).toBeGreaterThan(0);
    expect(check.grazes).toEqual([]);
  }, 300_000);

  it('catches a holder planted in the part (a tool typed too short for its depth)', () => {
    // The first end mill typed 2 mm long: its holder goes down into the pocket's walls.
    const at = lines.findIndex((l) => /TOOLPATH FRAESEN/.test(l));
    const len = lines.findIndex((l, i) => i > at && /LENGTH [\d.]+ MM/.test(l));
    const planted = lines.map((l, i) => (i === len ? l.replace(/LENGTH [\d.]+ MM/, 'LENGTH 2.00 MM') : l)).join('\n');
    const c = checkProgram(plate, planted, 'HAAS', undefined, r.pose);
    expect(c.holders).toBeGreaterThan(0);
    expect(c.collisions).toBeGreaterThan(0);
  }, 300_000);

  it('sees a cut 0.8 mm into the part that the check is too coarse to see (the study: E1)', () => {
    // A groove 0.8 mm deep across the faced top, beside the pocket, by the first end mill. The check's grid (about
    // 0.43 mm here) needs a difference 3 samples thick; the finer one's (about 0.23 mm) holds 3 in 0.8 mm.
    const at = lines.findIndex((l) => /TOOLPATH FRAESEN/.test(l));
    const start = lines.findIndex((l, i) => i > at && /G00 G90 X/.test(l));
    // Back over its own start after the groove (the program goes on from there).
    const back = `N9 G00 ${lines[start].match(/X-?[\d.]+ Y-?[\d.]+/)![0]}`;
    const planted = [...lines.slice(0, start + 1), 'N9 G00 X-18. Y11.', 'N9 G00 Z1.', 'N9 G01 Z-.8 F200.', 'N9 G01 X18.', 'N9 G00 Z5.', back, ...lines.slice(start + 1)].join('\n');
    expect(gougeOf(checkProgram(plate, planted, 'HAAS', undefined, r.pose))).toBeLessThan(5);
    const fine = fineCuts(plate, planted, 'HAAS', undefined, r.pose);
    expect(Math.max(0, ...fine.map((p) => p.mm3))).toBeGreaterThan(5);
    // CAM AI's own program: nothing.
    expect(fineCuts(plate, r.code, 'HAAS', undefined, r.pose)).toEqual([]);
    expect(gougeOf(r.check)).toBeLessThan(5);
  }, 300_000);
});

describe('a machine tool without a length (safety)', () => {
  it('is never sent down into the part: its holder could not be checked', () => {
    // A 40x30x12 plate with a slot 7.5 wide, 20 long, 6 deep: the machine's Ø7 mill (no length typed in the
    // inventory) is the largest that fits it. Taken as 99 mm long, it went in with "LENGTH 0.00 MM", its holder unchecked.
    const slot = pocketWithHole(40, 30, 12, [10, 11.25, 30, 18.75], 6, { c: [20, 15], d: 2 });
    const tools: Tool[] = [{ id: 'm7', number: 7, category: 'fraise', description: 'Fraise', diameter: 7, length: 0 }];
    const r = camProgram({ tris: slot, material: 'ALU', tools, brand: 'HAAS', raw: [44, 34, 17], orient: { side: 'Z+', spin: false } });
    expect(r.code).not.toMatch(/DIAMETER 7\.00 MM/);
    expect(r.check).toMatchObject({ holders: 0, collisions: 0 });
  }, 300_000);
});

describe('drilling before the pocket above the hole is milled (shop order)', () => {
  // A 40x30x12 plate, a 20x14 pocket 6 deep, a Ø4 hole through the pocket's floor.
  const part = pocketWithHole(40, 30, 12, [10, 8, 30, 22], 6, { c: [20, 15], d: 4 });
  const tool = (number: number, category: Tool['category'], diameter: number, length: number): Tool => ({ id: `t${number}`, number, category, description: '', diameter, length });
  const tools = [tool(1, 'tourteau', 40, 30), tool(2, 'fraise', 10, 40), tool(3, 'fraise', 4, 25), tool(4, 'foret', 4, 50)];
  const r = camProgram({ tris: part, material: 'ALU', tools, brand: 'HAAS', raw: [44, 34, 17], orient: { side: 'Z+', spin: false } });

  it('starts every cycle above the material still over the hole (R 0.5 mm over it, the owner\'s rule; the shop wrote R2)', () => {
    const lines = r.code.split('\n');
    const g52 = lines.flatMap((l, i) => (/G52 /.test(l) ? [i] : []));
    const cycles = lines.slice(g52[0], g52[1] ?? lines.length).filter((l) => /G8[13] |G73 /.test(l));
    expect(cycles.length).toBeGreaterThan(0);
    // The hole drilled before the pocket: the pocket's material is still over it, up to Z0.
    for (const l of cycles) expect(Number(l.match(/R(-?[\d.]+)/)![1])).toBeGreaterThanOrEqual(0.5);
    expect(r.check).toMatchObject({ rapids: 0, collisions: 0 });
  }, 300_000);
});

describe('through holes and the parallels (the 0.5 mm method: stock under the part, never a parallel)', () => {
  // A 60x40x8 plate, no stock round it but 5 mm under it (0.5 over): a Ø3.3 hole in the middle, between the parallels,
  // and one 3.5 mm from the front edge, over the front parallel (6 mm wide, 0.3 mm in from the edge). Before the
  // method it was held as it is and the second went the shop's 1 mm into the parallel; now both go into the stock.
  const plate = plateWithHoles(60, 40, 8, [{ c: [30, 20], d: 3.3 }, { c: [30, 3.5], d: 3.3 }]);
  const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [60, 40, 13.5], orient: { side: 'Z+', spin: false } });
  /** The Z of each cycle the Ø3.3 drill runs, per clamping (its first section in it). */
  const depths = (clamping: number) => {
    const lines = r.code.split('\n');
    const g52 = lines.flatMap((l, i) => (/G52 /.test(l) ? [i] : []));
    const from = lines.findIndex((l, i) => i > (g52[clamping - 1] ?? 0) - 12 && /TOOLPATH BOHREN_3\.3MM/.test(l) && (clamping === 1 || i > g52[0]));
    const to = lines.findIndex((l, i) => i > from + 12 && /TOOLPATH/.test(l));
    return lines.slice(from, to).flatMap((l) => (/G8[13] |G73 /.test(l) ? [Number(l.match(/Z(-?[\d.]+)/)![1])] : [])).sort((a, b) => a - b);
  };

  it('drills both out in clamping 1, full size 0.5 mm past the part, into the stock under it: neither reaches a parallel, never drilled again', () => {
    // One cycle for both (the same depth: the second hole's line carries no Z).
    const cycles = depths(1);
    expect(cycles.length).toBeGreaterThan(0);
    // Out at full size: the point 0.3 d + 0.5 under the part, both.
    for (const z of cycles) expect(z).toBeCloseTo(-8 - (0.3 * 3.3 + 0.5), 2);
    // You: a hole through the part is made in one clamping (from the other side it would not meet it on one axis).
    expect(r.code.split('\n').filter((l) => /TOOLPATH BOHREN_3\.3MM/.test(l))).toHaveLength(1);
    expect(r.short).toBe(0);
    expect(r.notes.map((n) => n.key)).not.toContain('holeShort');
    expect(r.check).toMatchObject({ cales: 0, collisions: 0, holders: 0, rapids: 0 });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  });

  it('refuses the plate held as it is, with no stock under it: the outline and holes cannot go 0.5 mm under it', () => {
    expect(() => camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [60, 40, 8], orient: { side: 'Z+', spin: false } })).toThrow(/thinBlank/);
  });
});

describe('a through hole drilled after the turn, from its counterbore (the shop\'s 1 mm into a parallel)', () => {
  it('drills it from the counterbore\'s side over the back parallel: the shop\'s full 1 mm into it (0.95, the check\'s margin), no more', () => {
    // A 60 x 40 x 12 plate, a Ø3.3 hole 4 mm from its edge with a Ø6 counterbore 4 deep from its bottom face: made from
    // there (the counterbore rule, kept with the 0.5 mm method), after the turn, over the parallel under that edge.
    const tris = plateWithCounterbore(60, 40, 12, { c: [30, 4], d: 3.3, D: 6, depth: 4 });
    const r = camProgram({ tris, material: 'ALU', tools: [], brand: 'HAAS', raw: [64, 44, 19], orient: { side: 'Z+', spin: false } });
    const s = r.setups.find((x) => x.side === 'Z-')!;
    const z = s.ops.filter((o) => o.kind === 'drill' && Math.abs(o.tool.diameter - 3.3) < 0.01).flatMap((o) => o.lines.filter((l) => /G8[13] |G73 /.test(l)).map((l) => Number(l.match(/ Z(-?[\d.]+)/)![1])));
    expect(z.length).toBeGreaterThan(0);
    expect(Math.min(...z)).toBeGreaterThanOrEqual(-12 - 0.95 - 1e-6);
    expect(Math.min(...z)).toBeLessThanOrEqual(-12 - 0.9);
    expect(r.check).toMatchObject({ cales: 0, collisions: 0 });
  }, 600_000);
});

describe('no tool deeper than 1 mm into a parallel (shop rule for CAM AI)', () => {
  it('a narrow plate with a hole milled through over the front parallel: with the stock under it the cut never reaches the parallel', () => {
    // 40 x 9 x 5.5, a Ø4.5 hole through it near the front edge, over the front parallel: milled 0.5 mm under the part
    // into the 5 mm of stock under it (the 0.5 mm method; before, held as it is, it went up to 1 mm into the parallel).
    const holed = plateWithHoles(40, 9, 5.5, [{ c: [20, 2.6], d: 4.5 }]);
    const r = camProgram({ tris: holed, material: 'POM', tools: [], brand: 'HAAS', raw: [40, 9, 11], orient: { side: 'Z+', spin: false } });
    expect(r.check).toMatchObject({ cales: 0, collisions: 0, holders: 0, rapids: 0 });
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 900_000);
});

describe('text from outside in the program', () => {
  it("a ')' in the model's file name cannot end the comment and add commands", () => {
    const name = '100201637205 TOP PLATE)#5223=#5223-30(';
    expect(commentSafe(name)).toBe('100201637205 TOP PLATE 5223 5223-30');
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 17], orient: { side: 'Z+', spin: false }, name });
    const header = r.code.split('\n').find((l) => l.includes('TOP PLATE'))!;
    // One comment, nothing outside it.
    expect(header).toMatch(/^(N\d+ )?\([^()]*\)$/);
    expect(r.code).not.toContain('#5223');
    // A whole program is made: more than the default 5 s on a busy machine.
  }, 180_000);

  it('keeps an ordinary name, upper case', () => {
    expect(commentSafe('o2999411 top-plate_v2.1')).toBe('O2999411 TOP-PLATE_V2.1');
    expect(commentSafe('  ')).toBe('TEIL');
  });
});

describe('spot drilling as the shop does it', () => {
  it('spots the holes under 4 mm only (docs/knowledge: strategy.spotSmallDrills)', () => {
    // A Ø3.3 and a Ø5 hole through a 40 x 30 x 8 plate.
    const holed = plateWithHoles(40, 30, 8, [{ c: [10, 15], d: 3.3 }, { c: [30, 15], d: 5 }]);
    const r = camProgram({ tris: holed, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 13], orient: { side: 'Z+', spin: false } });
    const tp = parseToolpath(r.code, speedsFor('HAAS'));
    const holesBy = (re: RegExp) => tp.moves.filter((m) => m.kind === 'drill' && re.test(m.op ?? '')).map((m) => Math.round(m.points[0][0]));
    expect(holesBy(/^BOHREN/).sort((a, b) => a - b)).toEqual([-10, 10]);
    expect(holesBy(/^ZENTRIER/)).toEqual([-10]);
    expect(r.check.match).toBeGreaterThanOrEqual(0.99);
  }, 600_000);
});


describe('rapids the check is too coarse to see', () => {
  it('feeds a rapid down through stock the last part of the way, from 1 mm above the highest it touches on a finer grid', () => {
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 17], noNest: true, orient: { side: 'Z+', spin: false } });
    expect(finerRapids(r.code, 'HAAS')).toBe(r.code);
    // After the facing, a rapid down 1 mm into the outside stock (cut only later), beside the part's X- face.
    const lines = r.code.split('\n');
    const at = lines.findIndex((l, i) => i > lines.findIndex((x) => /TOOLPATH FRAESEN/.test(x)) && /^N\d+ G00 Z/.test(l));
    // From 2 mm up (the approach there may go straight on lower, written as one line).
    const bad = [...lines.slice(0, at + 1), 'N0 G00 Z2.', 'N0 G00 X-21. Y0.', 'N0 G00 Z-1.', 'N0 G00 Z2.', ...lines.slice(at + 1)].join('\n');
    const fixed = finerRapids(bad, 'HAAS').split('\n');
    const k = fixed.findIndex((l) => / G00 X-21\. Y0\.$/.test(l));
    // The stock's top is Z0 (faced): the rapid stops 1 mm over it, plus up to a cell of the finer grid.
    const stop = Number(fixed[k + 1].match(/ G00 Z(-?[\d.]+)$/)?.[1]);
    expect(stop).toBeGreaterThanOrEqual(1);
    expect(stop).toBeLessThanOrEqual(1.3);
    expect(fixed[k + 2]).toMatch(/ G01 Z-1\. F\d+\.?$/);
    // The rest at the feed in force, when the moves after it go on without one (a review finding: it took the
    // next F written further on, 1680, and the moves after it ran at that instead of 840).
    const modal = [...lines.slice(0, at + 1), 'N0 G00 Z2.', 'N0 G00 X-21. Y0.', 'N0 G01 X-21. Y.5 F840.', 'N0 G00 Z-1.', 'N0 G01 Z-1.5', 'N0 G01 X-21.1 Y0.', 'N0 G01 X-21. Y1. F1680.', 'N0 G00 Z2.', ...lines.slice(at + 1)].join('\n');
    const out = finerRapids(modal, 'HAAS').split('\n');
    const j = out.findIndex((l) => / G01 X-21\. Y\.5 F840\.$/.test(l));
    expect(out[j + 1]).toMatch(/ G00 Z/);
    expect(out[j + 2]).toMatch(/ G01 Z-1\. F840\.$/);
    expect(out[j + 3]).toMatch(/ G01 Z-1\.5$/);
  }, 300_000);

  it('on the check’s own grid feeds only a rapid that grazes stock with its rim; one deeper in stays a collision', () => {
    const r = camProgram({ tris: plate, material: 'ALU', tools: [], brand: 'HAAS', raw: [44, 34, 17], noNest: true, orient: { side: 'Z+', spin: false } });
    const lines = r.code.split('\n');
    const at = lines.findIndex((l, i) => i > lines.findIndex((x) => /TOOLPATH FRAESEN/.test(x)) && /^N\d+ G00 Z/.test(l));
    const r0 = r.setups[0].ops.find((o) => o.name.startsWith('FRAESEN'))!.tool.diameter / 2;
    const down = (x: number) => [...lines.slice(0, at + 1), `N0 G00 X${(Math.round(x * 1000) / 1000).toFixed(3)} Y0.`, 'N0 G00 Z-1.', 'N0 G00 Z2.', ...lines.slice(at + 1)].join('\n');
    // Its rim 0.3 mm into the outside stock (the raw block's face at X-22): rewritten.
    const rim = finerRapids(down(-22 - r0 + 0.3), 'HAAS', undefined, 2_000_000, true);
    expect(rim).toMatch(/G01 Z-1\. F/);
    // Its axis over the stock: left a rapid (the check locks it), unless asked to feed any.
    const deep = down(-21);
    expect(finerRapids(deep, 'HAAS', undefined, 2_000_000, true)).toBe(deep);
    expect(finerRapids(deep, 'HAAS')).toMatch(/G01 Z-1\. F/);
  }, 300_000);
});

describe('the overcut the check reports (gougeOf)', () => {
  it('adds up every piece cut into the part: four of 3.7 mm³ are one bad part, never four under the 5 mm³ limit', () => {
    const piece = (kind: 'cut' | 'left', mm3: number) => ({ kind, mm3, min: [0, 0, 0] as [number, number, number], max: [1, 1, 1] as [number, number, number], move: null });
    const check = { pieces: [piece('cut', 3.7), piece('cut', 3.7), piece('left', 40), piece('cut', 3.7), piece('cut', 3.7)] } as Parameters<typeof gougeOf>[0];
    expect(gougeOf(check)).toBe(15);
    expect(gougeOf({ ...check, pieces: [piece('left', 40)] })).toBe(0);
  });
});
