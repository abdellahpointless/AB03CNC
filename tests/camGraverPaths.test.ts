import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram } from '../src/lib/cam/program';
import { haasTools } from '../src/lib/defaultTools';
import { bounds } from '../src/lib/cam/geom';
import { exactFaces } from '../src/lib/cam/faces';
import { meshBrep } from '../src/lib/plan/stepBrep';
import { recognizeFaces } from '../src/lib/cam/recognize';
import { SIDES, sideFeatures } from '../src/lib/cam/features';

/*
 * You (2026-12-02, the graver at the end making moves the part does not need: inside half holes beside a bevel, over
 * edges a clamping before had chamfered, along one bevel three times): every cut of the 90° graver lies in front of one of
 * the model's chamfer faces (on its plane or the side it faces, its tip at most 2 mm off it), and no stretch is cut twice.
 */
type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Distance from p to triangle abc (Ericson's closest point). */
function toTri(p: V, a: V, b: V, c: V): number {
  const [ab, ac, ap] = [sub(b, a), sub(c, a), sub(p, a)];
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)];
  if (d1 <= 0 && d2 <= 0) return Math.hypot(...ap);
  const bp = sub(p, b);
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)];
  if (d3 >= 0 && d4 <= d3) return Math.hypot(...bp);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return Math.hypot(...sub(ap, ab.map((x) => (x * d1) / (d1 - d3)) as V));
  const cp = sub(p, c);
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)];
  if (d6 >= 0 && d5 <= d6) return Math.hypot(...cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return Math.hypot(...sub(ap, ac.map((x) => (x * d2) / (d2 - d6)) as V));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return Math.hypot(...sub(bp, sub(c, b).map((x) => x * w) as V));
  }
  const den = 1 / (va + vb + vc);
  return Math.hypot(...sub(ap, ab.map((x, i) => x * vb * den + ac[i] * vc * den) as V));
}

describe('the graver cuts only chamfers', () => {
  for (const name of ['rule-chamfer-groove', 'rule-chamfer-corner', 'rule-stepped-chamfer', 'feat-chamfer-slot']) {
    it(`${name}: every graver cut in front of a chamfer face, none twice`, async () => {
      const bytes = new Uint8Array(readFileSync(`tests/models/${name}.step`));
      const { tris, faces } = await stepMesh(bytes);
      const brep = meshBrep(bytes, tris, faces!) ?? undefined;
      const b = bounds(tris);
      const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? 7 : 4)) as V;
      const r = camProgram({ material: 'POM', tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, brep, raw });
      const shapes = recognizeFaces(tris, faces!, exactFaces(tris, faces!, brep)).features;
      const ids = new Set(shapes.filter((s) => s.kind === 'chamfer' || s.kind === 'countersink').flatMap((s) => s.faces));
      const chamfer = [...Array(faces!.length).keys()].filter((t) => ids.has(faces![t]));
      const corner = (t: number, c: number): V => [tris[t * 9 + c * 3], tris[t * 9 + c * 3 + 1], tris[t * 9 + c * 3 + 2]];
      const c0 = [0, 1, 2].map((k) => -(b.min[k] + b.max[k]) / 2);
      let cuts = 0;
      for (const s of r.setups) {
        const R = s.R as number[];
        // Back from the clamping's frame to the model's (the planner's: R (p + c0) + t).
        const model = (q: V): V => {
          const v = sub(q, s.t as V);
          return [0, 1, 2].map((j) => R[j] * v[0] + R[3 + j] * v[1] + R[6 + j] * v[2] - c0[j]) as V;
        };
        for (const op of s.ops.filter((o) => o.purpose === 'chamfer')) {
          let at: V = [0, 0, 50];
          const seen = new Set<string>();
          for (const l of op.lines) {
            const next = [...'XYZ'].map((a, k) => Number(new RegExp(`${a}(-?[\\d.]+)`).exec(l)?.[1] ?? at[k])) as V;
            if (/\bG0?1\b/.test(l) && Math.hypot(next[0] - at[0], next[1] - at[1]) > 0.2) {
              const tip = model([0, 1, 2].map((k) => (at[k] + next[k]) / 2) as V);
              const front = chamfer.some((t) => {
                const [p, q, w] = [corner(t, 0), corner(t, 1), corner(t, 2)];
                const n = (() => { const [u, v] = [sub(q, p), sub(w, p)]; return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as V; })();
                // On the chamfer's plane or in front of it (the tip runs on the plane, E under and E out).
                return toTri(tip, p, q, w) <= 2 && dot(sub(tip, p), n) / Math.hypot(...n) > -0.05;
              });
              expect(front, `${name} ${s.side} ${op.tool?.code}: ${l} (model ${tip.map((v) => v.toFixed(2))})`).toBe(true);
              const key = [...at, ...next].map((v) => v.toFixed(2)).join(' ');
              expect(seen.has(key), `${name} ${s.side}: ${l} cut twice`).toBe(false);
              seen.add(key);
              cuts++;
            }
            at = next;
          }
        }
      }
      expect(cuts).toBeGreaterThan(0);
    }, 300_000);
  }
});

describe('a chamfer face is one band', () => {
  // Its triangles reach different heights: a band each made the graver run along one bevel two and three times.
  for (const name of ['cat-back-chamfer', 'cat-drafted-pocket', 'cat-spline-pocket']) {
    it(`${name}: every chamfer face in one band, seen from every side`, async () => {
      const bytes = new Uint8Array(readFileSync(`tests/models/${name}.step`));
      const { tris, faces } = await stepMesh(bytes);
      const exact = exactFaces(tris, faces!, meshBrep(bytes, tris, faces!) ?? undefined);
      const shapes = recognizeFaces(tris, faces!, exact).features;
      for (const side of SIDES) {
        const bandsOf = new Map<number, Set<number>>();
        sideFeatures(tris, side, false, undefined, exact, shapes).chamfers.forEach((c, i) => c.tris.forEach((t) => (bandsOf.get(faces![t]) ?? bandsOf.set(faces![t], new Set()).get(faces![t])!).add(i)));
        expect([...bandsOf].filter(([, b]) => b.size > 1).map(([id]) => id), `${name} ${side.name}`).toEqual([]);
      }
    });
  }
});
