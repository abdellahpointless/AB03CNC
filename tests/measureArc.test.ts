import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { exactFace, exactFaces } from '../src/lib/cam/faces';
import { holeOfMesh } from '../src/lib/measure';

describe('measuring an open arc on a STEP model', () => {
  // The owner (2026-11-30): a click on an arc measures it like a hole. A slot's round end is an open arc, tangent to its
  // straight walls: the mesh-only finder runs on into those walls and finds no circle.
  it('a slot end: its own Ø from the exact face, where the mesh alone gives none', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/feat-open-slots.step')));
    const arcs = exactFaces(tris, faces).filter((f) => f.kind === 'cylinder' && f.concave && (f.span ?? 360) < 359);
    expect(arcs.length).toBeGreaterThan(0);
    const a = arcs[0];
    const one = exactFace(tris, faces, a.id);
    expect(one.kind).toBe('cylinder');
    expect(one.r).toBeCloseTo(a.r!, 6);
    expect(holeOfMesh(tris, a.tris[0])).toBeNull();
  }, 120_000);
});
