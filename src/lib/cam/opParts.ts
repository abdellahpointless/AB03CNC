/*
 * One toolpath of an operation (you, 2026-12-03: "press a toolpath ... delete it without deleting the whole tool").
 * An operation's lines in trips (from where the tool leaves the clearance height, its highest rapid Z, to where it is
 * back at it) and drilled holes. Trips whose cuts come within one tool diameter of each other in X/Y are one part (a
 * region cut level by level); every hole is its own. A part's lines taken out leave the others meaning exactly what
 * they meant: G-code is modal, so what a kept line had from a removed one (G00/G01/G02/G03, F, X or Y, a drilling
 * cycle's words) is written on it, and the result is proved again, twice. This runs on a machine: lines not understood
 * for certain make the operation ONE part, which owns nothing; nothing is offered for it, nothing guessed.
 */
import { parseToolpath, type Vec } from '../toolpath';

export type Box = [number, number, number, number];

export interface OpPart {
  /** 0, 1, 2... in the order their first trip appears: the same lines, the same numbers. */
  index: number;
  /** The lines it owns (indexes): out of the program with it. */
  lines: number[];
  /** Its feed moves: their X/Y box (x0, y0, x1, y1), their Z range (low, high), and each as a segment (x0 y0 z0 x1 y1 z1 ...; a hole from its R plane down). */
  box: Box;
  z: [number, number];
  segments: number[];
}

/** A move as the app's reader gives it (parseToolpath's Move): what the split reads of it. */
export interface PathMove {
  kind: 'rapid' | 'feed' | 'drill';
  line: number;
  points: Vec[];
  depth?: number;
}

/** One stretch that can go on its own: a trip (its moves, from..to) or a drilled hole; where it cuts. */
export interface Unit {
  from: number;
  to: number;
  hole: boolean;
  box: Box;
  z: [number, number];
}

const EPS = 1e-6;
const grow = (u: { box: Box; z: [number, number] }, x: number, y: number, z: number) => {
  u.box = [Math.min(u.box[0], x), Math.min(u.box[1], y), Math.max(u.box[2], x), Math.max(u.box[3], y)];
  u.z = [Math.min(u.z[0], z), Math.max(u.z[1], z)];
};
const nowhere = (): { box: Box; z: [number, number] } => ({ box: [Infinity, Infinity, -Infinity, -Infinity], z: [Infinity, -Infinity] });

/**
 * A run of moves in trips or holes, in order (an operation's own lines, or its moves in the program as posted), by
 * where the tool is, not how the lines are written. null: a trip that never comes back to the clearance height or cuts
 * nothing, a feed outside any trip, drilling and milling together.
 */
export function unitsOf(moves: readonly PathMove[], clear: number): Unit[] | null {
  const units: Unit[] = [];
  if (moves.some((m) => m.kind === 'drill')) {
    if (moves.some((m) => m.kind === 'feed')) return null;
    moves.forEach((m, i) => {
      if (m.kind !== 'drill') return;
      const [x, y, r] = m.points[0];
      const u: Unit = { from: i, to: i, hole: true, ...nowhere() };
      grow(u, x, y, r);
      grow(u, x, y, m.depth ?? r);
      units.push(u);
    });
    return units;
  }
  let open: Unit | null = null;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const end = m.points[m.points.length - 1][2];
    if (!open && end < clear - EPS) open = { from: i, to: i, hole: false, ...nowhere() };
    if (!open) {
      if (m.kind === 'feed') return null;
      continue;
    }
    if (m.kind === 'feed') for (const p of m.points) grow(open, p[0], p[1], p[2]);
    if (end >= clear - EPS) {
      open.to = i;
      units.push(open);
      open = null;
    }
  }
  return open || units.some((u) => u.box[0] === Infinity) ? null : units;
}

