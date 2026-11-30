import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanDbTool, fastMatch, fastRows, type ToolDb } from '../src/lib/cam/toolDb';
import { catalog, cutData, LIBRARY } from '../src/lib/cam/tools';
import { haasTools } from '../src/lib/defaultTools';
import { stepMesh } from '../src/lib/step';
import { camProgram } from '../src/lib/cam/program';
import { bounds } from '../src/lib/cam/geom';

/*
 * Fast cutting conditions (you, 2026-11-30): kept per tool and material in the tool database, read from the shop's sheet
 * (only onto the tools it names), used when a program is made fast. The values here are made up, not the shop's.
 */

const lib = (fam: 'ALU' | 'POM' | 'FH') => LIBRARY[fam].map((x) => ({ code: x.code, type: x.type, d: x.d, length: x.length }));
const sf = (fam: 'ALU' | 'POM' | 'FH', d: number, length: number) => LIBRARY[fam].find((x) => x.type === 'SF' && x.d === d && x.length === length)!.code;

describe('fast cutting conditions in the tool database', () => {
  it('keeps them per material of the tool’s family, in range, and refuses anything else', () => {
    const code = sf('POM', 8, 44);
    expect(cleanDbTool('POM', code, { fast: { POM: { pocket: { s: 9000, f: 1600, ap: 7 } }, PEEK: { contour: { f: 900 } } } })).toEqual({ fast: { POM: { pocket: { s: 9000, f: 1600, ap: 7 } }, PEEK: { contour: { f: 900 } } } });
    expect(cleanDbTool('POM', code, { fast: { ALU: { pocket: { s: 9000 } } } })).toBeNull();
    expect(cleanDbTool('POM', code, { fast: { POM: { pocket: { s: 999999 } } } })).toBeNull();
    expect(cleanDbTool('POM', code, { fast: { POM: { nope: { s: 9000 } } } })).toBeNull();
    expect(cleanDbTool('POM', code, { removed: true, fast: { POM: { pocket: { s: 9000 } } } })).toBeNull();
  });

  it('reads the sheet: header left out, a Ø written 1,5 kept whole, an empty speed left unset, a feed for one material only', () => {
    const rows = fastRows(['material;tool;op;speed;depth;feed', 'FH/POM;Fraise 8 x 44;Tasch;9000;7;1600', 'ALU/MS;Frais 1,5X10;Profil;;0.4;250', 'FH/POM;Frais boule 10;Profil;9000;;12000 / POM', ';;;;;', 'FH/POM;Foret 5;perçage;2500;;800'].join('\n'));
    expect(rows.map((r) => r.line)).toEqual([2, 3, 4, 6]);
    expect(rows[0]).toMatchObject({ materials: ['FH', 'EPO', 'RESOPAL', 'POM'], tool: 'Fraise 8 x 44', cut: { s: 9000, ap: 7, f: 1600 } });
    expect(rows[1]).toMatchObject({ materials: ['ALU', 'MS'], tool: 'Frais 1,5X10', cut: { ap: 0.4, f: 250 } });
    expect(rows[1].cut.s).toBeUndefined();
    expect(rows[2].materials).toEqual(['POM']);
    expect(rows[2].cut).toEqual({ s: 9000, f: 12000 });
  });

  it('puts a row on the database’s tools it names, and only those', () => {
    expect(fastMatch({ tool: 'Fraise 8 x 44', op: 'Tasch' }, lib('POM'))).toEqual([{ code: sf('POM', 8, 44), kinds: ['pocket'] }]);
    expect(fastMatch({ tool: 'Fraise 8 x 44', op: 'Profil' }, lib('POM'))).toEqual([{ code: sf('POM', 8, 44), kinds: ['contour', 'finish'] }]);
    // Round figures: the nearest length within 3 mm (5 x 55 is the database's 5 x 58), none further off.
    expect(fastMatch({ tool: 'Frais 5 x 55', op: 'Tasch' }, lib('POM'))).toEqual([{ code: sf('POM', 5, 58), kinds: ['pocket'] }]);
    expect(fastMatch({ tool: 'Frais 3 x 55', op: 'Tasch' }, lib('POM'))).toEqual([]);
    // No length: every one of that Ø; a drill's own length when given.
    expect(fastMatch({ tool: 'Fraise 20', op: 'Tasch' }, lib('POM')).length).toBe(LIBRARY.POM.filter((x) => x.type === 'SF' && x.d === 20).length);
    expect(fastMatch({ tool: 'Foret 4 x 55', op: 'perçage' }, lib('POM')).map((m) => m.code)).toEqual(LIBRARY.POM.filter((x) => x.type === 'SB' && x.d === 4 && x.length === 55).map((x) => x.code));
    expect(fastMatch({ tool: 'Frais boule 10', op: 'Profil' }, lib('POM'))).toEqual(LIBRARY.POM.filter((x) => x.type === 'KF' && x.d === 10).map((x) => ({ code: x.code, kinds: ['ball'] })));
    expect(fastMatch({ tool: 'Chanfraine', op: 'perçage' }, lib('POM')).map((m) => m.code)).toEqual(LIBRARY.POM.filter((x) => x.type === 'ST').map((x) => x.code));
    // EP (roughing) first on the roughing mill of that size; none of that length: the plain one.
    expect(fastMatch({ tool: 'FRAIS 16X49 EP', op: 'Tasch' }, lib('ALU'))).toEqual([{ code: sf('ALU', 16, 49), kinds: ['pocket'] }]);
    expect(fastMatch({ tool: 'Frais 12 x 99', op: 'Tasch' }, lib('ALU'))).toEqual([]);
  });

  it('is used only when the program is made fast, for its material, as the shop gave it (not held to CAM AI’s load limit)', () => {
    const code = sf('POM', 8, 44);
    const toolDb: ToolDb = { POM: { [code]: { fast: { POM: { pocket: { s: 9000, f: 3000, ap: 12 } } } } } };
    const fast = catalog('POM', haasTools, { toolDb, fast: true }).find((x) => x.code === code)!;
    const c = cutData(fast, 'pocket', 'POM');
    expect([c.s, c.f, c.ap, c.fast, !!c.unsafe]).toEqual([9000, 3000, 12, true, false]);
    // Not made fast, or another material of the family (PEEK has none here): the usual values.
    const plain = cutData(catalog('POM', haasTools, { toolDb }).find((x) => x.code === code)!, 'pocket', 'POM');
    expect(plain.fast).toBeUndefined();
    expect(plain.s).not.toBe(9000);
    expect(cutData(catalog('PEEK', haasTools, { toolDb, fast: true }).find((x) => x.code === code)!, 'pocket', 'PEEK').fast).toBeUndefined();
    // Over the machine's limits, still capped.
    const capped = cutData(fast, 'pocket', 'POM', { maxRpm: 6000, maxFeed: 2000 });
    expect([capped.s, capped.f]).toEqual([6000, 2000]);
  });

  it('makes a faster program with them, the part the same', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-keyhole.step')));
    const b = bounds(tris);
    const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as [number, number, number];
    const base = { material: 'POM', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw };
    // Every end mill twice as fast as its template, the depths as they are.
    const toolDb: ToolDb = { POM: Object.fromEntries(LIBRARY.POM.filter((x) => x.type === 'SF').map((x) => [x.code, { fast: { POM: Object.fromEntries(x.ops.filter((o) => o.kind === 'pocket' || o.kind === 'contour').map((o) => [o.kind, { f: Math.min(30000, Math.round(o.feed * 2)) }])) } }])) };
    const normal = camProgram({ ...base, toolDb });
    const fast = camProgram({ ...base, toolDb, fast: true });
    expect(fast.check.minutes).toBeLessThan(normal.check.minutes);
    expect(fast.check.match).toBeGreaterThanOrEqual(0.99);
    expect(fast.setups.flatMap((s) => s.ops).some((o) => o.cut.fast)).toBe(true);
    expect(normal.setups.flatMap((s) => s.ops).some((o) => o.cut.fast)).toBe(false);
  }, 600_000);
});
