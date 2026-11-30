/*
 * CAM AI's program written the way the shop's programs are (docs/knowledge: gcode.onlyChangedAxes,
 * gcode.feedOnlyWhenChanged, gcode.shortNumbers and the drilling layout): the same moves in fewer
 * words. A straight move leaves out the axes that do not change and the feed when it is the same;
 * holes of one depth are one cycle, each further hole only its new X or Y; numbers drop a leading
 * zero (Z-.5). Taken only when the app's reader finds exactly the same moves in it as in the program
 * it shortens (shopStyle proves it for each program).
 */
import { parseToolpath, speedsFor, type Move } from '../toolpath';

const NUM = '-?(?:\\d+\\.?\\d*|\\.\\d+)';
const words = (s: string) => [...s.matchAll(new RegExp(`([A-Z])(${NUM})`, 'g'))].map((m) => [m[1], m[2]] as [string, string]);
const num = (v: string) => Number(v);
const short = (v: string) => v.replace(/^(-?)0\.(?=\d)/, '$1.');

/** A drilling cycle line as CAM AI writes it: "G98 G83 X.. Y.. Z.. R.. Q.. F.." (G98 or G99; G81, G73 or G83). */
interface Hole { cycle: string; x: string | null; y: string | null; rest: [string, string][] }

/** The holes of one drilling block (from its cycle line to G80), or null when it is written some other way. */
function holesOf(block: string[]): Hole[] | null {
  const out: Hole[] = [];
  let cycle = '';
  let rest: [string, string][] = [];
  for (const l of block) {
    const g = l.match(/^(G9[89] (?:G8[13]|G73)) /);
    if (g) cycle = g[1];
    else if (!cycle || !/^[XYZRQF]/.test(l)) return null;
    const w = words(g ? l.slice(g[0].length) : l);
    if (w.some(([k]) => !'XYZRQF'.includes(k))) return null;
    const x = w.find(([k]) => k === 'X')?.[1] ?? null;
    const y = w.find(([k]) => k === 'Y')?.[1] ?? null;
    // Z R Q F of the line, or the last ones written (a spot drilling line gives only what changes).
    const own = w.filter(([k]) => 'ZRQF'.includes(k));
    rest = g ? own : [...rest.filter(([k]) => !own.some(([o]) => o === k)), ...own].sort((a, b) => 'ZRQF'.indexOf(a[0]) - 'ZRQF'.indexOf(b[0]));
    out.push({ cycle, x, y, rest });
  }
  return out;
}

/** One cycle per depth (Z, R, Q and F alike), the further holes with only their new X or Y. */
function shopDrilling(block: string[], at: { x: string | null; y: string | null }): string[] | null {
  const holes = holesOf(block);
  if (!holes?.length) return null;
  const out: string[] = [];
  let open = '';
  let [x, y] = [at.x, at.y];
  for (const h of holes) {
    const key = `${h.cycle} ${h.rest.map(([k, v]) => `${k}${v}`).join(' ')}`;
    const move = [h.x !== null && h.x !== x ? `X${h.x}` : '', h.y !== null && h.y !== y ? `Y${h.y}` : ''].filter(Boolean).join(' ');
    if (key !== open) {
      if (open) out.push('G80');
      // To the hole at the cycle's start height, then the cycle there.
      if (move) out.push(`G00 ${move}`);
      out.push(key);
      open = key;
    } else if (move) out.push(move);
    [x, y] = [h.x ?? x, h.y ?? y];
  }
  out.push('G80');
  return out;
}

/**
 * The program, shortened line by line (no proof yet). `still`: also leave out a move to where the tool
 * already is (beyond what the engineers do: improvement O1 in docs/knowledge/cam-gaps.md, off until approved).
 */
