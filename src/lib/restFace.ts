/*
 * Where the part rests on the parallels by a point clicked on it in the simulation (you, 2026-12-01: "press any surface
 * ... in real time change how the part is placed on the parallels"). Pure: the page's 3D view calls it on the part it
 * shows, in the clamping's frame (machine axes, Z0 its top).
 */
import type { Mat3 } from './orient';
import type { Vec } from './toolpath';

/** A face looking down this much (the cosine of its normal with -Z): flat, within about 11°. */
const DOWN = 0.98;
/** Triangles this close to the face's height belong to it (mm): a grid-built surface's own unevenness. */
const ON = 0.05;

/**
 * The face it rests on for a click at `hit` (normal `n`), both in the part's frame (R, t: part -> clamping): the face
 * itself when it looks down, else the one the material under the point ends on (a click on a flange's top rests it on
 * the flange's underside, a click on a side the same). Its height `z` and the part's lowest point `bottom` (clamping
 * frame), and every triangle on that face over the whole part (part frame: both sides of a flange), or null. A face's
 * way is its normals' (`nor`, per corner: a grid-built surface is drawn from both sides, its corners in no set turn),
 * else its corners' turn.
 */
export function restFace(meshes: { pos: ArrayLike<number>; nor?: ArrayLike<number> }[], R: Mat3, t: Vec, hit: Vec, n: Vec): { z: number; bottom: number; tris: Float32Array } | null {
  const to = (p: ArrayLike<number>, i: number): Vec => [
    R[0] * p[i] + R[1] * p[i + 1] + R[2] * p[i + 2] + t[0],
    R[3] * p[i] + R[4] * p[i + 1] + R[5] * p[i + 2] + t[1],
    R[6] * p[i] + R[7] * p[i + 1] + R[8] * p[i + 2] + t[2],
  ];
  const q = to(hit, 0);
  const nz = R[6] * n[0] + R[7] * n[1] + R[8] * n[2];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  // Into the material under the point (a hair inside its face), then straight down to where it ends.
  const inner: Vec = [0, 1, 2].map((k) => q[k] - ((k === 0 ? R[0] * n[0] + R[1] * n[1] + R[2] * n[2] : k === 1 ? R[3] * n[0] + R[4] * n[1] + R[5] * n[2] : nz) / nl) * 0.05) as Vec;
  let z = nz / nl < -DOWN ? q[2] : -Infinity;
  let bottom = Infinity;
  const down: { m: ArrayLike<number>; i: number; a: Vec; b: Vec; c: Vec }[] = [];
  for (const { pos: m, nor } of meshes)
    for (let i = 0; i + 8 < m.length; i += 9) {
      const a = to(m, i);
      const b = to(m, i + 3);
      const c = to(m, i + 6);
      bottom = Math.min(bottom, a[2], b[2], c[2]);
      let w: number;
      if (nor) {
        const s: Vec = [nor[i] + nor[i + 3] + nor[i + 6], nor[i + 1] + nor[i + 4] + nor[i + 7], nor[i + 2] + nor[i + 5] + nor[i + 8]];
        w = (R[6] * s[0] + R[7] * s[1] + R[8] * s[2]) / (Math.hypot(s[0], s[1], s[2]) || 1);
      } else {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        w = cz / (Math.hypot(cx, cy, cz) || Infinity);
      }
      if (w > -DOWN) continue;
      down.push({ m, i, a, b, c });
      if (nz / nl < -DOWN) continue;
      // Under the point (its plan inside the triangle): the highest such face below it.
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(d) < 1e-12) continue;
      const s = ((inner[0] - a[0]) * (c[1] - a[1]) - (inner[1] - a[1]) * (c[0] - a[0])) / d;
      const r = ((b[0] - a[0]) * (inner[1] - a[1]) - (b[1] - a[1]) * (inner[0] - a[0])) / d;
      if (s < -1e-9 || r < -1e-9 || s + r > 1 + 1e-9) continue;
      const at = a[2] + s * (b[2] - a[2]) + r * (c[2] - a[2]);
      if (at < inner[2] && at > z) z = at;
    }
  if (!Number.isFinite(z) || !Number.isFinite(bottom)) return null;
  const out: number[] = [];
  for (const f of down) if (Math.abs(f.a[2] - z) < ON && Math.abs(f.b[2] - z) < ON && Math.abs(f.c[2] - z) < ON) for (let k = 0; k < 9; k++) out.push(f.m[f.i + k]);
  return { z, bottom, tris: new Float32Array(out) };
}
