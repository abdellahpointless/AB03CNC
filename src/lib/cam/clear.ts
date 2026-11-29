import ClipperLib, { type Paths } from 'clipper-lib';
import { area, difference, intersection, offset, SCALE, union, type P2, type Region } from './geom';

/*
 * Clearing one Z level of a setup: the tool's centre runs on rings around what must stay (the
 * part, the holes drilled), each ring one step-over further out, until the material is all gone
 * (out past the stock, or the middle of a pocket). Rings are run climbing (part on the tool's
 * right). Each next, smaller tool only runs where the bigger ones could not reach.
 */

/** One ring for the tool centre, and the material it sweeps. */
export interface Ring {
  pts: P2[];
  /** Closed loop (true) or an open piece (where it was trimmed to the material left). */
  closed: boolean;
  /** Around the part's outside (false: inside a pocket). */
  outside: boolean;
  /** Along a thin wall (a seal cage's): its thickness (mm); cut gently. */
  thin?: number;
  /** In a drilled hole, under where the drill's full Ø ends: nothing to cut above this height (mm). */
  from?: number;
}

const toPaths = (r: P2[][]): Paths => r.map((loop) => loop.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) })));
const fromPaths = (p: Paths): P2[][] => p.map((loop) => loop.map((q) => [q.X / SCALE, q.Y / SCALE] as P2));
const signedArea = (loop: P2[]) => loop.reduce((t, [x, y], i) => {
  const [x2, y2] = loop[(i + 1) % loop.length];
  return t + x * y2 - x2 * y;
}, 0) / 2;

/** What a tool of radius r sweeps running along rings. */
export function swept(rings: Ring[], r: number): Region {
  if (!rings.length) return [];
  const o = new ClipperLib.ClipperOffset(2, 0.01 * SCALE);
  for (const g of rings) o.AddPaths(toPaths([g.pts]), ClipperLib.JoinType.jtRound, g.closed ? ClipperLib.EndType.etClosedLine : ClipperLib.EndType.etOpenRound);
  const out: Paths = [];
  o.Execute(out, r * SCALE);
  return fromPaths(out);
}

/** Open pieces of the rings that run where there is material (trimmed rings). */
export function trim(loops: P2[][], where: Region): P2[][] {
  const c = new ClipperLib.Clipper();
  // Closed rings given as open lines (repeat the first point) so they come back as pieces.
  c.AddPaths(toPaths(loops.map((l) => [...l, l[0]])), ClipperLib.PolyType.ptSubject, false);
  c.AddPaths(toPaths(where), ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctIntersection, tree as unknown as Paths, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return fromPaths(ClipperLib.Clipper.OpenPathsFromPolyTree(tree));
}

const length = (pts: P2[]) => pts.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

/**
 * The rings of one tool at one level. `keep`: what must not be cut (tool centre stays r away);
 * `left`: the material still to remove here; `stock`: the outline of the raw part (rings stop
 * past it). `insideOnly`: only pockets (below the jaw tops the outside cannot be cut).
 */
export function clearLevel(keep: Region, left: Region, r: number, ae: number, insideOnly: boolean, start = r - 0.02, outsideStart = start): Ring[] {
  // Most of a plan's time: a make again asks the same of every clamping before the one changed (same stock, same tools),
  // so each answer is kept (frozen: shared by whoever asks again) and given back as it was.
  const key = memoKey([keep, left], [r, ae, insideOnly ? 1 : 0, start, outsideStart]);
  const hit = ringMemo.get(key);
  if (hit) {
    memoStats.hits++;
    return hit;
  }
  memoStats.misses++;
  const rings = clearRings(keep, left, r, ae, insideOnly, start, outsideStart);
  for (const g of rings) Object.freeze(Object.freeze(g).pts);
  remember(key, Object.freeze(rings) as Ring[]);
  return rings;
}

// shortcut: kept for this worker's life up to MEMO_PTS points, oldest dropped first; a page of many parts in turn wants more.
const MEMO_PTS = 2_000_000;
const ringMemo = new Map<string, Ring[]>();
let memoPts = 0;
export const memoStats = { hits: 0, misses: 0 };
export function forgetRings(): void {
  ringMemo.clear();
  memoPts = 0;
}
const ptsOf = (rings: Ring[]) => rings.reduce((t, g) => t + g.pts.length + 1, 1);
function remember(key: string, rings: Ring[]): void {
  ringMemo.set(key, rings);
  memoPts += ptsOf(rings);
  for (const [k, v] of ringMemo) {
    if (memoPts <= MEMO_PTS) break;
    ringMemo.delete(k);
    memoPts -= ptsOf(v);
  }
}

/** Two 32-bit hashes of the numbers' exact bits (and how many): the same regions and values, the same key. */
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
export function memoKey(regions: Region[], nums: number[]): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let n = 0;
  const mix = (v: number) => {
    f64[0] = v;
    for (let k = 0; k < 2; k++) {
      h1 = Math.imul(h1 ^ u32[k], 16777619);
      h2 = Math.imul(h2 ^ u32[k], 2246822519) ^ (h2 >>> 15);
    }
    n++;
  };
  for (const v of nums) mix(v);
  for (const reg of regions) {
    mix(reg.length);
    for (const loop of reg) {
      mix(loop.length);
      for (const p of loop) {
        mix(p[0]);
        mix(p[1]);
      }
    }
  }
  return `${h1 >>> 0}.${h2 >>> 0}.${n}`;
}