/** A line's words, only the ones this file understands for certain (else null): comments aside, nothing left over. */
interface Words {
  g: number[];
  m: number[];
  /** S X Y Z I J R Q P F, as written. */
  w: Map<string, string>;
}
const G_OK = new Set([0, 1, 2, 3, 17, 21, 40, 80, 90, 94, 98, 99, 73, 81, 82, 83, 84, 85, 86, 87, 88, 89]);
// Stops, the spindle, the coolant: never a tool change, a subprogram or the program's end.
const M_OK = new Set([0, 1, 3, 4, 5, 7, 8, 9]);
function words(text: string): Words | null {
  const out: Words = { g: [], m: [], w: new Map() };
  let ok = true;
  const rest = text.replace(/\([^()]*\)/g, ' ').replace(/([A-Z])(-?(?:\d+\.?\d*|\.\d+))/g, (_, k: string, v: string) => {
    if (k === 'G') out.g.push(Number(v));
    else if (k === 'M') out.m.push(Number(v));
    else if (!'SXYZIJRQPF'.includes(k) || out.w.has(k)) ok = false;
    else out.w.set(k, v);
    return '';
  });
  return ok && !rest.trim() && out.g.every((c) => G_OK.has(c)) && out.m.every((c) => M_OK.has(c)) ? out : null;
}

type P3 = [number, number, number];
/** What a line does: nothing that moves the tool, a rapid, a cut, or a hole of a drilling cycle (its words as written). */
type Eff =
  | { kind: 'none' }
  | { kind: 'rapid' | 'feed'; mode: number; from: P3; to: P3; f: number }
  | { kind: 'hole'; from: P3; to: P3; code: number; ret: number; x: string; y: string; z: string; r: string; q: string | null; p: string | null; f: string };

/**
 * The modal state a line is read in. zn: the tool's height, Infinity until a Z is written (the post brings it in at its
 * safe height, above); z: as written, when a move's own Z word put it there (not a hole's way back).
 */
interface State {
  x: string | null;
  y: string | null;
  z: string | null;
  zn: number;
  mode: number | null;
  f: string | null;
  ret: number | null;
  /** initial: the height a G98 hole goes back to. */
  cyc: { code: number; z: string; r: string; q: string | null; p: string | null; initial: number } | null;
}
const start = (): State => ({ x: null, y: null, z: null, zn: Infinity, mode: null, f: null, ret: null, cyc: null });
const num = (v: string | null) => (v === null ? NaN : Number(v));
const eq = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b));

/** One line read in its state (which moves on): what it does, or null where it is not certain. */
function step(st: State, L: Words): Eff | null {
  if (!L.g.length && !L.m.length && !L.w.size) return { kind: 'none' };
  const has = (k: string) => L.w.has(k);
  const motion = L.g.filter((c) => c <= 3);
  const cycle = L.g.filter((c) => c === 73 || (c >= 81 && c <= 89));
  if (motion.length + cycle.length > 1 || (L.g.includes(98) && L.g.includes(99))) return null;
  if (L.g.includes(98)) st.ret = 98;
  if (L.g.includes(99)) st.ret = 99;
  if (has('F')) st.f = L.w.get('F')!;
  const at = (): P3 => [num(st.x), num(st.y), st.zn];
  if (L.g.includes(80)) {
    // On a line of its own. After it the motion mode is written again (controls differ on what it goes back to).
    if (motion.length || cycle.length || ['X', 'Y', 'Z', 'I', 'J', 'R', 'Q', 'P'].some(has)) return null;
    st.cyc = null;
    st.mode = null;
    return { kind: 'none' };
  }
  if (cycle.length || st.cyc) {
    if (motion.length || has('I') || has('J')) return null;
    const was = st.cyc;
    if (cycle.length) {
      const same = was?.code === cycle[0] ? was : null;
      const [z, r, q] = [L.w.get('Z') ?? was?.z, L.w.get('R') ?? was?.r, L.w.get('Q') ?? same?.q ?? null];
      if (z === undefined || r === undefined || ((cycle[0] === 73 || cycle[0] === 83) && q === null)) return null;
      // A G98 hole goes back to the height the cycle began at; a control may take this line's instead (after a G99
      // hole, its R plane): the lower of the two, so nothing here counts on the higher.
      st.cyc = { code: cycle[0], z, r, q, p: L.w.get('P') ?? same?.p ?? null, initial: Math.min(was?.initial ?? Infinity, st.zn) };
    } else {
      // A further hole of the cycle: at its new X or Y.
      if (!was || (!has('X') && !has('Y'))) return null;
      st.cyc = { ...was, z: L.w.get('Z') ?? was.z, r: L.w.get('R') ?? was.r, q: L.w.get('Q') ?? was.q, p: L.w.get('P') ?? was.p };
    }
    const [x, y, c] = [L.w.get('X') ?? st.x, L.w.get('Y') ?? st.y, st.cyc];
    if (x === null || y === null || st.ret === null || st.f === null) return null;
    const from = at();
    [st.x, st.y, st.z, st.zn, st.mode] = [x, y, null, st.ret === 99 ? Number(c.r) : c.initial, null];
    return { kind: 'hole', from, to: at(), code: c.code, ret: st.ret, x, y, z: c.z, r: c.r, q: c.q, p: c.p, f: st.f };
  }
  // R, Q, P: a cycle's only (an arc is written with its centre, I and J).
  if (has('R') || has('Q') || has('P')) return null;
  if (motion.length) st.mode = motion[0];
  const arc = has('I') || has('J');
  if (!has('X') && !has('Y') && !has('Z') && !arc) return { kind: 'none' };
  if (st.mode === null || st.mode < 2 === arc || (st.mode > 0 && st.f === null)) return null;
  const from = at();
  // A cut starts from a place that is known.
  if (st.mode > 0 && !from.every(Number.isFinite)) return null;
  [st.x, st.y] = [L.w.get('X') ?? st.x, L.w.get('Y') ?? st.y];
  if (has('Z')) [st.z, st.zn] = [L.w.get('Z')!, Number(L.w.get('Z'))];
  return { kind: st.mode ? 'feed' : 'rapid', mode: st.mode, from, to: at(), f: num(st.f) };
}

