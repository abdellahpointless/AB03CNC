import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { curvature, matchMesh, normalAt, readBrep, type Brep } from '../src/lib/plan/stepBrep';
import type { Vec3 } from '../src/lib/plan/model';

/*
 * Phase 1 of the owner's full-coverage brief: every face's exact surface, sense and edges read from the STEP text, face i
 * being the mesh's face i (checked on the triangles), units honoured, edges convex or concave, curvature signed.
 */
const brep = (name: string): Brep => readBrep(readFileSync(`tests/models/${name}.step`, 'latin1'))!;

describe('the STEP text B-rep', () => {
  it('matches the mesh face for face on every test part', async () => {
    for (const f of readdirSync('tests/models').filter((x) => x.endsWith('.step'))) {
      const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${f}`)));
      const b = readBrep(readFileSync(`tests/models/${f}`, 'latin1'));
      expect(b, f).not.toBeNull();
      const m = matchMesh(b!, tris, faces);
      expect(m.bad, f).toEqual([]);
      expect(m.worst, f).toBeLessThan(0.02);
    }
  }, 600_000);

  it('reads a cube: six planes, outward normals, twelve convex edges', () => {
    const b = brep('cube-mm');
    expect(b.faces.map((f) => f.surface.type)).toEqual(['PL', 'PL', 'PL', 'PL', 'PL', 'PL']);
    expect(b.edges).toHaveLength(12);
    expect(b.edges.every((e) => e.convexity === 1 && Math.abs(e.dihedralDeg! - 90) < 1e-6)).toBe(true);
    // Every face's normal points away from the cube's middle.
    const pts = b.edges.flatMap((e) => [e.start, e.end]);
    const mid = [0, 1, 2].map((k) => pts.reduce((t, p) => t + p[k], 0) / pts.length) as Vec3;
    for (const f of b.faces) {
      const n = normalAt(f, f.surface.origin)!;
      const out = [0, 1, 2].map((k) => f.surface.origin[k] - mid[k]);
      expect(n[0] * out[0] + n[1] * out[1] + n[2] * out[2]).toBeGreaterThan(0);
    }
  });

  it('reads inches through the solid context’s own unit', async () => {
    const b = brep('cube-in');
    expect(b.unitMm).toBe(25.4);
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/cube-in.step')));
    expect(matchMesh(b, tris, faces).bad).toEqual([]);
  });

  it('gives a pocket’s floor-to-wall edges as concave, its rim as convex', () => {
    const b = brep('feat-rib-pockets');
    expect(b.edges.filter((e) => e.convexity === -1).length).toBeGreaterThan(0);
    expect(b.edges.filter((e) => e.convexity === 1).length).toBeGreaterThan(0);
    expect(b.edges.every((e) => e.faces.length === 2)).toBe(true);
  });

  it('signs curvature as the brief does: a spherical pocket +1/R, a ball -1/R', () => {
    const b = brep('feat-cones-balls');
    const spheres = b.faces.filter((f) => f.surface.type === 'SP');
    const pocket = spheres.find((f) => Math.abs(f.surface.radius! - 6) < 1e-6)!;
    const ball = spheres.find((f) => Math.abs(f.surface.radius! - 5) < 1e-6)!;
    expect(curvature(pocket)).toBeCloseTo(1 / 6, 9);
    expect(curvature(ball)).toBeCloseTo(-1 / 5, 9);
  });

  it('gives a hole’s cylinder +1/R and a boss’s -1/R; names a torus and a B-spline', () => {
    const holes = brep('feat-pocket-hole').faces.filter((f) => f.surface.type === 'CY');
    expect(holes.some((f) => curvature(f) > 0)).toBe(true);
    const boss = brep('feat-boss').faces.filter((f) => f.surface.type === 'CY');
    expect(boss.some((f) => curvature(f) < 0)).toBe(true);
    expect(brep('rnd-pocket-rim-r2').faces.some((f) => f.surface.type === 'TO')).toBe(true);
    expect(brep('feat-pockets-more').faces.some((f) => f.surface.type === 'BS')).toBe(true);
  });
});
