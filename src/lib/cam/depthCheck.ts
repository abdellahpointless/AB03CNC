/**
 * You (2026-11-30, A061): no cut into what the part keeps. An exact check, apart from the simulation's voxels: in each
 * clamping, the model's top surface as a height map (0.1 mm), and every feed point of every operation against it with
 * the tool's own shape (flat, ball, cone, corner-radius), so a cut too deep is found to the hundredth however thin it is.
 */
import { apply, transpose, type Mat3 } from '../orient';
import type { CamOp, CamSetup } from './program';
import { roundingOf } from './tools';

const STEP = 0.1;
/** At most this many cells a clamping (a 500 mm part at 0.1 mm took 25 million and the make 3.6 times as long). */
const CELLS = 4_000_000;
/** How far into the model counts (mm): under it, the STEP model's own facets (0.03 mm) and the grid's. */
const TOL_Z = 0.035;
const TOL_XY = 0.08;

/** The tool's radius at a height over its tip (mm), or null for a tool not checked (T-slot cutter, tap). */
export function profileOf(tool: CamOp['tool']): ((h: number) => number) | null {
  const r = tool.diameter / 2;
  switch (tool.type) {
    case 'KF':
      return (h) => (h >= r ? r : Math.sqrt(Math.max(0, r * r - (r - h) * (r - h))));
    case 'UDM': {
      const rc = roundingOf(tool) ?? 0;
      const rho = r - rc;
      return (h) => (h >= rc ? r : rho + rc - Math.sqrt(Math.max(0, rc * rc - h * h)));
    }
    case 'SB':
      return (h) => Math.min(r, h * Math.tan((59 * Math.PI) / 180));
    case 'ST':
    case 'KS':
    case 'ZB':
    case 'AB':
      return (h) => Math.min(r, h);
    case 'TF':
    case 'GB':
      return null;
    default:
      return () => r;
  }
}

interface Field {
  x0: number;
  y0: number;
  /** The cell (mm): 0.1, coarser on a part so large it would take more than CELLS of them. */
  step: number;
  levels: { nx: number; ny: number; h: Float32Array; size: number }[];
}

/** The model's highest point over each 0.1 mm cell, in a clamping's frame, and its 2×2 maxima up to one cell. */
export function heightField(tris: ArrayLike<number>, R: Mat3, t: ArrayLike<number>): Field {
  const P = new Float32Array(tris.length);
  for (let i = 0; i < tris.length; i += 3) {
    const p = apply(R, [tris[i], tris[i + 1], tris[i + 2]]);
    P.set([p[0] + t[0], p[1] + t[1], p[2] + t[2]], i);
  }
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) {
    x0 = Math.min(x0, P[i]);
    x1 = Math.max(x1, P[i]);
    y0 = Math.min(y0, P[i + 1]);
    y1 = Math.max(y1, P[i + 1]);
  }
  const STEP_ = Math.max(STEP, Math.sqrt(((x1 - x0) * (y1 - y0)) / CELLS));
  const nx = Math.ceil((x1 - x0) / STEP_) + 1;
  const ny = Math.ceil((y1 - y0) / STEP_) + 1;
  const h = new Float32Array(nx * ny).fill(-Infinity);
  for (let k = 0; k < P.length; k += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = P.subarray(k, k + 9);
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / STEP_ - 0.5));
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / STEP_ - 0.5) + 1);
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - y0) / STEP_ - 0.5));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - y0) / STEP_ - 0.5) + 1);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const [px, py] = [x0 + (i + 0.5) * STEP_, y0 + (j + 0.5) * STEP_];
        const u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / d;
        const v = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / d;
        const w = 1 - u - v;
        if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
        const z = u * az + v * bz + w * cz;
        if (z > h[j * nx + i]) h[j * nx + i] = z;
      }
  }
  const levels = [{ nx, ny, h, size: 1 }];
  while (levels[levels.length - 1].nx > 1 || levels[levels.length - 1].ny > 1) {
    const a = levels[levels.length - 1];
    const [mx, my] = [Math.ceil(a.nx / 2), Math.ceil(a.ny / 2)];
    const m = new Float32Array(mx * my).fill(-Infinity);
    for (let j = 0; j < a.ny; j++) for (let i = 0; i < a.nx; i++) m[(j >> 1) * mx + (i >> 1)] = Math.max(m[(j >> 1) * mx + (i >> 1)], a.h[j * a.nx + i]);
    levels.push({ nx: mx, ny: my, h: m, size: a.size * 2 });
  }
  return { x0, y0, step: STEP_, levels };
}