/** An operation's lines read once: every line understood, its clearance height, its moves, its trips or holes and the lines each owns. */
interface Scan {
  read: Words[];
  clear: number;
  /** The clearance height as the lines write it. */
  clearText: string;
  moves: PathMove[];
  units: Unit[];
  own: number[][];
}
const scans = new WeakMap<string[], Scan | null>();
function scan(lines: string[]): Scan | null {
  if (!scans.has(lines)) scans.set(lines, scanOnce(lines));
  return scans.get(lines)!;
}

function scanOnce(lines: string[]): Scan | null {
  const read: Words[] = [];
  const effs: Eff[] = [];
  const st = start();
  let [clear, clearText] = [-Infinity, ''];
  for (const text of lines) {
    const L = words(text);
    const e = L && step(st, L);
    if (!L || !e) return null;
    read.push(L);
    effs.push(e);
    if (e.kind === 'rapid' && L.w.has('Z') && e.to[2] > clear) [clear, clearText] = [e.to[2], L.w.get('Z')!];
  }
  if (!Number.isFinite(clear)) return null;
  // The app's own reader (what the check and the view use) for the moves; this file's, strict, for the words. They
  // agree on every line, or the operation is not split.
  const tp = parseToolpath(lines.join('\n'), { rapid: 1000, toolChange: 0 });
  const moves: PathMove[] = tp.moves;
  if (tp.unsupported.length || moves.filter((m) => m.kind === 'drill').length !== effs.filter((e) => e.kind === 'hole').length) return null;
  for (const m of moves) {
    const e = effs[m.line];
    const end = m.points[m.points.length - 1];
    if (e.kind === 'none' || (e.kind === 'hole' ? m.kind === 'feed' : m.kind !== e.kind || end.some((v, k) => Math.abs(v - e.to[k]) > 0.01))) return null;
  }
  const units = unitsOf(moves, clear);
  if (!units?.length) return null;
  // Down under the clearance height before the reader's first move (it has none until X, Y and Z are all written): the
  // first trip's way in, its own. Never before a hole.
  const lead = effs.slice(0, moves[0].line).flatMap((e, i) => (e.kind !== 'none' && e.to[2] < clear - EPS ? [i] : []));
  if (lead.length && units[0].hole) return null;
  const own: number[][] = [];
  let before = -1;
  for (const [j, u] of units.entries()) {
    const mine = new Set<number>(j ? [] : lead);
    if (u.hole) {
      // Its line, and the way across to it from the hole before (a rapid straight up stays, whichever hole goes).
      for (let k = before + 1; k < u.from && j > 0; k++) {
        const [a, b] = [moves[k].points[0], moves[k].points[moves[k].points.length - 1]];
        if (moves[k].line !== moves[u.from].line && (a[0] !== b[0] || a[1] !== b[1])) mine.add(moves[k].line);
      }
      mine.add(moves[u.from].line);
    } else {
      // A trip ends on a rapid up; the rapids across before it are its own.
      if (moves[u.to].kind !== 'rapid') return null;
      for (let k = before + 1; k <= u.to; k++) mine.add(moves[k].line);
      // The operation's last retract stays.
      if (j === units.length - 1) mine.delete(moves[u.to].line);
    }
    before = u.to;
    const list = [...mine].sort((a, b) => a - b);
    // Never line 0 (the post reads it), nor the spindle, the coolant or a stop, on its lines or between them.
    if (list[0] === 0) return null;
    for (let i = list[0]; i <= list[list.length - 1]; i++) if (read[i].m.length || read[i].w.has('S')) return null;
    own.push(list);
  }
  return { read, clear, clearText, moves, units, own };
}