export function shorten(code: string, still = false): string {
  const src = code.split('\n');
  // Block delete: whether the control runs a "/" line is the operator's switch, so where the tool is after it is not known.
  if (src.some((l) => l.trimStart().startsWith('/'))) return code;
  const out: string[] = [];
  const pos: Record<string, string | null> = { X: null, Y: null, Z: null };
  let feed: string | null = null;
  // With O1: the feed of a move left out (to where the tool is), for the next feed move.
  let carry: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const raw = src[i];
    if (raw === '%' || /^O\d/.test(raw) || !raw) {
      out.push(raw);
      continue;
    }
    // A line without a number is read too (a move split into pieces over a parallel).
    let l = raw.replace(/^N\d+ /, '');
    const comment = l.startsWith('(') || l.startsWith('M0 (') || l.startsWith('M01');
    if (comment) {
      out.push(l);
      continue;
    }
    // Where the machine is is not known after these: nothing is left out from what follows. Their own
    // X, Y, Z are machine positions or a shift, not where the tool is (and the app's reader skips them).
    if (/(?<![A-Z])(G0*52|G0*53|G0*28|G0*30|M0*6)(?![0-9])/.test(l)) {
      pos.X = pos.Y = pos.Z = null;
      feed = null;
      carry = null;
      out.push(l);
      continue;
    }
    // A drilling block: from its first cycle line to G80.
    if (/^G9[89] (?:G8[13]|G73) /.test(l)) {
      const end = src.findIndex((s, k) => k > i && /^N\d+ G80$/.test(s));
      const block = end > 0 ? src.slice(i, end).map((s) => s.replace(/^N\d+ /, '')) : null;
      const shop = block && shopDrilling(block, { x: pos.X, y: pos.Y });
      if (block && shop) {
        out.push(...shop);
        const last = holesOf(block)!.reduce((a, h) => ({ x: h.x ?? a.x, y: h.y ?? a.y }), { x: pos.X, y: pos.Y });
        pos.X = last.x;
        pos.Y = last.y;
        pos.Z = null;
        feed = null;
        carry = null;
        i = end;
        continue;
      }
    }
    if (new RegExp(`^G0?[01]( [XYZF]${NUM})+$`).test(l)) {
      const g = l.split(' ')[0];
      const ws = words(l.slice(g.length));
      const kept = ws.filter(([k, v]) => (k === 'F' ? g === 'G00' || feed === null || num(v) !== num(feed) : pos[k] === null || num(v) !== num(pos[k]!)));
      const own = ws.find(([k]) => k === 'F')?.[1];
      const written = feed;
      for (const [k, v] of ws) if (k === 'F') feed = v;
      else pos[k] = v;
      // A move to where the tool is: kept as written, unless O1 is on (then no line; its feed goes on the next
      // feed move, unless it is the feed the program has set already).
      if (!kept.some(([k]) => k !== 'F')) {
        if (!still) out.push(l);
        else if (own !== undefined && g !== 'G00') [carry, feed] = [written !== null && num(own) === num(written) ? null : own, written];
        continue;
      }
      if (own !== undefined) carry = null;
      else if (carry !== null && g !== 'G00') {
        kept.push(['F', carry]);
        [feed, carry] = [carry, null];
      }
      l = `${g} ${kept.map(([k, v]) => `${k}${v}`).join(' ')}`;
    } else {
      for (const [k, v] of words(l)) if ('XYZ'.includes(k)) pos[k] = v;
      if (/(?<![A-Z])G8\d|G80/.test(l)) {
        pos.Z = null;
        feed = null;
      }
      const f = l.match(new RegExp(`(?<![A-Z])F(${NUM})`));
      if (f) [feed, carry] = [f[1], null];
      else if (carry !== null && /^G0?[23](?![0-9])/.test(l) && /[XYZ]/.test(l)) [l, feed, carry] = [`${l} F${carry}`, carry, null];
    }
    out.push(l);
  }
  let k = 0;
  return out
    .map((l) => (l === '%' || /^O\d/.test(l) || !l ? l : `N${++k} ${l.startsWith('G52') ? l : codePart(l, (c) => c.replace(new RegExp(`([XYZIJRQ])(${NUM})`, 'g'), (_w, a: string, v: string) => `${a}${short(v)}`))}`))
    .join('\n');
}