/**
 * How far the tool at (x, y, z) is in the model (mm), 0 when clear: at each cell of the model it reaches, the lesser of
 * how far the model stands over its tip there and how far the tool reaches past the cell sideways (a shank grazing a
 * wall's rim 6 mm over its tip is 0.1 mm in, not 6), the most of those.
 */
export function depthIn(f: Field, rad: (h: number) => number, rMax: number, x: number, y: number, z: number): number {
  let worst = 0;
  const tolXY = Math.max(TOL_XY, 0.8 * f.step);
  const visit = (L: number, i: number, j: number) => {
    const lv = f.levels[L];
    if (i < 0 || j < 0 || i >= lv.nx || j >= lv.ny) return;
    const top = lv.h[j * lv.nx + i];
    if (top - z <= TOL_Z + worst) return;
    const s = lv.size * f.step;
    const [ax, ay] = [f.x0 + i * s, f.y0 + j * s];
    const reach = Math.min(rMax, rad(top - z)) - tolXY;
    if (L === 0) {
      const into = Math.min(top - z - TOL_Z, reach - Math.hypot(ax + s / 2 - x, ay + s / 2 - y));
      if (into > worst) worst = into;
      return;
    }
    const dx = Math.max(ax - x, 0, x - (ax + s));
    const dy = Math.max(ay - y, 0, y - (ay + s));
    if (Math.hypot(dx, dy) >= reach - worst) return;
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) visit(L - 1, 2 * i + di, 2 * j + dj);
  };
  visit(f.levels.length - 1, 0, 0);
  return worst;
}

export interface Cut {
  setup: number;
  op: number;
  line: number;
  depth: number;
  at: [number, number, number];
}

/** Every feed point of an operation's lines (its setup frame): straight moves, arcs and drilling cycles' bottoms. */
export function feedPoints(lines: string[], each: (x: number, y: number, z: number, line: number) => void): void {
  let [x, y, z] = [NaN, NaN, NaN];
  let mode = 0;
  let cycle: { z: number } | null = null;
  const num = (l: string, c: string) => {
    const m = new RegExp(`${c}(-?\\d*\\.?\\d+)`).exec(l);
    return m ? Number(m[1]) : undefined;
  };
  lines.forEach((raw, li) => {
    const l = raw.replace(/\(.*?\)/g, '').toUpperCase();
    if (!l.trim()) return;
    const gs = [...l.matchAll(/G(\d+)/g)].map((m) => Number(m[1]));
    for (const g of gs) {
      if (g <= 3) {
        mode = g;
        cycle = null;
      } else if (g === 80) cycle = null;
      else if (g === 81 || g === 82 || g === 83 || g === 73) cycle = { z: num(l, 'Z') ?? NaN };
    }
    const [nx, ny, nz] = [num(l, 'X') ?? x, num(l, 'Y') ?? y, num(l, 'Z') ?? z];
    if (cycle && (num(l, 'X') !== undefined || num(l, 'Y') !== undefined || gs.some((g) => g >= 73 && g <= 83))) {
      // A hole's own Z (the planner's spot drilling gives each hole its own) is the cycle's depth from there on.
      if (num(l, 'Z') !== undefined) cycle.z = num(l, 'Z')!;
      [x, y] = [nx, ny];
      if (Number.isFinite(cycle.z)) each(x, y, cycle.z, li);
      return;
    }
    if (mode === 0 || !Number.isFinite(x) || !Number.isFinite(nx)) {
      [x, y, z] = [nx, ny, nz];
      return;
    }
    if (mode === 1) {
      const L = Math.hypot(nx - x, ny - y, nz - z);
      const n = Math.max(1, Math.ceil(L / 0.1));
      for (let k = 1; k <= n; k++) each(x + ((nx - x) * k) / n, y + ((ny - y) * k) / n, z + ((nz - z) * k) / n, li);
    } else {
      const [ci, cj] = [num(l, 'I') ?? 0, num(l, 'J') ?? 0];
      const [cx, cy] = [x + ci, y + cj];
      const r = Math.hypot(ci, cj);
      const a0 = Math.atan2(y - cy, x - cx);
      let a1 = Math.atan2(ny - cy, nx - cx);
      if (mode === 2) {
        while (a1 >= a0 - 1e-9) a1 -= 2 * Math.PI;
      } else while (a1 <= a0 + 1e-9) a1 += 2 * Math.PI;
      const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / 0.1));
      for (let k = 1; k <= n; k++) {
        const a = a0 + ((a1 - a0) * k) / n;
        each(cx + r * Math.cos(a), cy + r * Math.sin(a), z + ((nz - z) * k) / n, li);
      }
    }
    [x, y, z] = [nx, ny, nz];
  });
}