/** The distance from a point to a segment, and between two segments, in X/Y (0 where they cross). */
function toSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const [vx, vy] = [bx - ax, by - ay];
  const l2 = vx * vx + vy * vy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
  return Math.hypot(px - ax - t * vx, py - ay - t * vy);
}
function apart(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  if (side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0 && side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0) return 0;
  return Math.min(toSeg(ax, ay, cx, cy, dx, dy), toSeg(bx, by, cx, cy, dx, dy), toSeg(cx, cy, ax, ay, bx, by), toSeg(dx, dy, ax, ay, bx, by));
}

/**
 * The part of each trip: two trips whose feed moves come within `d` of each other in X/Y are one part (and so on, from
 * trip to trip), numbered in the order their first trip appears. A grid of cells no smaller than `d` holds the pieces
 * of the cuts, each no longer than a cell, so two pieces within `d` lie in the same cell or in neighbours. Trips that
 * are one part already share an entry in a cell, a piece cut again on the next level is kept once there (an operation
 * can have 100,000 moves on hundreds of levels).
 */
function group(units: Unit[], moves: PathMove[], d: number): number[] {
  const root = units.map((_, j) => j);
  const find = (j: number) => {
    while (root[j] !== j) j = root[j] = root[root[j]];
    return j;
  };
  const cell = Math.max(d, 2);
  const key = (cx: number, cy: number) => (cx + 0x8000) * 0x10000 + (cy + 0x8000);
  // By cell, by the part a trip was of when it came: the pieces there (x0 y0 x1 y1 ...), and which they are.
  const grid = new Map<number, Map<number, { at: number[]; seen: Set<string> }>>();
  units.forEach((u, j) => {
    // This trip's pieces, by cell.
    const mine = new Map<number, number[]>();
    for (let k = u.from; k <= u.to; k++) {
      const m = moves[k];
      if (m.kind !== 'feed') continue;
      for (let i = 1; i < m.points.length; i++) {
        const [a, b] = [m.points[i - 1], m.points[i]];
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / cell));
        for (let t = 0; t < n; t++) {
          const [x0, y0, x1, y1] = [a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n, a[0] + ((b[0] - a[0]) * (t + 1)) / n, a[1] + ((b[1] - a[1]) * (t + 1)) / n];
          for (let cx = Math.floor(Math.min(x0, x1) / cell); cx <= Math.floor(Math.max(x0, x1) / cell); cx++)
            for (let cy = Math.floor(Math.min(y0, y1) / cell); cy <= Math.floor(Math.max(y0, y1) / cell); cy++) (mine.get(key(cx, cy)) ?? mine.set(key(cx, cy), []).get(key(cx, cy))!).push(x0, y0, x1, y1);
        }
      }
    }
    for (const [k, here] of mine)
      for (const near of [-0x10001, -0x10000, -0xffff, -1, 0, 1, 0xffff, 0x10000, 0x10001])
        for (const [other, there] of grid.get(k + near) ?? []) {
          if (find(other) === find(j)) continue;
          pair: for (let p = 0; p < here.length; p += 4)
            for (let q = 0; q < there.at.length; q += 4)
              if (apart(here[p], here[p + 1], here[p + 2], here[p + 3], there.at[q], there.at[q + 1], there.at[q + 2], there.at[q + 3]) <= d + 1e-9) {
                root[find(other)] = find(j);
                break pair;
              }
        }
    // In the grid only now (a trip is never measured against itself), with the part it has joined.
    for (const [k, here] of mine) {
      const cellParts = grid.get(k) ?? grid.set(k, new Map()).get(k)!;
      const there = cellParts.get(find(j)) ?? cellParts.set(find(j), { at: [], seen: new Set() }).get(find(j))!;
      for (let p = 0; p < here.length; p += 4) {
        const id = `${here[p]} ${here[p + 1]} ${here[p + 2]} ${here[p + 3]}`;
        if (there.seen.has(id)) continue;
        there.seen.add(id);
        there.at.push(here[p], here[p + 1], here[p + 2], here[p + 3]);
      }
    }
  });
  const index = new Map<number, number>();
  return units.map((_, j) => index.get(find(j)) ?? index.set(find(j), index.size).get(find(j))!);
}

