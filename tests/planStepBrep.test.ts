import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { curvature, matchMesh, meshBrep, normalAt, readBrep, type Brep } from '../src/lib/plan/stepBrep';
import { exactFaces } from '../src/lib/cam/faces';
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

describe('exact faces from the file in place of the fit (faces.ts)', () => {
  it('reads a narrow chamfer strip as the cone it is where a few triangles fit a tilted cylinder', async () => {
    const file = 'tests/models/rule-stepped-chamfer.step';
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(file)));
    const b = meshBrep(new Uint8Array(readFileSync(file)), tris, faces)!;
    expect(b).toBeDefined();
    const id = 1;
    expect(b.faces[id].surface.type).toBe('CO');
    // Five of the face's triangles only: what a 0.3 mm chamfer round a short arc gives.
    const own = [...faces.keys()].filter((t) => faces[t] === id).slice(0, 5);
    const few = Int32Array.from(faces, (v, t) => (v === id && !own.includes(t) ? -1 : v));
    expect(exactFaces(tris, few).find((f) => f.id === id)!.kind).toBe('cylinder');
    const f = exactFaces(tris, few, b).find((g) => g.id === id)!;
    expect(f.kind).toBe('cone');
    expect(f.half).toBeCloseTo(45, 6);
    expect(Math.abs(f.n[2])).toBeCloseTo(1, 9);
    expect(f.lo!).toBeLessThan(f.hi!);
  });

  it('keeps the fit where the file disagrees with the triangles: its sense reversed, or the triangles turned', async () => {
    const file = 'tests/models/feat-chamfer-holes.step';
    const bytes = new Uint8Array(readFileSync(file));
    const { tris, faces } = await stepMesh(bytes);
    const b = meshBrep(bytes, tris, faces)!;
    const fit = exactFaces(tris, faces);
    const flipped: Brep = { ...b, faces: b.faces.map((f) => ({ ...f, sense: (-f.sense) as 1 | -1 })) };
    // Every face falls back to its fit: a hole is never read as a boss.
    expect(exactFaces(tris, faces, flipped)).toEqual(fit);
    // Turned a quarter about Z with the file not turned: no face on its file surface where it now is.
    const turned = Float32Array.from(tris, (v, k) => (k % 3 === 0 ? -tris[k + 1] : k % 3 === 1 ? tris[k - 1] : v));
    const curved = exactFaces(turned, faces, b).filter((f, i) => f.kind !== 'plane' || fit[i].kind !== 'plane');
    expect(curved).toEqual(exactFaces(turned, faces).filter((f, i) => f.kind !== 'plane' || fit[i].kind !== 'plane'));
  });

  it('gives the fit’s values (0.002 mm, 0.2 % on a wide radius) and kinds on the shop-like test parts, and moves with the triangles', async () => {
    for (const name of readdirSync('tests/models').filter((x) => x.endsWith('.step'))) {
      const bytes = new Uint8Array(readFileSync(`tests/models/${name}`));
      const { tris, faces } = await stepMesh(bytes);
      const b = meshBrep(bytes, tris, faces);
      expect(b, name).toBeDefined();
      const fit = exactFaces(tris, faces);
      const ex = exactFaces(tris, faces, b);
      // The catalogue's lettering and free-form parts (cat-, pair-) have walls in narrow strips the fit reads loosely
      // (a cone as a cylinder): there the file is the truth, checked per face (agrees), not compared with the fit.
      const compare = !/^(cat|pair)-/.test(name);
      if (compare) ex.forEach((e, i) => {
        const g = fit[i];
        // Where the fit gives up ('other': a cylinder cut into narrow strips by lettering), the file names it.
        if (g.kind === 'other' && e.kind !== 'other') {
          expect(b!.faces[e.id].surface.type, `${name} face ${e.id}`).toBe(e.kind === 'cylinder' ? 'CY' : e.kind === 'cone' ? 'CO' : 'PL');
          return;
        }
        // A flat B-spline keeps its fit (a plane); a sphere or torus is 'other' either way.
        expect(e.kind, `${name} face ${e.id}`).toBe(g.kind);
        // To 0.002 mm, or the fit's own tolerance on a wide radius (0.2 %: a large curved top in narrow strips).
        if (e.kind === 'cylinder') expect(Math.abs(e.r! - g.r!), `${name} face ${e.id}`).toBeLessThan(Math.max(0.002, e.r! * 0.002));
        if (e.kind === 'cylinder' || e.kind === 'cone') {
          expect(e.concave, `${name} face ${e.id}`).toBe(g.concave);
          // The same extent along the axis (to 0.01 mm each end: a fitted axis leans a little), either way it points;
          // not where the fit's radius was off (a narrow arc: its axis leans more, the file's is the true one).
          if (e.kind === 'cylinder' && Math.abs(e.r! - g.r!) > 0.002) return;
          const s = Math.sign(e.n[0] * g.n[0] + e.n[1] * g.n[1] + e.n[2] * g.n[2]);
          const [lo, hi] = s > 0 ? [g.lo!, g.hi!] : [-g.hi!, -g.lo!];
          expect(Math.max(Math.abs(e.lo! - lo), Math.abs(e.hi! - hi)), `${name} face ${e.id}`).toBeLessThan(0.01);
        }
      });
      // The planner's centred copy (program.ts planFor): the file's surfaces shifted with it.
      const t: [number, number, number] = [3, -7, 11];
      const moved = Float32Array.from(tris, (v, k) => v + t[k % 3]);
      const shifted = exactFaces(moved, faces, b, t);
      shifted.forEach((e, i) => {
        const o = ex[i];
        // Read from the file both times (its radius exactly): a face on the edge of the per-face check can fall back to
        // its fit in one place and not the other.
        const R = b!.faces[e.id].surface.radius;
        if (e.kind !== 'cylinder' || e.r !== R || o.r !== R) return;
        const d = [0, 1, 2].map((k) => e.at[k] - o.at[k] - t[k]);
        const along = d[0] * o.n[0] + d[1] * o.n[1] + d[2] * o.n[2];
        expect(Math.hypot(d[0] - o.n[0] * along, d[1] - o.n[1] * along, d[2] - o.n[2] * along), `${name} face ${e.id}`).toBeLessThan(1e-4);
      });
    }
  }, 300_000);
});