/** A move that goes nowhere (a line repeating where the tool is) is no move. */
const moving = (ms: Move[]) => ms.filter((m) => m.kind === 'drill' || m.points.some((p) => p.some((v, c) => Math.abs(v - m.points[0][c]) > 1e-9)));
const samePoint = (p: number[], q: number[]) => p.every((v, c) => Math.abs(v - q[c]) < 1e-9);
/** The one axis a piece goes along, with its way (1 X+, -2 Y-, 3 Z+), or 0 when it goes along more than one. */
function along(p: number[], q: number[]): number {
  const c = [0, 1, 2].filter((k) => Math.abs(q[k] - p[k]) > 1e-9);
  return c.length === 1 ? (c[0] + 1) * Math.sign(q[c[0]] - p[c[0]]) : 0;
}
/** p strictly between a and b on the straight through them (1e-6 mm). */
function between(a: number[], b: number[], p: number[]): boolean {
  const v = b.map((x, c) => x - a[c]);
  const L2 = v.reduce((t, x) => t + x * x, 0);
  const t = L2 > 1e-18 ? v.reduce((s, x, c) => s + x * (p[c] - a[c]), 0) / L2 : -1;
  return t > 0 && t < 1 && Math.hypot(...p.map((x, c) => x - (a[c] + t * v[c]))) <= 1e-6;
}
/**
 * Rapids one after the other as one, a point repeated once: a G00 to a hole and the cycle's way down from there read as two.
 * The same path with fewer points is one too (collinear() writes it so): a rapid's point between two pieces along one
 * axis the same way, and straight feeds one after the other on one straight the same way at one feed.
 */
function joined(ms: Move[]): Move[] {
  const out: Move[] = [];
  const rate = (x: Move) => x.length / x.seconds;
  for (const m of ms) {
    const last = out.at(-1);
    if (last?.kind === 'rapid' && m.kind === 'rapid' && last.tool === m.tool && last.setup === m.setup && samePoint(last.points.at(-1)!, m.points[0]))
      out[out.length - 1] = { ...last, points: [...last.points, ...m.points.slice(1)], seconds: last.seconds + m.seconds };
    else if (
      last?.kind === 'feed' && m.kind === 'feed' && last.points.length === 2 && m.points.length === 2 && last.tool === m.tool && last.setup === m.setup && !last.comp && !m.comp &&
      last.seconds > 0 && m.seconds > 0 && Math.abs(rate(last) - rate(m)) <= 1e-9 * rate(m) && samePoint(last.points[1], m.points[0]) && between(last.points[0], m.points[1], m.points[0])
    )
      out[out.length - 1] = { ...last, points: [last.points[0], m.points[1]], seconds: last.seconds + m.seconds, length: last.length + m.length };
    else out.push(m);
  }
  return out.map((m) => {
    if (m.kind !== 'rapid') return m;
    const ps = m.points.filter((p, j) => j === 0 || !samePoint(p, m.points[j - 1]));
    return { ...m, points: ps.filter((p, j) => j === 0 || j === ps.length - 1 || !along(ps[j - 1], p) || along(ps[j - 1], p) !== along(p, ps[j + 1])) };
  });
}
/** The line with `f` applied to its code only, its comment left as written. */
function codePart(l: string, f: (code: string) => string): string {
  const at = l.indexOf('(');
  return at < 0 ? f(l) : `${f(l.slice(0, at))}${l.slice(at)}`;
}

/** The spindle, tool, offset and M words in order, and each clamping's shift: what the moves do not show. */
const machineWords = (code: string) =>
  code
    .split('\n')
    .map((l) => l.replace(/^N\d+ /, '').replace(/\([^)]*\)?/g, ''))
    .flatMap((l) => [...l.matchAll(new RegExp(`(?<![A-Z])([STHMD])(${NUM})`, 'g'))].map((m) => `${m[1]}${num(m[2])}`))
    .join(' ');

const sameMoves = (a: Move[], b: Move[]) =>
  a.length === b.length &&
  a.every((m, i) => {
    const o = b[i];
    return (
      m.kind === o.kind &&
      m.tool === o.tool &&
      m.setup === o.setup &&
      m.depth === o.depth &&
      Math.abs(m.seconds - o.seconds) < 1e-9 &&
      m.points.length === o.points.length &&
      m.points.every((p, j) => p.every((v, c) => Math.abs(v - o.points[j][c]) < 1e-9))
    );
  });

/**
 * The program in the shop's words, when the app's reader finds the very same moves in it (points,
 * depths, times, tools and setups); else the program as it was.
 */
export function shopStyle(code: string, brand?: string, shortener: (code: string) => string = shorten): { code: string; shortened: boolean } {
  const short = shortener(code);
  const speeds = speedsFor(brand);
  const [a, b] = [parseToolpath(code, speeds), parseToolpath(short, speeds)];
  const same =
    sameMoves(joined(moving(a.moves)), joined(moving(b.moves))) &&
    machineWords(code) === machineWords(short) &&
    a.setups.length === b.setups.length &&
    a.setups.every((s, i) => JSON.stringify([s.shift, s.notes.map((x) => x.text)]) === JSON.stringify([b.setups[i].shift, b.setups[i].notes.map((x) => x.text)]));
  return same ? { code: short, shortened: true } : { code, shortened: false };
}