/** These trips' or holes' cuts as segments (x0 y0 z0 x1 y1 z1 ...): each straight piece of a feed move, a hole from its R plane to its depth. */
function segmentsOf(moves: PathMove[], units: Unit[]): number[] {
  const out: number[] = [];
  for (const u of units)
    for (let k = u.from; k <= u.to; k++) {
      const m = moves[k];
      if (m.kind === 'drill') out.push(...m.points[0], m.points[0][0], m.points[0][1], m.depth ?? m.points[0][2]);
      else if (m.kind === 'feed') for (let i = 1; i < m.points.length; i++) out.push(...m.points[i - 1], ...m.points[i]);
    }
  return out;
}

/** An operation's parts and the part of each of its trips or holes, once for the same lines and tool Ø. */
const splits = new WeakMap<string[], Map<number, { parts: OpPart[]; of: number[] }>>();
function splitOf(lines: string[], d: number): { parts: OpPart[]; of: number[] } {
  const by = splits.get(lines) ?? splits.set(lines, new Map()).get(lines)!;
  const hit = by.get(d);
  if (hit) return hit;
  const s = scan(lines);
  let out: { parts: OpPart[]; of: number[] };
  // Not understood for certain (or no Ø to tell two toolpaths apart by): one part, which owns nothing.
  if (!s || !(d > 0)) out = { parts: [{ index: 0, lines: [], box: [0, 0, 0, 0], z: [0, 0], segments: [] }], of: [] };
  else {
    const of = s.units[0].hole ? s.units.map((_, j) => j) : group(s.units, s.moves, d);
    const parts: OpPart[] = [];
    const theirs: Unit[][] = [];
    s.units.forEach((u, j) => {
      const mine = (theirs[of[j]] ??= []);
      mine.push(u);
      let made: number[] | undefined;
      const p = (parts[of[j]] ??= {
        index: of[j],
        lines: [],
        ...nowhere(),
        // Made when asked for (a big operation's are millions of numbers; the worker's summary never asks).
        get segments() {
          return (made ??= segmentsOf(s.moves, mine));
        },
      });
      for (const i of s.own[j]) p.lines.push(i);
      grow(p, u.box[0], u.box[1], u.z[0]);
      grow(p, u.box[2], u.box[3], u.z[1]);
    });
    for (const p of parts) p.lines.sort((a, b) => a - b);
    out = { parts, of };
  }
  by.set(d, out);
  return out;
}

/** An operation's parts (see the top of this file). One part that owns no line: it could not be split with certainty. */
export function opParts(lines: string[], toolDiameter: number): OpPart[] {
  return splitOf(lines, toolDiameter).parts;
}

const same3 = (a: P3, b: P3) => a.every((v, k) => eq(v, b[k]));
/**
 * A kept line as it is read now against what it did before. A cut: from the same place, at the same feed, to the same
 * place. A hole: the same hole, reached as before or across at the clearance height, never left lower than before. A
 * rapid: as before; or wholly at the clearance height or above (to the same place, or straight up and down); or
 * straight down over the same place from higher.
 */
function safe(got: Eff, was: Eff, clear: number): boolean {
  const up = (z: number) => z >= clear - EPS;
  if (got.kind === 'none' || was.kind === 'none') return got.kind === was.kind;
  if (got.kind === 'hole' || was.kind === 'hole') {
    if (got.kind !== 'hole' || was.kind !== 'hole') return false;
    const alike = got.code === was.code && got.ret === was.ret && (['x', 'y', 'z', 'r', 'q', 'p', 'f'] as const).every((k) => eq(num(got[k]), num(was[k])));
    return alike && (same3(got.from, was.from) || up(got.from[2])) && got.to[2] >= was.to[2];
  }
  if (got.kind !== was.kind || got.mode !== was.mode) return false;
  const there = eq(got.to[0], was.to[0]) && eq(got.to[1], was.to[1]);
  if (got.kind === 'feed') return there && same3(got.from, was.from) && got.to[2] === was.to[2] && got.f === was.f;
  const still = (e: { from: P3; to: P3 }) => eq(e.from[0], e.to[0]) && eq(e.from[1], e.to[1]);
  if (up(got.from[2]) && up(got.to[2])) return there || still(got);
  return there && got.to[2] === was.to[2] && (same3(got.from, was.from) || (still(got) && still(was) && got.from[2] >= was.from[2]));
}