function clearRings(keep: Region, left: Region, r: number, ae: number, insideOnly: boolean, start: number, outsideStart: number): Ring[] {
  if (area(left) < 0.05) return [];
  // The tool centre may go wherever it sweeps material without touching what stays.
  const reach = offset(left, r - 0.01);
  // The first ring 0.02 in: a slot exactly the tool's Ø (a Ø4 slot for a Ø4 end mill, as the shop
  // programs it) still has a path down its middle. Precise parts start their pocket rings further
  // out (`start`): those walls are left for the finishing (wallRings); `outsideStart` for the rings
  // round the outside. Each kind steps out from its own start.
  const run = (from: number, outer: boolean) => {
    const rings: Ring[] = [];
    for (let d = from, n = 0; n < 2000; d += ae, n++) {
      const grown = offset(keep, d);
      const loops = grown.filter((l) => l.length > 2);
      if (!loops.length) break;
      // Outer loops (counter-clockwise) go round the outside, the others round pockets.
      let any = false;
      for (const l of loops) {
        const outside = signedArea(l) > 0;
        if (outside !== outer || (insideOnly && outside)) continue;
        // Run climbing: the part on the right.
        const path = [...l].reverse();
        const pieces = trim([path], reach).filter((p) => length(p) > 0.05);
        if (!pieces.length) continue;
        any = true;
        const whole = pieces.length === 1 && Math.abs(length(pieces[0]) - length([...path, path[0]])) < 0.05;
        if (whole) rings.push({ pts: path, closed: true, outside });
        else for (const p of pieces) rings.push({ pts: p, closed: false, outside });
      }
      // Every place the tool centre had to go is inside this ring: done (out past the stock, or
      // the middle of every pocket reached).
      if (!any && area(difference(reach, grown)) < 0.01) break;
    }
    // Outermost (furthest from the part) first: the tool works its way in, never buried.
    return rings.reverse();
  };
  return [...run(outsideStart, true), ...run(start, false)];
}

/** The part's footprint with its pockets filled: inside it, the jaws are never in the way. */
export const filled = (r: Region): Region => union(r.filter((l) => signedArea(l) > 0));

/**
 * The finishing rings of a tool at a level: round the part `d` from it (r: on the wall), only where
 * the roughing rings ran (`rough`, `allow` further out), so it never enters what a smaller tool is
 * left to rough, and only in `where` when given (the walls picked to finish). Climbing, the part on the right.
 */
export function wallRings(keep: Region, rough: Ring[], d: number, allow: number, insideOnly: boolean, where?: Region): Ring[] {
  if (!rough.length) return [];
  // A finishing ring lies at most `allow` from the roughing ring next to it.
  const near = where ? intersection(swept(rough, allow + 0.08), where) : swept(rough, allow + 0.08);
  const out: Ring[] = [];
  for (const l of offset(keep, d).filter((x) => x.length > 2)) {
    const outside = signedArea(l) > 0;
    if (insideOnly && outside) continue;
    const run = [...l].reverse();
    const pieces = trim([run], near).filter((p) => length(p) > 0.05);
    const whole = pieces.length === 1 && Math.abs(length(pieces[0]) - length([...run, run[0]])) < 0.05;
    if (whole) out.push({ pts: run, closed: true, outside });
    else for (const p of pieces) out.push({ pts: p, closed: false, outside });
  }
  return out;
}

/** The thin parts of what stays at a level: walls under `t` mm thick. */
export const thinParts = (keep: Region, t: number): Region => difference(keep, offset(offset(keep, -t / 2), t / 2 + 0.01));

