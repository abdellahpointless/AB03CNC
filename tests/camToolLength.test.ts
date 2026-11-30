import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram } from '../src/lib/cam/program';
import { layouts } from '../src/lib/cam/layouts';
import { haasTools } from '../src/lib/defaultTools';
import { feedPoints } from '../src/lib/cam/depthCheck';
import { catalog } from '../src/lib/cam/tools';

/*
 * You (2026-11-30, A060): each operation's end mill is the shortest of the machine's that reaches it (2 mm over the
 * stock's top for the holder), a longer one of the machine's only when none shorter reaches, one not in the machine only
 * when none of the machine's does. The rest mill was a 5 x 58 the machine does not have (5 x 33 in it) on this part.
 */

describe('the shortest tool that reaches, the machine’s first', () => {
  it.each(['feat-counterbore-break', 'rule-tooth'])('%s: no end mill longer than a machine one of its Ø that reaches', async (name) => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
    const ls = layouts(tris);
    const l = ls[Math.max(0, ls.findIndex((x) => x.fits))];
    const raw = l.size.map((v, k) => Math.round((v + [4, 4, 7][k]) * 10) / 10) as [number, number, number];
    const r = camProgram({ tris, faces, material: 'POM', tools: haasTools, brand: 'HAAS', raw, orient: { side: l.side, spin: l.spin } });
    const cat = catalog('POM', haasTools);
    const longer = r.setups.flatMap((s) => {
      let top = 0;
      for (const o of s.ops) if (o.purpose === 'face') feedPoints(o.lines, (_x, _y, z) => (top = Math.max(top, z)));
      return s.ops
        .filter((o) => o.tool.type === 'SF')
        .flatMap((o) => {
          let deep = Infinity;
          feedPoints(o.lines, (_x, _y, z) => (deep = Math.min(deep, z)));
          const need = top - deep + 2;
          const shorter = cat.find((c) => c.type === o.tool.type && Math.abs(c.diameter - o.tool.diameter) < 0.01 && c.inMachine && c.length >= need && c.length < o.tool.length && (c.role ?? '') === (o.tool.role ?? ''));
          return shorter && (o.tool.inMachine || shorter.inMachine) ? [`${s.side} ${o.purpose} ${o.tool.code} (a ${shorter.code} reaches)`] : [];
        });
    });
    expect(longer).toEqual([]);
    expect(r.setups.flatMap((s) => s.ops).filter((o) => o.tool.type === 'SF').every((o) => o.tool.inMachine)).toBe(true);
  }, 600_000);
});