/** What the app's reader has of these trips or holes: every point of every cut, every hole and its depth. */
function cutsOf(moves: PathMove[], units: Unit[]): number[] {
  const out: number[] = [];
  for (const u of units)
    for (let k = u.from; k <= u.to; k++) {
      const m = moves[k];
      if (m.kind === 'rapid') continue;
      for (const p of m.points) out.push(p[0], p[1], p[2]);
      if (m.kind === 'drill') out.push(m.depth ?? NaN);
    }
  return out;
}

/**
 * The lines without those parts ([] when every part is off: the operation goes, as when it is deleted). Never a line
 * with the spindle, the coolant or a stop, a comment, line 0 or the last retract; a cycle with no hole left goes with
 * its G80. Throws for a part the operation does not have, and wherever the kept lines would not do exactly what they
 * did (never met on lines the split accepts; refused, never guessed).
 */
export function withoutParts(lines: string[], toolDiameter: number, off: readonly number[]): string[] {
  return editParts(lines, toolDiameter, off, []);
}

/** A toolpath moved by hand (you, 2026-12-04, dragged in the view): by X, Y and Z (mm), the others as they are. */
export interface PartMove {
  part: number;
  dx: number;
  dy: number;
  dz: number;
}

/**
 * The lines with those parts out (withoutParts) and these moved, each alone: its X and Y words by dx and dy, its Z words
 * (and a drilling cycle's R and Z) by dz where they are under the clearance height (the clearance stays where it is, so
 * the way across between toolpaths is as safe as before). What its neighbours had from it, or it from them, written
 * out; the way down to it from over its new place. Proved like withoutParts: every toolpath's cuts, moved ones by their
 * move, point for point. Throws for a part it does not have, one both out and moved, or a move that would lift a cut to
 * the clearance height.
 */
