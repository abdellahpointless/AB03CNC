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

/** The part's faces looking down in the clamping (its corners there and in the part's frame) and its lowest point. */
export type DownFaces = { bottom: number; faces: { a: Vec; b: Vec; c: Vec; src: ArrayLike<number>; i: number }[] };

/**
 * The faces looking down of the part shown (part frame; R, t: part -> clamping) and its lowest point, once per part and
 * clamping (a click and every pointer move then only search these). A face's way is its normals' (`nor`, per corner: a
 * grid-built surface is drawn from both sides, its corners in no set turn), else its corners' turn.
 */
export function downFaces(meshes: { pos: ArrayLike<number>; nor?: ArrayLike<number> }[], R: Mat3, t: Vec): DownFaces {
  const to = (p: ArrayLike<number>, i: number): Vec => [
    R[0] * p[i] + R[1] * p[i + 1] + R[2] * p[i + 2] + t[0],
    R[3] * p[i] + R[4] * p[i + 1] + R[5] * p[i + 2] + t[1],
    R[6] * p[i] + R[7] * p[i + 1] + R[8] * p[i + 2] + t[2],
  ];
  let bottom = Infinity;
  const faces: DownFaces['faces'] = [];
  for (const { pos: m, nor } of meshes)
    for (let i = 0; i + 8 < m.length; i += 9) {
      bottom = Math.min(bottom, R[6] * m[i] + R[7] * m[i + 1] + R[8] * m[i + 2] + t[2], R[6] * m[i + 3] + R[7] * m[i + 4] + R[8] * m[i + 5] + t[2], R[6] * m[i + 6] + R[7] * m[i + 7] + R[8] * m[i + 8] + t[2]);
      let w: number;
      if (nor) {
        const s: Vec = [nor[i] + nor[i + 3] + nor[i + 6], nor[i + 1] + nor[i + 4] + nor[i + 7], nor[i + 2] + nor[i + 5] + nor[i + 8]];
        w = (R[6] * s[0] + R[7] * s[1] + R[8] * s[2]) / (Math.hypot(s[0], s[1], s[2]) || 1);
      } else {
        const a = to(m, i), b = to(m, i + 3), c = to(m, i + 6);
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        w = cz / (Math.hypot(cx, cy, cz) || Infinity);
      }
      if (w > -DOWN) continue;
      faces.push({ a: to(m, i), b: to(m, i + 3), c: to(m, i + 6), src: m, i });
    }
  return { bottom, faces };
}

/**
 * The face it rests on for a click at `hit` (normal `n`), both in the part's frame (R, t: part -> clamping): the face
 * itself when it looks down, else the one the material under the point ends on (a click on a flange's top rests it on
 * the flange's underside, a click on a side the same). Its height `z` and the part's lowest point `bottom` (clamping
 * frame), and every triangle on that face over the whole part (part frame: both sides of a flange), or null.
 * `part`: the meshes shown, or their faces looking down already found (downFaces).
 */
export function restFace(part: { pos: ArrayLike<number>; nor?: ArrayLike<number> }[] | DownFaces, R: Mat3, t: Vec, hit: Vec, n: Vec): { z: number; bottom: number; tris: Float32Array } | null {
  const { bottom, faces } = Array.isArray(part) ? downFaces(part, R, t) : part;
  const q: Vec = [0, 1, 2].map((k) => R[k * 3] * hit[0] + R[k * 3 + 1] * hit[1] + R[k * 3 + 2] * hit[2] + t[k]) as Vec;
  const nq: Vec = [0, 1, 2].map((k) => R[k * 3] * n[0] + R[k * 3 + 1] * n[1] + R[k * 3 + 2] * n[2]) as Vec;
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  // Into the material under the point (a hair inside its face), then straight down to where it ends.
  const inner: Vec = [0, 1, 2].map((k) => q[k] - (nq[k] / nl) * 0.05) as Vec;
  let z = nq[2] / nl < -DOWN ? q[2] : -Infinity;
  if (nq[2] / nl >= -DOWN)
    for (const { a, b, c } of faces) {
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
  for (const f of faces) if (Math.abs(f.a[2] - z) < ON && Math.abs(f.b[2] - z) < ON && Math.abs(f.c[2] - z) < ON) for (let k = 0; k < 9; k++) out.push(f.src[f.i + k]);
  return { z, bottom, tris: new Float32Array(out) };
}