const PURE = new RegExp(`^N\\d+ G0([01])((?: [XYZ]${NUM})+)( F${NUM})?$`);

/**
 * Straight moves one after the other that go on along one line, as one line: "G00 Z2." then "G00 Z1." is "G00 Z1.",
 * "G01 Z0. F450." then "G01 Z-3." is "G01 Z-3. F450.". Feeds at one feed, exactly on one straight the same way;
 * rapids only along one axis the same way (a control may dog-leg a rapid in two axes). Only move lines right after
 * one another, never over another line (a tool change, a cycle, an M word, a comment). camProgram takes it through
 * shopStyle, which proves the moves the same.
 */
export function collinear(code: string): string {
  const out: string[] = [];
  let pos: (number | null)[] = [null, null, null];
  let feed: number | null = null;
  // The last line written when it is a move from a known point: its G, from and to, its F as written, where it is.
  let last: { g: string; a: number[]; b: number[]; f: string; at: number } | null = null;
  for (const raw of code.split('\n')) {
    const m = raw.match(PURE);
    const l = raw.replace(/^N\d+ /, '').replace(/\([^)]*\)/g, '');
    if (!m) {
      last = null;
      // Where the tool is is not known after these (machine positions, a shift, a tool change, a cycle).
      if (/(?<![A-Z])(G0*52|G0*53|G0*28|G0*30|M0*6|G8\d|G73)(?![0-9])/.test(l)) [pos, feed] = [[null, null, null], null];
      else
        for (const [k, v] of words(l))
          if (k === 'F') feed = num(v);
          else if ('XYZ'.includes(k)) pos['XYZ'.indexOf(k)] = num(v);
      out.push(raw);
      continue;
    }
    const g = m[1];
    const ws = words(m[2]);
    const a = [...pos];
    const b = [...pos];
    for (const [k, v] of ws) b['XYZ'.indexOf(k)] = num(v);
    const f = m[3] ? num(m[3].slice(2)) : null;
    const known = a.every((v) => v !== null) && b.every((v) => v !== null);
    pos = b;
    if (last && known && last.g === g && (f === null || f === feed)) {
      const [p, q, r] = [last.a, last.b, b as number[]];
      const way = along(p, q);
      if (g === '0' ? way !== 0 && way === along(q, r) : between(p, r, q)) {
        // The axes the joined move changes, as the later line (else the first) writes them.
        const text = [0, 1, 2]
          .filter((k) => Math.abs(r[k] - p[k]) > 1e-9)
          .map((k) => `${'XYZ'[k]}${ws.find(([w]) => w === 'XYZ'[k])?.[1] ?? out[last!.at].match(new RegExp(` ${'XYZ'[k]}(${NUM})`))![1]}`)
          .join(' ');
        out[last.at] = `N0 G0${g} ${text}${last.f}`;
        last.b = r;
        continue;
      }
    }
    if (f !== null) feed = f;
    out.push(raw);
    last = known ? { g, a: a as number[], b: b as number[], f: m[3] ?? '', at: out.length - 1 } : null;
  }
  let n = 0;
  return out.map((l) => (/^N\d+ /.test(l) ? `N${++n} ${l.replace(/^N\d+ /, '')}` : l)).join('\n');
}

/**
 * Feeds at one depth whose points all lie within STRAIGHT of one straight line, passed in order: one line (inside the
 * 0.012 mm the arcs may replace pieces by; the real part's two pieces 0.0086 mm off straight are one). Every point left out is measured from the
 * line written for it, never from a shorter one before, so the error never adds up. Feeds only, along X and Y, at one
 * feed; never over another line. A rapid, a ramp or a line with its own feed starts a new run.
 */