export function editParts(lines: string[], toolDiameter: number, off: readonly number[], moves: readonly PartMove[]): string[] {
  const { parts, of } = splitOf(lines, toolDiameter);
  const isPart = (i: number) => Number.isInteger(i) && i >= 0 && i < parts.length;
  if (!off.every(isPart) || !moves.every((m) => isPart(m.part) && [m.dx, m.dy, m.dz].every((v) => Number.isFinite(v) && Math.abs(v) <= 200))) throw new RangeError('Not a toolpath of this operation.');
  const gone = new Set(off);
  const shiftOf = new Map(moves.filter((m) => m.dx || m.dy || m.dz).map((m) => [m.part, m] as const));
  if ([...shiftOf.keys()].some((p) => gone.has(p)) || new Set(moves.map((m) => m.part)).size !== moves.length) throw new RangeError('Not a toolpath of this operation.');
  if (gone.size === parts.length) return [];
  if (!gone.size && !shiftOf.size) return lines;
  // A part that owns no line (not split with certainty) cannot be moved alone.
  if ([...shiftOf.keys()].some((p) => !parts[p].lines.length)) throw new Error('This toolpath cannot be moved alone.');
  const s = scan(lines)!;
  const cut = new Set<number>();
  for (const i of gone) for (const l of parts[i].lines) cut.add(l);
  const moveAt = new Map<number, PartMove>();
  for (const [p, m] of shiftOf) for (const l of parts[p].lines) moveAt.set(l, m);
  // The operation's last retract (straight up, no part's own): up from where the last toolpath is, moved or not.
  const last = s.units[s.units.length - 1];
  const lastMove = !last.hole && shiftOf.get(of[s.units.length - 1]);
  if (lastMove) moveAt.set(s.moves[last.to].line, lastMove);
  const refuse = () => new Error(shiftOf.size ? 'This toolpath cannot be moved safely.' : 'This toolpath cannot be taken out safely.');
  // A height under the clearance, moved by dz: never up to it (the cut would read as a way across).
  const lift = (z: number, m: PartMove) => {
    if (z >= s.clear - EPS) return z;
    const v = z + m.dz;
    if (v >= s.clear - EPS) throw refuse();
    return v;
  };
  const text3 = (v: number) => {
    const r = Math.round(v * 1000) / 1000;
    return Number.isInteger(r) ? `${r}.` : String(r);
  };
  const moveWords = (text: string, m: PartMove) => {
    const cmt = text.indexOf('(');
    const [code, note] = cmt < 0 ? [text, ''] : [text.slice(0, cmt), text.slice(cmt)];
    return code.replace(/([XYZR])(-?(?:\d+\.?\d*|\.\d+))/g, (_, k: string, v: string) => `${k}${text3(k === 'X' ? Number(v) + m.dx : k === 'Y' ? Number(v) + m.dy : lift(Number(v), m))}`) + note;
  };
  const moveEff = (e: Eff, m: PartMove): Eff => {
    const p3 = (p: P3): P3 => [p[0] + m.dx, p[1] + m.dy, Number.isFinite(p[2]) ? lift(p[2], m) : p[2]];
    if (e.kind === 'none') return e;
    if (e.kind === 'hole') return { ...e, from: p3(e.from), to: p3(e.to), x: text3(Number(e.x) + m.dx), y: text3(Number(e.y) + m.dy), z: text3(lift(Number(e.z), m)), r: text3(lift(Number(e.r), m)) };
    return { ...e, from: p3(e.from), to: p3(e.to) };
  };
  const out: string[] = [];
  // The lines as they were read (was) and as they are read now, without the removed ones (now).
  const [was, now] = [start(), start()];
  const put = (text: string): Eff => {
    const L = words(text);
    const e = L && step(now, L);
    if (!e) throw refuse();
    out.push(text);
    return e;
  };
  lines.forEach((orig, i) => {
    const at = { x: was.x, y: was.y, z: was.z, zn: was.zn };
    const e0 = step(was, s.read[i])!;
    if (cut.has(i)) return;
    // A moved toolpath's line: its words, what it does and where it comes from, all by its move.
    const m = moveAt.get(i);
    const text = m ? moveWords(orig, m) : orig;
    const L = m ? words(text) : s.read[i];
    if (!L) throw refuse();
    const e = m ? moveEff(e0, m) : e0;
    if (m && at.x !== null && at.y !== null) [at.x, at.y, at.zn] = [text3(Number(at.x) + m.dx), text3(Number(at.y) + m.dy), Number.isFinite(at.zn) ? lift(at.zn, m) : at.zn];
    if (m && at.z !== null) at.z = text3(lift(Number(at.z), m));
    if (L.g.includes(80)) {
      // A cycle with no hole left goes with its G80.
      if (now.cyc) put(text);
      return;
    }
    if (e.kind === 'none') return void put(text);
    // A kept move, after a toolpath that is gone: the tool may not be where it was.
    const moved = !eq(num(now.x), num(at.x)) || !eq(num(now.y), num(at.y)) || now.zn !== at.zn;
    if (moved && now.zn < s.clear - EPS) {
      // Left at a hole's R plane (G99): the way on from there was proved only to the hole that is gone. Straight up to
      // the clearance height first, the cycle closed, as the planner does before a G98 hole. Only ever over a hole.
      if (!s.units[0].hole) throw refuse();
      if (now.cyc) put('G80');
      put(`G00 Z${s.clearText}`);
    }
    const cmt = text.indexOf('(');
    const [code, note] = cmt < 0 ? [text, ''] : [text.slice(0, cmt).trimEnd(), ` ${text.slice(cmt)}`];
    let line = text;
    if (e.kind === 'hole') {
      // The cycle whole on the hole (G98/G99, G8x, X, Y, Z, R, Q, F), unless the line reads the same as it is.
      const trial = step({ ...now, cyc: now.cyc && { ...now.cyc } }, L);
      if (!trial || !safe(trial, e, s.clear)) line = `G${e.ret} G${e.code} X${e.x} Y${e.y} Z${e.z} R${e.r}${e.q === null ? '' : ` Q${e.q}`}${e.p === null ? '' : ` P${e.p}`} F${e.f}${note}`;
    } else {
      const add: string[] = [];
      if (e.kind === 'rapid' && now.zn >= s.clear - EPS && (!L.w.has('Z') || e.to[2] >= s.clear - EPS)) {
        // Across at the clearance height: to the same place from wherever the tool is now (an axis it did not write).
        if (L.w.has('X') !== L.w.has('Y')) {
          if (!L.w.has('X') && !eq(num(now.x), e.to[0])) add.push(`X${was.x}`);
          if (!L.w.has('Y') && !eq(num(now.y), e.to[1])) add.push(`Y${was.y}`);
        }
      } else {
        // Down, or into a cut: from over the same place as before, reached at the clearance height.
        if (!eq(num(now.x), e.from[0]) || !eq(num(now.y), e.from[1])) {
          if (at.x === null || at.y === null || now.zn < s.clear - EPS) throw refuse();
          put(`G00 X${at.x} Y${at.y}`);
        }
        // From the clearance height, where a removed retract had left the tool: down to it first, from above (a rapid
        // straight down needs no such start).
        const plumb = e.kind === 'rapid' && eq(e.from[0], e.to[0]) && eq(e.from[1], e.to[1]);
        if (!plumb && now.zn > at.zn && at.zn >= s.clear - EPS && at.z !== null) put(`G00 Z${at.z}`);
      }
      const g = L.g.some((c) => c <= 3) || now.mode === e.mode ? '' : `G0${e.mode} `;
      if (e.kind === 'feed' && !L.w.has('F') && !eq(num(now.f), e.f)) add.push(`F${was.f}`);
      line = `${g}${code}${add.map((a) => ` ${a}`).join('')}${note}`;
    }
    if (!safe(put(line), e, s.clear)) throw refuse();
  });
  // Proved once more by the app's own reader: the kept toolpaths' cuts, point for point (the moved ones by their move),
  // and nothing else.
  const left = scan(out);
  const kept = s.units.flatMap((u, j) => (gone.has(of[j]) ? [] : [{ u, m: shiftOf.get(of[j]) }]));
  const a = kept.flatMap(({ u, m }) => {
    if (!m) return cutsOf(s.moves, [u]);
    const moved = s.moves.map((x, k) => (k < u.from || k > u.to ? x : { ...x, points: x.points.map((q): Vec => [q[0] + m.dx, q[1] + m.dy, lift(q[2], m)]), depth: x.depth === undefined ? undefined : lift(x.depth, m) }));
    return cutsOf(moved, [u]);
  });
  const b = left ? cutsOf(left.moves, left.units) : [];
  if (out[0] !== lines[0] || !left || a.length !== b.length || a.some((v, k) => Math.abs(v - b[k]) > 1e-6 && !eq(v, b[k]))) throw refuse();
  return out;
}

