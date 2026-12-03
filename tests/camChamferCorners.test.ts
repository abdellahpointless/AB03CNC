import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { exactFaces, faceEdges } from '../src/lib/cam/faces';
import { meshBrep } from '../src/lib/plan/stepBrep';
import { recognizeFaces } from '../src/lib/cam/recognize';
import { chamferCorners } from '../src/lib/cam/chamferCorners';
import { camProgram } from '../src/lib/cam/program';
import { layouts } from '../src/lib/cam/layouts';
import { haasTools } from '../src/lib/defaultTools';

/*
 * You (2026-12-02): "that line of chamfering is impossible to be made with any CAM software, so CAM AI must alert the
 * user", and no ball end mill where an end mill and the graver do. rule-chamfer-corner (make_rule_parts.py): two vertical
 * edges beveled 2 mm, then the top edges chamfered 0.5 (the bevels' top edges too); at the other end three edges chamfered
 * 0.5 at once, meeting in a triangle.
 */
async function read(name: string) {
  const bytes = new Uint8Array(readFileSync(`tests/models/${name}.step`));
  const { tris, faces } = await stepMesh(bytes);
  const brep = meshBrep(bytes, tris, faces!) ?? undefined;
  const exact = exactFaces(tris, faces!, brep);
  return { tris, faces: faces!, brep, exact, shapes: recognizeFaces(tris, faces!, exact).features };
}

describe('chamfer corners no tool makes as drawn', () => {
  it('finds the bevels’ chamfered top edges and the three-chamfer triangles, nothing else', async () => {
    const { tris, faces, exact, shapes } = await read('rule-chamfer-corner');
    const found = chamferCorners(exact, faceEdges(tris, faces), shapes);
    const normals = found.flatMap((c) => c.faces).map((id) => exact.find((e) => e.id === id)!.n.map((v) => Math.round(Math.abs(v) * 1000) / 1000));
    expect(normals.sort()).toEqual([
      [0.5, 0.5, 0.707],
      [0.5, 0.5, 0.707],
      [0.577, 0.577, 0.577],
      [0.577, 0.577, 0.577],
    ]);
    expect(found.every((c) => shapes[c.i].kind === 'chamfer')).toBe(true);
  });

  it('flags no ordinary chamfer: along edges, on vertical edges, round a pocket, under a lip', async () => {
    for (const name of ['cat-vertical-chamfer', 'feat-chamfer-slot', 'feat-chamfer-holes', 'rule-stepped-chamfer', 'rule-hidden-chamfer']) {
      const { tris, faces, exact, shapes } = await read(name);
      expect(chamferCorners(exact, faceEdges(tris, faces), shapes), name).toEqual([]);
    }
    // Five models read: over the 5 s default on a busy machine.
  }, 60_000);

  it('plans no ball end mill for them and names them, with their faces, for the operator', async () => {
    const { tris, faces, brep } = await read('rule-chamfer-corner');
    const ls = layouts(tris);
    const l = ls[Math.max(0, ls.findIndex((x) => x.fits))];
    const raw = l.size.map((v, k) => Math.round((v + [4, 4, 7][k]) * 10) / 10) as [number, number, number];
    const input = { tris, faces, brep, material: 'POM', tools: haasTools, brand: 'HAAS' as const, raw, orient: { side: l.side, spin: l.spin } };
    const r = camProgram(input);
    expect(r.setups.flatMap((s) => s.ops).filter((o) => o.purpose === 'slope')).toEqual([]);
    expect(r.missing.filter((m) => m.category === 'fraise boule')).toEqual([]);
    const notes = r.notes.filter((n) => n.key === 'chamferCorner');
    const want = chamferCorners(exactFaces(tris, faces, brep), faceEdges(tris, faces), recognizeFaces(tris, faces, exactFaces(tris, faces, brep)).features);
    expect(notes.map((n) => ({ i: n.i, faces: n.faces }))).toEqual(want);
    expect(notes.reduce((t, n) => t + n.count!, 0)).toBe(4);
  }, 300_000);
});