const STRAIGHT = 0.009;
export function straighter(code: string): string {
  const lines = code.split('\n');
  const out: string[] = [];
  const pos: (number | null)[] = [null, null, null];
  // The last X and Y as written (so a line kept says them as the program did).
  const tok: (string | null)[] = [null, null];
  // The run being joined: where it starts, the points passed (with their X and Y as written), the index of its first line.
  let run: { a: P; pts: { p: P; x: string; y: string; raw: string }[]; head: string; at: number } | null = null;
  const flush = () => {
    if (!run) return;
    const { a, pts, head } = run;
    const lines: string[] = [];
    let from = a;
    for (let i = 0; i < pts.length; ) {
      // The furthest point the line from `from` reaches with every point before it within STRAIGHT, in order.
      let e = i;
      for (let j = i + 1; j < pts.length; j++) {
        const [dx, dy] = [pts[j].p[0] - from[0], pts[j].p[1] - from[1]];
        const len = Math.hypot(dx, dy);
        if (len < 1e-9) break;
        let t0 = 0;
        let ok = true;
        for (let k = i; k < j && ok; k++) {
          const [qx, qy] = [pts[k].p[0] - from[0], pts[k].p[1] - from[1]];
          const t = (qx * dx + qy * dy) / len;
          ok = t > t0 + 1e-9 && t < len - 1e-9 && Math.abs(qx * dy - qy * dx) / len <= STRAIGHT;
          t0 = t;
        }
        if (!ok) break;
        e = j;
      }
      // A line joined to none is kept as written; a joined one says the axes it changes, the run's feed on its first.
      const to = pts[e];
      const axes = `${to.p[0] !== from[0] ? ` X${to.x}` : ''}${to.p[1] !== from[1] ? ` Y${to.y}` : ''}`;
      lines.push(e === i ? to.raw : `N0 G01${axes}${i ? '' : head}`);
      from = to.p;
      i = e + 1;
    }
    out.splice(run.at, out.length - run.at, ...lines);
    run = null;
  };
  for (const raw of lines) {
    const m = raw.match(PURE);
    const ws = m ? words(m[2]) : [];
    const plain = !!m && m[1] === '1' && ws.every(([k]) => k !== 'Z') && pos.every((v) => v !== null);
    if (!plain) {
      flush();
      const l = raw.replace(/^N\d+ /, '').replace(/\([^)]*\)/g, '');
      if (/(?<![A-Z])(G0*52|G0*53|G0*28|G0*30|M0*6|G8\d|G73)(?![0-9])/.test(l)) pos.fill(null);
      else
        for (const [k, v] of words(m ? m[2] : l))
          if ('XYZ'.includes(k)) {
            pos['XYZ'.indexOf(k)] = num(v);
            if (k !== 'Z') tok['XY'.indexOf(k)] = v;
          }
      out.push(raw);
      continue;
    }
    // A line with its own feed starts a run (its feed goes on its first line).
    if (m![3]) flush();
    const a: P = [pos[0]!, pos[1]!];
    for (const [k, v] of ws) {
      pos['XYZ'.indexOf(k)] = num(v);
      tok['XY'.indexOf(k)] = v;
    }
    run ??= { a, pts: [], head: m![3] ?? '', at: out.length };
    run.pts.push({ p: [pos[0]!, pos[1]!], x: tok[0]!, y: tok[1]!, raw });
    out.push(raw);
  }
  flush();
  let n = 0;
  return out.map((l) => (/^N\d+ /.test(l) ? `N${++n} ${l.replace(/^N\d+ /, '')}` : l)).join('\n');
}

/** How far a run's points may lie off the arc written for them (CAM AI's offsets and its 0.001 mm rounding). */
const ON_ARC = 0.003;
/**
 * How far the old straight pieces may stray from the arc. You (2026-11-30, A058): every circle a path follows as one arc;
 * a STEP model is faceted to 0.03 mm, so a hole's path is a polygon whose corners lie on the circle and whose sides stray
 * up to that: the arc is the hole as drawn. Was 0.012 (CAM AI's own offset tolerance), which left them as straight moves.
 */
const CHORD = 0.035;
type P = [number, number];
/** How many longer runs in a row may fail before the longest arc from a point is taken as found. */
const LOOK = 8;