/**
 * Where each part of an operation as made is in the program as it goes out (what the view draws): the first and last
 * program line of each stretch of its moves there, and its time; a part deleted by hand has none. The program's moves
 * are the operation's own written shorter (style.ts), so its trips and holes come in the same order: counted and
 * placed alike, or undefined (no toolpath of this operation is offered). Undefined too for an operation not split for certain.
 * made, d: its lines and tool Ø as made; off: the parts deleted by hand; now: its lines as they are (parts out, moved);
 * moves: its moves in the program.
 */
export function partsShown(made: string[], d: number, off: readonly number[], now: string[], moves: readonly (PathMove & { seconds: number })[]): { box: Box; z: [number, number]; seconds: number; lines: [number, number][] }[] | undefined {
  const { parts, of } = splitOf(made, d);
  const cur = scan(now);
  // One toolpath read for certain is shown too (you, 2026-12-04: every toolpath can be moved); not split: nothing.
  if (!parts[0].lines.length || !cur) return undefined;
  const kept = of.filter((p) => !off.includes(p));
  const shown = unitsOf(moves, cur.clear);
  if (!shown || shown.length !== kept.length || cur.units.length !== kept.length) return undefined;
  if (shown.some((u, k) => u.hole !== cur.units[k].hole || u.box.some((v, c) => Math.abs(v - cur.units[k].box[c]) > 0.25))) return undefined;
  const out = parts.map((p) => ({ box: p.box, z: p.z, seconds: 0, lines: [] as [number, number][] }));
  shown.forEach((u, k) => {
    const p = out[kept[k]];
    // A hole's line holds its way there too.
    const first = u.hole && u.from > 0 && moves[u.from - 1].line === moves[u.from].line ? u.from - 1 : u.from;
    for (let i = first; i <= u.to; i++) p.seconds += moves[i].seconds;
    // On from the same part's stretch before it: one stretch (its rapids across between them).
    if (k > 0 && kept[k - 1] === kept[k]) p.lines[p.lines.length - 1][1] = moves[u.to].line;
    else p.lines.push([moves[first].line, moves[u.to].line]);
  });
  return out;
}