/**
 * The cuts into the model of a plan's operations (deepest point per operation), each clamping in its own frame: the
 * model (input.tris) centred on its box, then turned by the clamping's R and moved by its t, as the planner lays it.
 */
export function cutsInto(tris: ArrayLike<number>, setups: CamSetup[], accepted?: (p: number[]) => boolean): Cut[] {
  if (!setups.length) return [];
  const { centred, toFirst } = frames(tris, setups);
  const out: Cut[] = [];
  setups.forEach((s, si) => {
    const f = heightField(centred, s.R, s.t);
    const first = toFirst(s);
    s.ops.forEach((op, oi) => {
      const rad = profileOf(op.tool);
      if (!rad) return;
      let worst: Cut | null = null;
      feedPoints(op.lines, (x, y, z, line) => {
        const d = depthIn(f, rad, op.tool.diameter / 2, x, y, z);
        if (d > MIN_INTO && (!worst || d > worst.depth) && !accepted?.(first(x, y, z))) worst = { setup: si, op: oi, line, depth: d, at: [x, y, z] };
      });
      if (worst) out.push(worst);
    });
  });
  return out;
}

/** Under this, a tool's reach into the model is the model's own facets (STEP, 0.03 mm), not a cut. */
export const MIN_INTO = 0.03;

const n3 = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return Number.isInteger(r) ? `${r}.` : String(r);
};

/**
 * You (A061): an operation's feed moves lifted where the tool would go into the model (more than MIN_INTO), each such
 * stretch as straight moves every 0.1 mm with the tool just clear of it; a drilling cycle's hole drilled only as deep as
 * it clears. Material is left there rather than cut into the part (the check then names what is left). Lines with no such
 * point are kept as written. `accepted`: points (the clamping's frame) where a cut is asked for (a typed text, a
 * countersink of another angle with the 90° tool).
 */
