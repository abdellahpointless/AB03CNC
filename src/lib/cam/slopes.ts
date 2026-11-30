/**
 * Flat slopes cut from above with a ball end mill (you, 2026-11-27: "ball mill from the top", not clamped on the side and
 * cut as a wall): a STEP model's plane faces that a clamping sees tilted, and the ball's passes over them.
 */
import type { P2 } from './geom';
import type { ExactFace } from './faces';

type V3 = [number, number, number];

export interface Slope {
  id: number;
  /** Its normal in the clamping's frame (unit, out of the part: up). */
  n: V3;
  /** n · p on it. */
  d: number;
  /** Its triangles (indices into the clamping's triangles, the model's own). */
  tris: number[];
  /** Its lowest point (the clamping's Z). */
  lo: number;
  /**
   * A rounded edge's (a convex cylinder lying flat): its axis (unit, level), a point on it, its radius, how far along the
   * axis it runs from that point and the angles it covers off straight up (rad, toward w = axis × up); `n` is then its
   * normal where it faces up most.
   */
  round?: { a: V3; c: V3; R: number; t0: number; t1: number; th0: number; th1: number };
}

const corner = (P: ArrayLike<number>, t: number, c: number): V3 => [P[t * 9 + c * 3], P[t * 9 + c * 3 + 1], P[t * 9 + c * 3 + 2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where a vertical line through (x, y) meets triangle t, if it does (its Z there), else null. */
function zOn(P: ArrayLike<number>, t: number, x: number, y: number): number | null {
  const [a, b, c] = [corner(P, t, 0), corner(P, t, 1), corner(P, t, 2)];
  const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(det) < 1e-12) return null;
  const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
  const l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
  const l3 = 1 - l1 - l2;
  return l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9 ? null : l1 * a[2] + l2 * b[2] + l3 * c[2];
}

/**
 * A clamping's flat slopes: plane faces 3° to 85° off the horizontal in its frame (P: the model's triangles turned into
 * it), every edge an outside one (no wall rising from it for the ball to cut into), nothing of the part over them; a
 * 45° face under 3 mm across is a chamfer (the graver's), not a slope.
 */
export function slopesOf(P: ArrayLike<number>, faces: ExactFace[], edges: { a: number; b: number; concave: boolean }[]): Slope[] {
  const inside = new Set(edges.filter((e) => e.concave).flatMap((e) => [e.a, e.b]));
  const n = P.length / 9;
  const out: Slope[] = [];
  for (const f of faces) {
    if (f.kind !== 'plane' || inside.has(f.id) || !f.tris.length) continue;
    // Its normal in this frame from its own triangles (out of the part, area-weighted).
    const s: V3 = [0, 0, 0];
    for (const t of f.tris) {
      const [a, b, c] = [corner(P, t, 0), corner(P, t, 1), corner(P, t, 2)];
      const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      s[0] += u[1] * v[2] - u[2] * v[1];
      s[1] += u[2] * v[0] - u[0] * v[2];
      s[2] += u[0] * v[1] - u[1] * v[0];
    }
    const len = Math.hypot(...s);
    if (!len) continue;
    const nv: V3 = [s[0] / len, s[1] / len, s[2] / len];
    if (nv[2] < Math.cos((85 * Math.PI) / 180) || nv[2] > Math.cos((3 * Math.PI) / 180)) continue;
    const pts = f.tris.flatMap((t) => [corner(P, t, 0), corner(P, t, 1), corner(P, t, 2)]);
    const h = Math.hypot(nv[0], nv[1]);
    const g: P2 = [nv[0] / h, nv[1] / h];
    const along = pts.map((p) => p[0] * g[0] + p[1] * g[1]);
    const across = (Math.max(...along) - Math.min(...along)) / nv[2];
    if (Math.abs(nv[2] - Math.SQRT1_2) < 0.02 && across < 3) continue;
    // Nothing of the part over it: every triangle's middle seen from straight above.
    const own = new Set(f.tris);
    const seen = f.tris.every((t) => {
      const m = [0, 1, 2].map((k) => (P[t * 9 + k] + P[t * 9 + 3 + k] + P[t * 9 + 6 + k]) / 3);
      for (let o = 0; o < n; o++) {
        if (own.has(o)) continue;
        const z = zOn(P, o, m[0], m[1]);
        if (z !== null && z > m[2] + 0.01) return false;
      }
      return true;
    });
    if (!seen) continue;
    out.push({ id: f.id, n: nv, d: dot(nv, pts[0]), tris: f.tris, lo: Math.min(...pts.map((p) => p[2])) });
  }
  return out;
}

/**
 * A clamping's rounded edges a ball end mill finishes from the top (you, 2026-11-30, A054; never a clamping more for them):
 * convex cylinders lying flat in its frame, facing up all over, every edge an outside one, nothing of the part over them.
 */
export function roundsOf(P: ArrayLike<number>, faces: ExactFace[], edges: { a: number; b: number; concave: boolean }[]): Slope[] {
  const inside = new Set(edges.filter((e) => e.concave).flatMap((e) => [e.a, e.b]));
  const n = P.length / 9;
  const out: Slope[] = [];
  for (const f of faces) {
    if (f.kind !== 'cylinder' || f.concave || !f.r || inside.has(f.id) || !f.tris.length) continue;
    // The axis in this frame from the face's own triangles: square to every normal (the cross of two that differ most).
    const normals = f.tris.map((t) => {
      const [a, b, c] = [corner(P, t, 0), corner(P, t, 1), corner(P, t, 2)];
      const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const m: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...m) || 1;
      return [m[0] / l, m[1] / l, m[2] / l] as V3;
    });
    // Facing up all over (a quarter round at most from straight up to level).
    if (normals.some((m) => m[2] < -0.02)) continue;
    let [p, q] = [normals[0], normals[0]];
    for (const m of normals) if (dot(m, p) < dot(q, p)) q = m;
    const x: V3 = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const xl = Math.hypot(...x);
    if (xl < 0.05) continue;
    const a: V3 = [x[0] / xl, x[1] / xl, x[2] / xl];
    // Lying flat: its axis level.
    if (Math.abs(a[2]) > 0.02) continue;
    const w: V3 = [a[1], -a[0], 0];
    // Its axis through the circle the corners lie on, in the plane square to it (least squares on (w, up)).
    const pts = f.tris.flatMap((t) => [corner(P, t, 0), corner(P, t, 1), corner(P, t, 2)]);
    const uv = pts.map((pt) => [dot(pt, w), pt[2]] as P2);
    let [sx, sy, sxx, syy, sxy, sxz, syz, sz] = [0, 0, 0, 0, 0, 0, 0, 0];
    for (const [px, py] of uv) {
      const z = px * px + py * py;
      [sx, sy, sxx, syy, sxy, sxz, syz, sz] = [sx + px, sy + py, sxx + px * px, syy + py * py, sxy + px * py, sxz + px * z, syz + py * z, sz + z];
    }
    const N = uv.length;
    const det3 = (m: number[]) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
    const M = [sxx, sxy, sx, sxy, syy, sy, sx, sy, N];
    const rhs = [-sxz, -syz, -sz];
    const d0 = det3(M);
    if (Math.abs(d0) < 1e-12) continue;
    const col = (k: number) => det3(M.map((v, i) => (i % 3 === k ? rhs[Math.floor(i / 3)] : v)));
    const [D, E] = [col(0) / d0, col(1) / d0];
    const cu = -D / 2;
    const cz = -E / 2;
    const R = f.r;
    const along = pts.map((pt) => dot(pt, a));
    const ths = uv.map(([px, py]) => Math.atan2(px - cu, py - cz));
    const c: V3 = [cu * w[0], cu * w[1], cz];
    // Nothing of the part over it: every triangle's middle seen from straight above.
    const own = new Set(f.tris);
    const seen = f.tris.every((t) => {
      const m = [0, 1, 2].map((k) => (P[t * 9 + k] + P[t * 9 + 3 + k] + P[t * 9 + 6 + k]) / 3);
      for (let o = 0; o < n; o++) {
        if (own.has(o)) continue;
        const z = zOn(P, o, m[0], m[1]);
        if (z !== null && z > m[2] + 0.01) return false;
      }
      return true;
    });
    if (!seen) continue;
    const [th0, th1] = [Math.min(...ths), Math.max(...ths)];
    const top = Math.abs(th0) < Math.abs(th1) ? th0 : th1;
    const nTop: V3 = [Math.sin(top) * w[0], Math.sin(top) * w[1], Math.cos(top)];
    out.push({ id: f.id, n: nTop, d: dot(nTop, pts[0]), tris: f.tris, lo: Math.min(...pts.map((pt) => pt[2])), round: { a, c, R, t0: Math.min(...along), t1: Math.max(...along), th0, th1 } });
  }
  return out;
}