/** The circle best through points i..j (least squares, Kasa), or null when they are nearly straight. */
function bestCircle(pts: P[], i: number, j: number): P | null {
  // Solve for D, E, F in x² + y² + Dx + Ey + F = 0 (about the first point, for precision).
  const [ox, oy] = pts[i];
  let [sxx, sxy, syy, sx, sy, n, sxz, syz, sz] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = i; k <= j; k++) {
    const [x, y] = [pts[k][0] - ox, pts[k][1] - oy];
    const z = x * x + y * y;
    [sxx, sxy, syy, sx, sy, n] = [sxx + x * x, sxy + x * y, syy + y * y, sx + x, sy + y, n + 1];
    [sxz, syz, sz] = [sxz + x * z, syz + y * z, sz + z];
  }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const v = [-sxz, -syz, -sz];
  const det = (A: number[][]) => A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  const d0 = det(M);
  if (Math.abs(d0) < 1e-12) return null;
  const col = (c: number) => M.map((row, r) => row.map((x, k) => (k === c ? v[r] : x)));
  const [D, E] = [det(col(0)) / d0, det(col(1)) / d0];
  return [ox - D / 2, oy - E / 2];
}

/** The arc through points i..j (centre, radius, clockwise), when they all lie on it in order; else null. */
function arcThrough(pts: P[], i: number, j: number): { c: P; r: number; cw: boolean } | null {
  const [a, m, b] = [pts[i], pts[Math.round((i + j) / 2)], pts[j]];
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
  if (Math.abs(d) < 1e-9) return null;
  const sq = (p: P) => p[0] * p[0] + p[1] * p[1];
  const three: P = [(sq(a) * (m[1] - b[1]) + sq(m) * (b[1] - a[1]) + sq(b) * (a[1] - m[1])) / d, (sq(a) * (b[0] - m[0]) + sq(m) * (a[0] - b[0]) + sq(b) * (m[0] - a[0])) / d];
  // The least-squares centre (cleaner I and J), else the one through the three points.
  return onArc(pts, i, j, bestCircle(pts, i, j)) ?? onArc(pts, i, j, three);
}

function onArc(pts: P[], i: number, j: number, c: P | null): { c: P; r: number; cw: boolean } | null {
  if (!c || !c.every(Number.isFinite)) return null;
  const [a, m, b] = [pts[i], pts[Math.round((i + j) / 2)], pts[j]];
  const r = (Math.hypot(a[0] - c[0], a[1] - c[1]) + Math.hypot(b[0] - c[0], b[1] - c[1])) / 2;
  if (r < 0.2 || r > 2000) return null;
  const cross = (m[0] - a[0]) * (b[1] - m[1]) - (m[1] - a[1]) * (b[0] - m[0]);
  const cw = cross < 0;
  let swept = 0;
  let prev = Math.atan2(a[1] - c[1], a[0] - c[0]);
  for (let k = i + 1; k <= j; k++) {
    const p = pts[k];
    if (Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r) > ON_ARC) return null;
    const L = Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]);
    if (L < 1e-6 || L > 2 * r || r - Math.sqrt(r * r - (L / 2) ** 2) > CHORD) return null;
    // Each point a little further round the same way (less than half a turn per piece).
    const ang = Math.atan2(p[1] - c[1], p[0] - c[0]);
    let step = ang - prev;
    while (step > Math.PI) step -= 2 * Math.PI;
    while (step < -Math.PI) step += 2 * Math.PI;
    if ((cw ? -step : step) <= 0) return null;
    swept += Math.abs(step);
    prev = ang;
  }
  return swept < (350 * Math.PI) / 180 ? { c, r, cw } : null;
}

const n3 = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return short(Number.isInteger(r) ? `${r}.` : String(r));
};

/** How far a straight piece strays from a circle (centre c, radius r): at its ends, or where it comes closest to the centre. */
function offCircle(p: P, q: P, c: P, r: number): number {
  const d = (x: number, y: number) => Math.hypot(x - c[0], y - c[1]);
  const v: P = [q[0] - p[0], q[1] - p[1]];
  const t = Math.max(0, Math.min(1, ((c[0] - p[0]) * v[0] + (c[1] - p[1]) * v[1]) / (v[0] * v[0] + v[1] * v[1] || 1)));
  return Math.max(Math.abs(d(p[0], p[1]) - r), Math.abs(d(q[0], q[1]) - r), r - d(p[0] + t * v[0], p[1] + t * v[1]));
}

/**
 * The arc for points i..j as the program writes it ("G03 X.. Y.. I.. J.."), I and J to 0.001 mm, or null:
 * the end must be as far from the centre as the start (the control checks it, 0.002 mm here), and every
 * old piece within CHORD of the arc at its start and at its end radius (a control may run either).
 */