export function liftClear(lines: string[], f: Field, tool: CamOp['tool'], accepted?: (x: number, y: number, z: number) => boolean, fz?: number): string[] | null {
  const rad = profileOf(tool);
  if (!rad) return null;
  const rMax = tool.diameter / 2;
  const top = f.levels[f.levels.length - 1].h[0];
  const into = (x: number, y: number, z: number) => (accepted?.(x, y, z) ? 0 : depthIn(f, rad, rMax, x, y, z));
  // The lowest Z (0.01 mm) at which the tool at (x, y) is clear.
  const clearZ = (x: number, y: number, z: number) => {
    if (into(x, y, z) <= MIN_INTO / 2) return z;
    // Lifted until it is in no more than half what counts, so what the check sees between two points stays under it.
    let [lo, hi] = [z, Math.max(z, top) + 0.05];
    while (hi - lo > 0.005) {
      const mid = (lo + hi) / 2;
      if (into(x, y, mid) <= MIN_INTO / 2) hi = mid;
      else lo = mid;
    }
    return hi + 0.02;
  };
  const num = (l: string, c: string) => {
    const m = new RegExp(`${c}(-?\\d*\\.?\\d+)`).exec(l);
    return m ? Number(m[1]) : undefined;
  };
  const out: string[] = [];
  let changed = false;
  // Where the program means the tool to be (x, y, z) and where it is after a lift (at: its Z).
  let [x, y, z] = [NaN, NaN, NaN];
  let at = NaN;
  let mode = 0;
  let restate = false;
  // The feed in force (as written) and whether the next feed move must say it again (a lifted stretch ran at the plunge feed).
  let feedNow: string | undefined;
  let refeed = false;
  let cycle: { z: number; restore: boolean } | null = null;
  for (const raw of lines) {
    const l = raw.replace(/\(.*?\)/g, '').toUpperCase();
    const gs = [...l.matchAll(/G(\d+)/g)].map((m) => Number(m[1]));
    const drillCode = gs.some((g) => g === 73 || (g >= 81 && g <= 83));
    for (const g of gs) {
      if (g <= 3) {
        mode = g;
        cycle = null;
      } else if (g === 80) cycle = null;
      else if (g === 73 || (g >= 81 && g <= 83)) cycle = { z: num(l, 'Z') ?? NaN, restore: false };
    }
    const hasXY = num(l, 'X') !== undefined || num(l, 'Y') !== undefined;
    const fWord = /F(?:\d+\.?\d*|\.\d+)/.exec(l)?.[0];
    if (fWord) [feedNow, refeed] = [fWord, false];
    const [nx, ny, nz] = [num(l, 'X') ?? x, num(l, 'Y') ?? y, num(l, 'Z') ?? z];
    if (cycle && (hasXY || drillCode)) {
      [x, y] = [nx, ny];
      // A hole's own Z is the cycle's depth from there on (read at the first hole's, a Ø1 hole's spot drilling written
      // 0.4 deep after a Ø2 hole's at 0.8 was "lifted" to 0.57: deeper than written, into its rim).
      if (num(l, 'Z') !== undefined) cycle.z = num(l, 'Z')!;
      const ok = Number.isFinite(cycle.z) ? clearZ(x, y, cycle.z) : cycle.z;
      if (ok > cycle.z + 1e-9) {
        // This hole only as deep as the drill clears; a later one with no Z of its own back to the cycle's depth.
        out.push(/Z-?(?:\d+\.?\d*|\.\d+)/.test(raw) ? raw.replace(/Z-?(?:\d+\.?\d*|\.\d+)/, `Z${n3(ok)}`) : `${raw} Z${n3(ok)}`);
        cycle.restore = true;
        changed = true;
      } else if (cycle.restore && num(l, 'Z') === undefined) {
        out.push(`${raw} Z${n3(cycle.z)}`);
        cycle.restore = false;
      } else out.push(raw);
      continue;
    }
    const moves = hasXY || num(l, 'Z') !== undefined;
    if (!moves || !Number.isFinite(x) || !Number.isFinite(nx)) {
      out.push(raw);
      [x, y, z] = [nx, ny, nz];
      if (num(l, 'Z') !== undefined || !Number.isFinite(at)) at = nz;
      continue;
    }
    // A line with no Z of its own after a lift: its Z written, back to the level it means; with no G code after an arc
    // written as straight moves, the arc's own G code.
    let own = num(l, 'Z') === undefined && Math.abs(at - z) > 1e-9 ? `${raw} Z${n3(z)}` : raw;
    if (restate && !gs.some((g) => g <= 3)) own = `G0${mode} ${own}`;
    restate = false;
    if (mode === 0) {
      out.push(own);
      if (own !== raw) changed = true;
      [x, y, z, at] = [nx, ny, nz, nz];
      continue;
    }
    // The move's points every 0.1 mm from where the tool is, each lifted where it must be.
    const pts: [number, number, number][] = [];
    if (mode === 1) {
      const L = Math.hypot(nx - x, ny - y, nz - at);
      const n = Math.max(1, Math.ceil(L / 0.1));
      for (let k = 1; k <= n; k++) pts.push([x + ((nx - x) * k) / n, y + ((ny - y) * k) / n, at + ((nz - at) * k) / n]);
    } else {
      const [ci, cj] = [num(l, 'I') ?? 0, num(l, 'J') ?? 0];
      const [cx, cy] = [x + ci, y + cj];
      const r = Math.hypot(ci, cj);
      const a0 = Math.atan2(y - cy, x - cx);
      let a1 = Math.atan2(ny - cy, nx - cx);
      if (mode === 2) {
        while (a1 >= a0 - 1e-9) a1 -= 2 * Math.PI;
      } else while (a1 <= a0 + 1e-9) a1 += 2 * Math.PI;
      const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / 0.1));
      for (let k = 1; k <= n; k++) {
        const a = a0 + ((a1 - a0) * k) / n;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a), at + ((nz - at) * k) / n]);
      }
    }
    // How far each point must rise; between two points the clearance can rise past both (a rim): each risen at least
    // as far as its neighbours (the rise, not their height: a plunge's points are lower one after the other).
    const rise = pts.map(([px, py, pz]) => clearZ(px, py, pz) - pz);
    const lifted = rise.map((v, k) => pts[k][2] + Math.max(v, rise[k - 1] ?? 0, rise[k + 1] ?? 0));
    if (lifted.every((v, k) => v <= pts[k][2] + 1e-9) && own === raw) {
      out.push(refeed && feedNow ? `${raw} ${feedNow}` : raw);
      refeed = false;
      [x, y, z, at] = [nx, ny, nz, nz];
      continue;
    }
    changed = true;
    const feed = /F(?:\d+\.?\d*|\.\d+)/.exec(l)?.[0];
    if (lifted.every((v, k) => v <= pts[k][2] + 1e-9)) {
      out.push(refeed && feedNow && !fWord ? `${own} ${feedNow}` : own);
      refeed = false;
    } else {
      // The lifted points, as few straight moves as stay within 0.005 mm of them (inside the 0.02 mm the lift keeps over).
      const path: [number, number, number][] = [[x, y, at], ...pts.map(([px, py], k) => [px, py, lifted[k]] as [number, number, number])];
      // At the plunge feed (it comes down again where it ends, into the stock still to cut), the feed after it restored.
      const slow = fz ? `F${n3(fz)}` : feed;
      simplify(path, 0.005).slice(1).forEach(([px, py, pz], k) => out.push(`G01 X${n3(px)} Y${n3(py)} Z${n3(pz)}${k === 0 && slow ? ` ${slow}` : ''}`));
      restate = mode !== 1;
      refeed = !!fz;
    }
    [x, y, z, at] = [nx, ny, nz, Math.max(nz, lifted[lifted.length - 1])];
  }
  return changed ? out : null;
}