/**
 * A rounded edge as a ball of radius r cuts it, its bottom never under zMin (the jaws' tops and a mm): the passes where it
 * would go lower are left out (that far round, the edge is nearly upright: the end mills' levels cut it). Null: none left.
 */
export function roundFor(s: Slope, r: number, zMin: number): Slope | null {
  const o = s.round;
  if (!o) return s;
  // The ball's bottom at angle th: the axis's height, out R + r along th, down r.
  const k = (zMin + r - o.c[2]) / (o.R + r);
  if (k >= 1) return null;
  const most = k <= -1 ? Math.PI : Math.acos(k);
  const [th0, th1] = [Math.max(o.th0, -most), Math.min(o.th1, most)];
  return th1 - th0 > 0.02 ? { ...s, round: { ...o, th0, th1 } } : null;
}

/** How far point p is from triangle t (the closest point on it: Ericson, Real-Time Collision Detection 5.1.5). */
function toTri(P: ArrayLike<number>, t: number, p: V3): number {
  const [a, b, c] = [corner(P, t, 0), corner(P, t, 1), corner(P, t, 2)];
  const sub = (u: V3, v: V3): V3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  const at = (q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  if (d1 <= 0 && d2 <= 0) return at(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return at([a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]);
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return at([a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return at([b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]);
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return at([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}

/**
 * The ball's passes along a rounded edge (as slopePasses): each along its axis, the next one further round it. Each runs
 * a mm past the edge's ends, but never where the ball would come into the part (where two rounded edges meet, the CAD
 * corner between them stands out of either edge's round): from each end back in, till the ball clears every triangle.
 */
function roundPasses(P: ArrayLike<number>, o: NonNullable<Slope['round']>, r: number, scallop: number, stock: number): { z: number; a: P2; b: P2; via?: V3[] }[] {
  const step = 2 * Math.sqrt(Math.max(1e-6, 2 * r * scallop - scallop * scallop));
  const span = o.th1 - o.th0;
  const count = Math.max(1, Math.ceil((span * o.R) / step));
  const w: V3 = [o.a[1], -o.a[0], 0];
  const out = o.R + r + stock;
  const passes: { z: number; a: P2; b: P2; via?: V3[] }[] = [];
  // The triangles a ball on this edge's passes could reach: within its radius and a mm of the run's box.
  const pts = [o.t0 - 1, o.t1 + 1].flatMap((t) => [-1, 1].flatMap((sg) => [0, 1].map((k) => o.c[k] + o.a[k] * t + sg * out * w[k])));
  const box = { x0: Math.min(...pts.filter((_, i) => i % 2 === 0)) - r - 1, x1: Math.max(...pts.filter((_, i) => i % 2 === 0)) + r + 1, y0: Math.min(...pts.filter((_, i) => i % 2 === 1)) - r - 1, y1: Math.max(...pts.filter((_, i) => i % 2 === 1)) + r + 1, z0: o.c[2] - out - r - 1 };
  const near: number[] = [];
  for (let t = 0; t < P.length / 9; t++) {
    const xs = [P[t * 9], P[t * 9 + 3], P[t * 9 + 6]];
    const ys = [P[t * 9 + 1], P[t * 9 + 4], P[t * 9 + 7]];
    const zs = [P[t * 9 + 2], P[t * 9 + 5], P[t * 9 + 8]];
    if (Math.max(...xs) < box.x0 || Math.min(...xs) > box.x1 || Math.max(...ys) < box.y0 || Math.min(...ys) > box.y1 || Math.max(...zs) < box.z0) continue;
    near.push(t);
  }
  const clear = (c: V3) => near.every((t) => toTri(P, t, c) >= r - 0.005);
  const ctr = (th: number, t: number): V3 => [o.c[0] + o.a[0] * t + out * Math.sin(th) * w[0], o.c[1] + o.a[1] * t + out * Math.sin(th) * w[1], o.c[2] + out * Math.cos(th)];
  const tip = (th: number, t: number): V3 => {
    const c = ctr(th, t);
    return [c[0], c[1], c[2] - r];
  };
  // Zigzag: each pass the other way, linked round the edge (never straight across it: a chord cuts into the round).
  let last: { th: number; t: number; up: boolean } | null = null;
  for (let i = 0; i <= count; i++) {
    // A hundredth of a radian inside its two edges, as slopePasses keeps off a face's edge.
    const th = o.th0 + 0.01 + ((span - 0.02) * i) / count;
    // From each end a mm past the edge back in, a quarter mm at a time, to where the ball clears the part.
    let [t0, t1] = [o.t0 - 1, o.t1 + 1];
    while (t0 < t1 && !clear(ctr(th, t0))) t0 += 0.25;
    while (t1 > t0 && !clear(ctr(th, t1))) t1 -= 0.25;
    if (t1 - t0 < 0.5) continue;
    // Up the axis, or down it after a pass that went up.
    const up = !last || !last.up;
    const [from, to] = up ? [t0, t1] : [t1, t0];
    const via: V3[] = [];
    if (last) {
      // Back along the last pass to the nearer of the two ends, round the edge there, out to this pass's start.
      const at = up ? Math.max(last.t, from) : Math.min(last.t, from);
      via.push(tip(last.th, at));
      const steps = Math.max(1, Math.ceil(Math.abs(th - last.th) / ((5 * Math.PI) / 180)));
      for (let k = 1; k <= steps; k++) via.push(tip(last.th + ((th - last.th) * k) / steps, at));
    }
    const [p, q] = [ctr(th, from), ctr(th, to)];
    passes.push({ z: p[2] - r, a: [p[0], p[1]], b: [q[0], q[1]], ...(via.length ? { via } : {}) });
    last = { th, t: to, up };
  }
  return passes;
}

/**
 * The ball's passes over a slope (r: its radius, mm): along the slope's level lines, each at one Z, the next one down its
 * fall, `scallop` mm high between them (measured on the face); each over the face's width there and on 1 mm past it, its
 * centre `stock` mm further out than touching it. Tips (the programmed point: the ball's bottom), in passes top down.
 */
export function slopePasses(P: ArrayLike<number>, s: Slope, r: number, scallop: number, stock = 0): { z: number; a: P2; b: P2; via?: V3[] }[] {
  if (s.round) return roundPasses(P, s.round, r, scallop, stock);
  const h = Math.hypot(s.n[0], s.n[1]);
  const g: P2 = [s.n[0] / h, s.n[1] / h];
  const u: P2 = [-g[1], g[0]];
  const tri = s.tris.map((t) => [corner(P, t, 0), corner(P, t, 1), corner(P, t, 2)]);
  const along = tri.flat().map((p) => p[0] * g[0] + p[1] * g[1]);
  const [c0, c1] = [Math.min(...along), Math.max(...along)];
  // Across the face between two passes: 2 √(2 r s - s²) for a scallop s; along the fall seen from above, that × cos.
  const step = 2 * Math.sqrt(Math.max(1e-6, 2 * r * scallop - scallop * scallop)) * s.n[2];
  const count = Math.max(1, Math.ceil((c1 - c0) / step));
  const passes: { z: number; a: P2; b: P2 }[] = [];
  for (let i = 0; i <= count; i++) {
    // The first and last a hundredth inside its edges: on an edge the triangles meet it in a point.
    const c = c0 + 0.01 + ((c1 - c0 - 0.02) * i) / count;
    // Where its level line crosses the face: each triangle's stretch of it, joined.
    const spans: [number, number][] = [];
    for (const [a, b, cc] of tri) {
      const ts: number[] = [];
      for (const [p, q] of [[a, b], [b, cc], [cc, a]] as [V3, V3][]) {
        const [dp, dq] = [p[0] * g[0] + p[1] * g[1] - c, q[0] * g[0] + q[1] * g[1] - c];
        if ((dp <= 1e-9 && dq >= -1e-9) || (dp >= -1e-9 && dq <= 1e-9)) {
          const k = Math.abs(dp - dq) < 1e-12 ? 0 : dp / (dp - dq);
          ts.push((p[0] + (q[0] - p[0]) * k) * u[0] + (p[1] + (q[1] - p[1]) * k) * u[1]);
        }
      }
      if (ts.length >= 2) spans.push([Math.min(...ts), Math.max(...ts)]);
    }
    spans.sort((p, q) => p[0] - q[0]);
    const joined: [number, number][] = [];
    for (const sp of spans) {
      const last = joined.at(-1);
      if (last && sp[0] <= last[1] + 0.05) last[1] = Math.max(last[1], sp[1]);
      else joined.push([...sp]);
    }
    // The face's Z on this line, and the ball's centre stock + r out along its normal: its tip r under that.
    const z = (s.d - h * c) / s.n[2];
    const out = r + stock;
    const tip = z + out * s.n[2] - r;
    for (const [t0, t1] of joined) {
      const at = (t: number): P2 => [c * g[0] + t * u[0] + out * s.n[0], c * g[1] + t * u[1] + out * s.n[1]];
      passes.push({ z: tip, a: at(t0 - 1), b: at(t1 + 1) });
    }
  }
  return passes;
}