function written(pts: P[], i: number, j: number): string | null {
  const arc = arcThrough(pts, i, j);
  if (!arc) return null;
  const [s, t] = [pts[i], pts[j]];
  const [I, J] = [Math.round((arc.c[0] - s[0]) * 1000) / 1000, Math.round((arc.c[1] - s[1]) * 1000) / 1000];
  const c: P = [s[0] + I, s[1] + J];
  const radii = [Math.hypot(s[0] - c[0], s[1] - c[1]), Math.hypot(t[0] - c[0], t[1] - c[1])];
  if (Math.abs(radii[1] - radii[0]) > 0.002) return null;
  for (let k = i; k < j; k++) for (const r of radii) if (offCircle(pts[k], pts[k + 1], c, r) > CHORD) return null;
  return `${arc.cw ? 'G02' : 'G03'} X${n3(t[0])} Y${n3(t[1])} I${n3(I)} J${n3(J)}`;
}

/**
 * Points i..j going once round one circle back to the start, as one whole circle ending where it starts
 * ("G02 X.. Y.. I.. J..", X and Y written: the shop's 1,622 of them in 89 programs), or null. Every point
 * within ON_ARC and every piece within CHORD of the circle as written, each point further round the same way.
 */
function wholeCircle(pts: P[], i: number, j: number): string | null {
  const s = pts[i];
  if (j - i < 4 || Math.hypot(pts[j][0] - s[0], pts[j][1] - s[1]) > 1e-6) return null;
  const best = bestCircle(pts, i, j - 1);
  if (!best) return null;
  const [I, J] = [Math.round((best[0] - s[0]) * 1000) / 1000, Math.round((best[1] - s[1]) * 1000) / 1000];
  const c: P = [s[0] + I, s[1] + J];
  const r = Math.hypot(I, J);
  if (r < 0.05 || r > 2000) return null;
  let [swept, dir, prev] = [0, 0, Math.atan2(s[1] - c[1], s[0] - c[0])];
  for (let k = i + 1; k <= j; k++) {
    const p = pts[k];
    if (Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r) > ON_ARC || offCircle(pts[k - 1], p, c, r) > CHORD) return null;
    const ang = Math.atan2(p[1] - c[1], p[0] - c[0]);
    let step = ang - prev;
    while (step > Math.PI) step -= 2 * Math.PI;
    while (step < -Math.PI) step += 2 * Math.PI;
    if (Math.abs(step) < 1e-9 || (dir && Math.sign(step) !== dir)) return null;
    dir = Math.sign(step);
    swept += Math.abs(step);
    prev = ang;
  }
  return Math.abs(swept - 2 * Math.PI) < 1e-3 ? `${dir < 0 ? 'G02' : 'G03'} X${n3(s[0])} Y${n3(s[1])} I${n3(I)} J${n3(J)}` : null;
}

/** How far a point's Z may lie off a helix through the run (CAM AI rounds Z to 0.001 mm). */
const ZTOL = 0.002;

/**
 * written(), and the run may go down (or up) as it goes round: Z straight in the angle turned (a helix, "G02 X.. Y.. Z..
 * I.. J.."), every point's Z within ZTOL of it. A run on one level is written as before, without Z.
 */
function written3(pts: P[], zs: number[], i: number, j: number): string | null {
  const w = written(pts, i, j);
  if (!w) return null;
  if (Number.isNaN(zs[i]) || zs.slice(i, j + 1).every((z) => Math.abs(z - zs[i]) < 1e-9)) return w;
  const [I, J] = [...w.matchAll(/[IJ](-?[\d.]+)/g)].map((m) => Number(m[1]));
  const c: P = [pts[i][0] + I, pts[i][1] + J];
  const turned = [0];
  let prev = Math.atan2(pts[i][1] - c[1], pts[i][0] - c[0]);
  for (let k = i + 1; k <= j; k++) {
    const a = Math.atan2(pts[k][1] - c[1], pts[k][0] - c[0]);
    let step = a - prev;
    while (step > Math.PI) step -= 2 * Math.PI;
    while (step < -Math.PI) step += 2 * Math.PI;
    turned.push(turned[turned.length - 1] + Math.abs(step));
    prev = a;
  }
  const all = turned[turned.length - 1];
  for (let k = i; k <= j; k++) if (Math.abs(zs[k] - (zs[i] + ((zs[j] - zs[i]) * turned[k - i]) / all)) > ZTOL) return null;
  return w.replace(/ I/, ` Z${n3(zs[j])} I`);
}