/** The model (input.tris) centred on its box, as the planner lays it; and a clamping's point in clamping 1's frame. */
function frames(tris: ArrayLike<number>, setups: CamSetup[]) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], tris[i]);
    hi[i % 3] = Math.max(hi[i % 3], tris[i]);
  }
  const centred = Float32Array.from(tris, (v, i) => v - (lo[i % 3] + hi[i % 3]) / 2);
  const [R1, t1] = [setups[0].R, setups[0].t];
  const toFirst = (s: CamSetup) => {
    const Rt = transpose(s.R);
    return (x: number, y: number, z: number) => {
      const p = apply(R1, apply(Rt, [x - s.t[0], y - s.t[1], z - s.t[2]]));
      return [p[0] + t1[0], p[1] + t1[1], p[2] + t1[2]];
    };
  };
  return { centred, toFirst };
}

/** The plan's clampings with every operation lifted clear of the model (liftClear), or null when none had to be. */
export function clearOps(tris: ArrayLike<number>, setups: CamSetup[], accepted?: (p: number[]) => boolean): CamSetup[] | null {
  if (!setups.length) return null;
  const { centred, toFirst } = frames(tris, setups);
  let any = false;
  const out = setups.map((s) => {
    const f = heightField(centred, s.R, s.t);
    const first = toFirst(s);
    let here = false;
    const ops = s.ops.map((op) => {
      const lines = liftClear(op.lines, f, op.tool, accepted && ((x, y, z) => accepted(first(x, y, z))), op.cut.fz);
      if (!lines) return op;
      here = true;
      return { ...op, lines };
    });
    any ||= here;
    return here ? { ...s, ops } : s;
  });
  return any ? out : null;
}

/** A polyline with the points it can do without (Douglas-Peucker): every dropped point within `tol` of what is kept. */
function simplify(p: [number, number, number][], tol: number): [number, number, number][] {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: [number, number][] = [[0, p.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [a, b] = [p[i], p[j]];
    const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1;
    let [far, at] = [0, -1];
    for (let k = i + 1; k < j; k++) {
      const w = [p[k][0] - a[0], p[k][1] - a[1], p[k][2] - a[2]];
      const t = Math.max(0, Math.min(1, (w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) / L2));
      const d = Math.hypot(w[0] - t * v[0], w[1] - t * v[1], w[2] - t * v[2]);
      if (d > far) [far, at] = [d, k];
    }
    if (far > tol) {
      keep[at] = 1;
      stack.push([i, at], [at, j]);
    }
  }
  return p.filter((_, k) => keep[k]);
}