/**
 * Straight feed moves on one level that lie on a circle, as one arc: G02/G03 to the run's last point,
 * I and J from its first (the shop writes arcs this way, docs/knowledge: gcode.arcsIJ). At least three
 * pieces per arc, within ON_ARC of every point and CHORD of every piece. The program it gives must be
 * checked again (camProgram does: the simulation, against the model). `helix`: also runs that go down (or up)
 * as they go round, as one helix; camProgram takes it as a step of its own, checked again after the flat arcs.
 */
export function arcs(code: string, helix = false): string {
  const src = code.split('\n');
  const out: string[] = [];
  const pos: Record<string, number | null> = { X: null, Y: null, Z: null };
  const straight = new RegExp(`^N\\d+ G0?1((?: [XYZ]${NUM}){1,3})( F${NUM})?$`);
  const flatOk = (q: RegExpMatchArray | null) => q && /[XY]/.test(q[1]) && (!/Z/.test(q[1]) || (helix && pos.Z !== null));
  let i = 0;
  while (i < src.length) {
    const l = src[i];
    const m = l.match(straight);
    if (!flatOk(m) || pos.X === null || pos.Y === null) {
      for (const [k, v] of words(l.replace(/^N\d+ /, '').replace(/\([^)]*\)/g, ''))) if (k in pos) pos[k] = num(v);
      if (/(?<![A-Z])(G0*52|G0*53|G0*28|G0*30|M0*6)(?![0-9])/.test(l)) pos.X = pos.Y = pos.Z = null;
      out.push(l);
      i++;
      continue;
    }
    // The run: straight feed moves in X/Y (Z too), a feed on its first line at most.
    const pts: P[] = [[pos.X!, pos.Y!]];
    const zs: number[] = [pos.Z ?? NaN];
    const at: number[] = [];
    let j = i;
    let [x, y, z] = [pos.X!, pos.Y!, pos.Z ?? NaN];
    while (j < src.length) {
      const q = src[j].match(straight);
      if (!flatOk(q) || (j > i && q![2])) break;
      for (const [k, v] of words(q![1])) k === 'X' ? (x = num(v)) : k === 'Y' ? (y = num(v)) : (z = num(v));
      pts.push([x, y]);
      zs.push(z);
      at.push(j);
      j++;
    }
    const feed = m![2] ?? '';
    let k = 0;
    while (k < at.length) {
      // Once round a circle back to where it started, on one level: one whole circle.
      const back = pts.findIndex((p, e) => e > k + 3 && Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]) < 1e-6);
      const level = back > 0 && zs.slice(k, back + 1).every((v) => v === zs[k] || (Number.isNaN(v) && Number.isNaN(zs[k])));
      const whole = level ? wholeCircle(pts, k, back) : null;
      if (whole) {
        out.push(`N0 ${whole}${k === 0 ? feed : ''}`);
        k = back;
        continue;
      }
      // The longest run on one arc, cut back until the arc as written takes it. A few longer runs that fail on the way do
      // not stop it: a short run's circle can lean (the same curve cut the other way round was one arc, this way three).
      let last = -1;
      for (let e = k + 3, miss = 0; e < pts.length && e - k <= 2000 && miss < LOOK; e++) {
        if (arcThrough(pts, k, e)) [last, miss] = [e, 0];
        else miss++;
      }
      let arc: string | null = null;
      for (let e = last; e >= k + 3 && !arc; e--) {
        arc = written3(pts, zs, k, e);
        if (arc) {
          out.push(`N0 ${arc}${k === 0 ? feed : ''}`);
          k = e;
        }
      }
      if (arc) continue;
      // Not an arc: the line as written (it follows the same point as before).
      out.push(k === 0 ? src[at[k]] : src[at[k]].replace(new RegExp(` F${NUM}$`), ''));
      k++;
    }
    [pos.X, pos.Y, pos.Z] = [x, y, Number.isNaN(z) ? pos.Z : z];
    i = j;
  }
  let n = 0;
  return out.map((l) => (/^N\d+ /.test(l) ? `N${++n} ${l.replace(/^N\d+ /, '')}` : l)).join('\n');
}
