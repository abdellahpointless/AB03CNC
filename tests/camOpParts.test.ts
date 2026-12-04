import { describe, expect, it } from 'vitest';
import { editOpLines } from '../src/lib/cam/opEdit';
import { editParts, opParts, partsShown, unitsOf, withoutParts, type PartMove } from '../src/lib/cam/opParts';
import { camProgram, editProgram } from '../src/lib/cam/program';
import { parseToolpath, type Move } from '../src/lib/toolpath';
import { heightPart, plateWithHoles } from './heightPart';

/*
 * One toolpath of an operation deleted by hand (2026-12-03): the lines that stay must mean exactly what they meant.
 * Proved here with the app's own reader (parseToolpath, what the check and the view use) and a few regexes of this
 * file's own, never with the module's reader.
 */

const SPEEDS = { rapid: 30_000, toolChange: 5 };
const read = (lines: string[]) => parseToolpath(lines.join('\n'), SPEEDS).moves;
const code = (l: string) => l.replace(/\([^)]*\)/g, '');

/** The feed in force on each line (the last F written up to it), by this file's own reading. */
function feeds(lines: string[]): number[] {
  let f = NaN;
  return lines.map((l) => (f = Number(code(l).match(/F(-?[\d.]+)/)?.[1] ?? f)));
}
/** The clearance height: the highest Z a G00 line writes. */
const clearOf = (lines: string[]) => Math.max(...lines.flatMap((l) => (/\bG0?0\b/.test(code(l)) ? [...code(l).matchAll(/Z(-?[\d.]+)/g)].map((m) => Number(m[1])) : [])));

/** The drilling cycle in force on each line (G98/G99, G8x, Z, R, Q as last written since it began; '' outside one), by this file's own reading. */
function cycles(lines: string[]): string[] {
  let [ret, g, on] = ['', '', false];
  const w: Record<string, string> = {};
  return lines.map((l) => {
    const c = code(l);
    ret = c.match(/G9[89]/)?.[0] ?? ret;
    if (/G80/.test(c)) on = false;
    const start = c.match(/G(?:8[1-9]|73)/)?.[0];
    if (start) [g, on] = [start, true];
    if (!on) return '';
    for (const k of 'ZRQ') w[k] = c.match(new RegExp(`${k}(-?[\\d.]+)`))?.[1] ?? w[k];
    return `${ret} ${g} Z${Number(w.Z)} R${Number(w.R)} Q${g === 'G81' ? '' : Number(w.Q)}`;
  });
}

type Cut = { kind: Move['kind']; points: number[][]; depth?: number; feed: number; cycle: string; line: number };
/** Every cut (feed move or hole) the reader finds, with the feed it runs at and, for a hole, its cycle's words. */
function cuts(lines: string[]): Cut[] {
  const [f, c] = [feeds(lines), cycles(lines)];
  return read(lines)
    .filter((m) => m.kind !== 'rapid')
    .map((m) => ({ kind: m.kind, points: m.points, depth: m.depth, feed: f[m.line], cycle: m.kind === 'drill' ? c[m.line] : '', line: m.line }));
}
const shape = (c: Cut) => JSON.stringify([c.kind, c.points, c.depth ?? null, c.feed, c.cycle]);
/** The rapids as straight pieces [a, b]. */
const pieces = (moves: Move[]) => moves.filter((m) => m.kind === 'rapid').flatMap((m) => m.points.slice(1).map((p, i) => [m.points[i], p]));
const rapidPieces = (lines: string[]) => pieces(read(lines));

/**
 * The four properties, for these parts off: (a) every cut of the kept parts still there, identical (points, depth,
 * feed), in order, and nothing else cut; (b) none of the removed parts' cuts left; (c) every cut has a feed and none
 * became a rapid (a); (d) no rapid under the clearance height except one the program had, or straight down (or up)
 * over a place where it went straight down before. And what is never removed stays.
 */
function proves(lines: string[], d: number, off: number[]): string[] {
  const parts = opParts(lines, d);
  const gone = new Set(off.flatMap((i) => parts[i].lines));
  const out = withoutParts(lines, d, off);
  const [was, now] = [cuts(lines), cuts(out)];
  const kept = was.filter((c) => !gone.has(c.line));
  // (a)
  expect(now.map(shape)).toEqual(kept.map(shape));
  // (b)
  const left = new Set(now.map(shape));
  const keptShapes = new Set(kept.map(shape));
  for (const c of was) if (gone.has(c.line) && !keptShapes.has(shape(c))) expect(left.has(shape(c))).toBe(false);
  // The removed parts did cut something.
  expect(was.length).toBeGreaterThan(kept.length);
  // (c)
  for (const c of now) expect(c.feed).toBeGreaterThan(0);
  for (const m of read(out)) if (m.kind === 'feed' && m.length > 0) expect(m.seconds).toBeGreaterThan(0);
  // (d)
  const clear = clearOf(lines);
  const before = rapidPieces(lines);
  const had = new Set(before.map((s) => JSON.stringify(s)));
  const drops = before.filter(([a, b]) => a[0] === b[0] && a[1] === b[1]);
  // A kept hole's own axis, from its depth up, is such a place too (the cycle goes down it, and back up it).
  const holes = now.filter((c) => c.kind === 'drill').map((c) => [c.points[0][0], c.points[0][1], c.depth!]);
  for (const s of rapidPieces(out)) {
    const [a, b] = s;
    if (Math.min(a[2], b[2]) >= clear - 1e-9 || had.has(JSON.stringify(s))) continue;
    const [lo, hi] = [Math.min(a[2], b[2]), Math.min(Math.max(a[2], b[2]), clear)];
    const there = (p: number[], q: number[]) => p[0] === a[0] && p[1] === a[1] && Math.min(p[2], q[2]) <= lo + 1e-9 && Math.max(p[2], q[2]) >= hi - 1e-9;
    const over = a[0] === b[0] && a[1] === b[1] && (drops.some(([p, q]) => there(p, q)) || holes.some((h) => there(h, [h[0], h[1], clear])));
    expect(over, `a rapid under the clearance height that was not there: ${JSON.stringify(s)}`).toBe(true);
  }
  // Never removed: line 0, comments, the spindle, the coolant, stops, the last retract.
  expect(out[0]).toBe(lines[0]);
  for (const l of lines) if (l.startsWith('(') || /[SM]\d/.test(code(l))) expect(out).toContain(l);
  const last = [...lines].reverse().find((l) => /^G00 Z/.test(l));
  if (last && !lines.some((l) => /G8[1-9]|G73/.test(l))) expect(out.filter((l) => /^G00 Z/.test(l)).pop()).toBe(last);
  return out;
}
/** Every part alone, and every pair, taken out and proved. */
function provesAll(lines: string[], d: number) {
  const n = opParts(lines, d).length;
  for (let i = 0; i < n && n > 1; i++) {
    proves(lines, d, [i]);
    for (let j = i + 1; j < n && n > 2; j++) proves(lines, d, [i, j]);
  }
  return n;
}

// Two pockets 40 mm apart, each cut on two levels, as the planner writes them (clearance Z2).
const pocket = (x: number, z0: number, first: boolean) => [
  `G00 X${x}. Y-3.`,
  `G00 Z${z0 + 1}.`,
  `G01 Z${z0}. F1000.`,
  `G01 X${x}. Y3. Z${z0 - 1.5} F1000.`,
  `G01 X${x - 5}. Y3. Z${z0 - 3}.`,
  `G01 X${x - 6}. Y3.${first ? ' F2000.' : ' F2000.'}`,
  `G01 X${x - 6}. Y-3.`,
  `G01 X${x}. Y-3.`,
  `G01 X${x}. Y3.`,
  'G00 Z2.',
];
const TWO = ['G00 G90 X-17. Y-3. S12000 M03', 'G00 Z2.', 'G00 Z2.', ...pocket(-17, 0, true), ...pocket(-17, -3, false), ...pocket(23, 0, false), ...pocket(23, -3, false)];

describe('an operation in parts: trips from the clearance height and back, those that cut the same region together', () => {
  it('two pockets far apart, each on two levels, are two parts numbered in the order they are cut', () => {
    const parts = opParts(TWO, 8);
    expect(parts.map((p) => p.index)).toEqual([0, 1]);
    // The first part owns its rapids across and its two trips; the second everything but the operation's last retract.
    expect(parts[0].lines).toEqual(Array.from({ length: 21 }, (_, i) => i + 2));
    expect(parts[1].lines).toEqual(Array.from({ length: 19 }, (_, i) => i + 23));
    expect(parts[0].box).toEqual([-23, -3, -17, 3]);
    expect(parts[1].box).toEqual([17, -3, 23, 3]);
    expect(parts[0].z).toEqual([-6, 1]);
    // Its feed segments, for drawing: six numbers each, all inside its box.
    expect(parts[1].segments.length % 6).toBe(0);
    expect(parts[1].segments.length).toBeGreaterThan(0);
    for (let i = 0; i < parts[1].segments.length; i += 3) expect(parts[1].segments[i]).toBeGreaterThanOrEqual(17);
    // The same lines, the same parts.
    expect(opParts([...TWO], 8)).toEqual(parts);
  });

  it('takes one pocket out and leaves the other exactly as it was', () => {
    expect(proves(TWO, 8, [0])).toEqual([TWO[0], TWO[1], ...TWO.slice(23)]);
    expect(proves(TWO, 8, [1])).toEqual([...TWO.slice(0, 23), TWO[42]]);
    // None off: the very same lines. Every part off: no operation left (the caller drops it, as when it is deleted).
    expect(withoutParts(TWO, 8, [])).toBe(TWO);
    expect(withoutParts(TWO, 8, [0, 1])).toEqual([]);
    expect(() => withoutParts(TWO, 8, [2])).toThrow(RangeError);
    expect(() => withoutParts(TWO, 8, [0.5])).toThrow(RangeError);
    expect(() => withoutParts(TWO, 8, [-1])).toThrow(RangeError);
  });

  it('keeps trips within one tool diameter of each other together, whatever their order', () => {
    // A1 B1 A2 B2: the levels of two regions cut in turn.
    const turn = ['G00 G90 X-17. Y-3. S12000 M03', 'G00 Z2.', ...pocket(-17, 0, true), ...pocket(23, 0, false), ...pocket(-17, -3, false), ...pocket(23, -3, false)];
    const parts = opParts(turn, 8);
    expect(parts.length).toBe(2);
    expect(parts[0].box[2]).toBe(-17);
    expect(parts[0].lines).toEqual([...Array.from({ length: 10 }, (_, i) => i + 2), ...Array.from({ length: 10 }, (_, i) => i + 22)]);
    provesAll(turn, 8);
    // The same two regions with a tool as wide as the gap between their cuts (34 mm): one part.
    expect(opParts(turn, 34).length).toBe(1);
    expect(opParts(turn, 33.9).length).toBe(2);
  });

  it('tells an inside toolpath from the outside one round it (the owner’s example), a 3 mm wall between them', () => {
    // A Ø10 round the outside of a 40 x 30 boss (its centre 5 mm out), and inside its 28 x 18 pocket (5 mm in): 13 mm apart.
    const ring = (x0: number, y0: number, x1: number, y1: number) => [`G00 X${x0}. Y${y0}.`, 'G00 Z1.', 'G01 Z-4. F300.', `G01 X${x1}. Y${y0}. F900.`, `G01 X${x1}. Y${y1}.`, `G01 X${x0}. Y${y1}.`, `G01 X${x0}. Y${y0}.`, 'G00 Z5.'];
    const lines = ['G00 G90 X-5. Y-5. S6000 M03', 'G00 Z5.', ...ring(-5, -5, 45, 35), ...ring(8, 8, 32, 22)];
    const parts = opParts(lines, 10);
    expect(parts.length).toBe(2);
    // The inside one's box lies inside the outside one's: a box alone would not tell them apart.
    expect(parts[0].box).toEqual([-5, -5, 45, 35]);
    expect(parts[1].box).toEqual([8, 8, 32, 22]);
    const out = proves(lines, 10, [0]);
    expect(out).toEqual([lines[0], lines[1], ...lines.slice(10)]);
    proves(lines, 10, [1]);
    // A Ø13 reaches from one to the other: they are one toolpath then.
    expect(opParts(lines, 13).length).toBe(1);
  });
});

describe('the way in before the first cut', () => {
  it('a first rapid down under the clearance height (a face mill’s) goes with the first trip, never left to run across low', () => {
    // Clearance Z4 (the retracts); the operation starts straight down to Z2 over its first pass.
    const lines = ['G00 G90 X-63. Y-6. S8000 M03', 'G00 Z2.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.', 'G00 X-63. Y100.', 'G00 Z2.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.', 'G00 X-63. Y-6.'];
    const parts = opParts(lines, 40);
    expect(parts.map((p) => p.lines)).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
    expect(proves(lines, 40, [0])).toEqual([lines[0], ...lines.slice(5)]);
    expect(proves(lines, 40, [1])).toEqual([...lines.slice(0, 5), lines[9], lines[10]]);
    // On line 0 itself (the post reads that line): not split.
    expect(opParts(['G00 G90 X-63. Y-6. Z2. S8000 M03', ...lines.slice(2)], 40).length).toBe(1);
    // A trip that cuts straight from the clearance height (no rapid down first), or comes down aslant by rapid: the
    // tool, never brought to that height by the lines that stay, is put there first, from above.
    const cut = [lines[0], 'G00 Z2.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.', 'G00 X-63. Y100.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.'];
    expect(proves(cut, 40, [0])).toEqual([lines[0], 'G00 X-63. Y100.', 'G00 Z4.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.']);
    const aslant = [lines[0], 'G00 Z2.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.', 'G00 X-63. Y100. Z2.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.'];
    expect(proves(aslant, 40, [0])).toEqual([lines[0], 'G00 X63. Y-6.', 'G00 Z4.', 'G00 X-63. Y100. Z2.', 'G01 Z0. F1500.', 'G01 X63. F3000.', 'G00 Z4.']);
  });
});

describe('modal traps: what a kept line had from a removed one is written on it', () => {
  it('F only on the first trip: the kept trip gets its feeds, the plunge’s and the cut’s', () => {
    const lines = ['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G00 X0. Y0.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X10. F900.', 'G00 Z5.', 'G00 X50. Y0.', 'G00 Z1.', 'G01 Z-2.', 'G01 X60.', 'G01 Y10.', 'G00 Z5.'];
    expect(opParts(lines, 6).length).toBe(2);
    const out = proves(lines, 6, [0]);
    // The feed it ran at, on the first line that cuts (F900 was in force for all of it, the trip before having set it).
    expect(out).toEqual(['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G00 X50. Y0.', 'G00 Z1.', 'G01 Z-2. F900.', 'G01 X60.', 'G01 Y10.', 'G00 Z5.']);
    proves(lines, 6, [1]);
  });

  it('a rapid written without its G00 never becomes a feed move (G01 left in force by a line that stays)', () => {
    // "G01 F500." stays (it moves nothing); the first trip's retract, which set G00 for the next trip's lines, goes.
    const lines = ['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G01 F500.', 'G00 X0. Y0.', 'Z1.', 'G01 Z-2.', 'X10.', 'G00 Z5.', 'X50. Y0.', 'Z1.', 'G01 Z-2.', 'X60.', 'G00 Z5.'];
    expect(opParts(lines, 6).length).toBe(2);
    const out = proves(lines, 6, [0]);
    expect(out).toEqual(['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G01 F500.', 'G00 X50. Y0.', 'Z1.', 'G01 Z-2.', 'X60.', 'G00 Z5.']);
    // The reader agrees: across and down at rapid, then the cut.
    expect(read(out).map((m) => m.kind)).toEqual(['rapid', 'rapid', 'feed', 'feed', 'rapid']);
    proves(lines, 6, [1]);
  });

  it('an arc as the first kept cut: its G03, its centre and the feed it had', () => {
    // A helix down as each pocket's entry; the feed written on the first only.
    const lines = ['G00 G90 X5. Y0. S3000 M03', 'G00 Z5.', 'G00 X5. Y0.', 'G00 Z0.5', 'G03 X5. Y0. Z-2. I-5. J0. F250.', 'G03 X5. Y0. I-5. J0.', 'G00 Z5.', 'G00 X55. Y0.', 'G00 Z0.5', 'G03 X55. Y0. Z-2. I-5. J0.', 'G02 X45. Y0. I-5. J0.', 'G00 Z5.'];
    expect(opParts(lines, 6).length).toBe(2);
    const out = proves(lines, 6, [0]);
    expect(out[4]).toBe('G03 X55. Y0. Z-2. I-5. J0. F250.');
    expect(out[5]).toBe('G02 X45. Y0. I-5. J0.');
    // The arcs' own points are inside the part's box (the circle, not only its ends).
    opParts(lines, 6)[1].box.forEach((v, k) => expect(v).toBeCloseTo([45, -5, 55, 5][k], 2));
    proves(lines, 6, [1]);
  });

  it('X or Y left out because the removed trip ended there: written, at the clearance height, before going down', () => {
    // The second trip starts at Y10, where the first ended: "G00 X50." alone.
    const lines = ['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G00 X0. Y0.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 Y10.', 'G00 Z5.', 'G00 X50.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 Y0.', 'G00 Z5.'];
    const out = proves(lines, 6, [0]);
    expect(out).toEqual(['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G00 X50. Y10.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 Y0.', 'G00 Z5.']);
    // A trip that goes straight down where the one before it came up (no rapid across of its own; that one went there
    // low, by rapid, 20 mm from its cut): the rapid across is written for it, at the clearance height.
    const down = ['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G00 X0. Y0.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 Y3.', 'G00 Z5.', 'G00 X50. Y0.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X60.', 'G00 Z1.', 'G00 X80.', 'G00 Z5.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X110.', 'G00 Z5.'];
    expect(opParts(down, 6).length).toBe(3);
    const less = proves(down, 6, [1]);
    expect(less).toEqual([...down.slice(0, 7), 'G00 X80. Y0.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X110.', 'G00 Z5.']);
    provesAll(down, 6);
    // Where a trip starts on the cut of the one before it, the two are one toolpath (never one without the other).
    expect(opParts([...down.slice(0, 11), 'G00 Z5.', ...down.slice(14)], 6).length).toBe(2);
  });
});

// A drill's holes as the planner writes them: back to the R plane (G99) where the way on is clear, the last G98.
const DRILL = [
  'G00 G90 X-20. Y-10. S7600 M03',
  'G00 Z2.',
  '(HOLE 1 AT -20./-10.: CHIP BREAKING PECKS)',
  '(HOLE 2 AT -20./10.: CHIP BREAKING PECKS)',
  '(HOLE 3 AT 0./-10.: CHIP BREAKING PECKS)',
  '(HOLE 4 AT 20./-10.: CHIP BREAKING PECKS)',
  'G99 G73 X-20. Y-10. Z-12. R0.5 Q5. F480.',
  'G99 G73 X-20. Y10. Z-12. R0.5 Q5. F480.',
  'G99 G73 X0. Y-10. Z-12. R0.5 Q5. F480.',
  'G98 G73 X20. Y-10. Z-12. R0.5 Q5. F480.',
  'G80',
];

describe('a drilling operation: every hole its own part', () => {
  it('lists the holes in the order they are drilled, each owning its line', () => {
    const parts = opParts(DRILL, 5);
    expect(parts.map((p) => p.lines)).toEqual([[6], [7], [8], [9]]);
    expect(parts[2].box).toEqual([0, -10, 0, -10]);
    expect(parts[2].z).toEqual([-12, 0.5]);
    expect(parts[2].segments).toEqual([0, -10, 0.5, 0, -10, -12]);
  });

  it('a hole out of a chain at the R plane: up to the clearance height before the next one, never across at R (the way was proved only to the hole that is gone)', () => {
    const out = proves(DRILL, 5, [1]);
    expect(out).toEqual([...DRILL.slice(0, 7), 'G80', 'G00 Z2.', ...DRILL.slice(8)]);
    // Across to the third hole at Z2, not at R0.5.
    const across = read(out).filter((m) => m.kind === 'rapid' && m.points[0][0] === -20 && m.points[1][0] === 0);
    expect(across.length).toBe(1);
    expect(across[0].points[0][2]).toBe(2);
    provesAll(DRILL, 5);
  });

  it('the first hole of a cycle out: the cycle stays on the next (its G8x, R, Z, Q, F), from the clearance height', () => {
    const out = proves(DRILL, 5, [0]);
    expect(out).toEqual([...DRILL.slice(0, 6), ...DRILL.slice(7)]);
    // The centre drill's short lines: the cycle's words only on its first hole.
    const spot = ['G00 G90 X20. Y10. S6500 M03', 'G00 Z2.', 'G98 G81 X20. Y10. Z-0.92 R0.5 F300.', 'X0. Y10. Z-0.92 R0.5', 'X-20. Y10.', 'G80'];
    expect(opParts(spot, 2.3).length).toBe(3);
    expect(proves(spot, 2.3, [0])).toEqual(['G00 G90 X20. Y10. S6500 M03', 'G00 Z2.', 'G98 G81 X0. Y10. Z-0.92 R0.5 F300.', 'X-20. Y10.', 'G80']);
    expect(proves(spot, 2.3, [1])).toEqual(['G00 G90 X20. Y10. S6500 M03', 'G00 Z2.', 'G98 G81 X20. Y10. Z-0.92 R0.5 F300.', 'X-20. Y10.', 'G80']);
    expect(proves(spot, 2.3, [0, 1])).toEqual(['G00 G90 X20. Y10. S6500 M03', 'G00 Z2.', 'G98 G81 X-20. Y10. Z-0.92 R0.5 F300.', 'G80']);
    provesAll(spot, 2.3);
  });

  it('every hole of a cycle out: the cycle goes with its G80; the planner’s way up before a G98 hole stays safe', () => {
    // Two cycles of two depths; and a G98 hole after G99 ones, with the planner's G80, across, up before it.
    const two = ['G00 G90 X0. Y0. S5000 M03', 'G00 Z3.', 'G98 G81 X0. Y0. Z-2. R1. F200.', 'X10. Y0.', 'G80', 'G98 G83 X20. Y0. Z-9. R1. Q3. F150.', 'X30. Y0.', 'G80'];
    expect(proves(two, 4, [0, 1])).toEqual(['G00 G90 X0. Y0. S5000 M03', 'G00 Z3.', 'G98 G83 X20. Y0. Z-9. R1. Q3. F150.', 'X30. Y0.', 'G80']);
    expect(proves(two, 4, [2, 3])).toEqual(['G00 G90 X0. Y0. S5000 M03', 'G00 Z3.', 'G98 G81 X0. Y0. Z-2. R1. F200.', 'X10. Y0.', 'G80']);
    provesAll(two, 4);
    const up = ['G00 G90 X0. Y0. S5000 M03', 'G00 Z3.', 'G99 G81 X0. Y0. Z-2. R1. F200.', 'G99 G81 X10. Y0. Z-2. R1. F200.', 'G80', 'G00 X20. Y0.', 'G00 Z3.', 'G98 G81 X20. Y0. Z-2. R1. F200.', 'G99 G81 X30. Y0. Z-2. R1. F200.', 'G98 G81 X40. Y0. Z-2. R1. F200.', 'G80'];
    expect(opParts(up, 4).map((p) => p.lines)).toEqual([[2], [3], [5, 7], [8], [9]]);
    // The second hole out: the first is left at its R plane, and the rapid across to the third would run there.
    const out = proves(up, 4, [1]);
    expect(out).toEqual([up[0], up[1], up[2], 'G80', 'G00 Z3.', 'G00 X20. Y0.', 'G00 Z3.', ...up.slice(7)]);
    provesAll(up, 4);
    // All of them: no operation left.
    expect(withoutParts(DRILL, 5, [3, 2, 1, 0])).toEqual([]);
  });
});

describe('not split where it is not certain: one part, which owns nothing (no toolpath is offered)', () => {
  const one = (lines: string[], d = 6) => {
    const parts = opParts(lines, d);
    expect(parts.length).toBe(1);
    expect(parts[0].lines).toEqual([]);
  };
  const ok = ['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G00 X0. Y0.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X10.', 'G00 Z5.', 'G00 X50. Y0.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X60.', 'G00 Z5.'];
  const withLine = (at: number, line: string) => [...ok.slice(0, at), line, ...ok.slice(at)];
  it('splits the plain operation these are made from', () => {
    expect(opParts(ok, 6).length).toBe(2);
    provesAll(ok, 6);
  });
  it('a tool change, a length offset, a machine position, a shift: never inside an operation’s lines', () => {
    for (const l of ['T5 M6', 'G00 G43 H05 Z50.', 'G53 Z0.', 'G28 Z0.', 'G00 G53 Z0.', 'G52 X0. Y0. Z0.', 'G54']) one(withLine(7, l));
  });
  it('words it does not read for certain: incremental moves, cutter compensation, a dwell, an arc by its radius, K, a line number, a subprogram', () => {
    for (const l of ['G91', 'G41 D5', 'G04 P500', 'G02 X5. Y5. R5.', 'G03 X5. Y5. I1. K1.', 'N10 G00 Z5.', 'M98 P100', 'G01 X1. Y1. A90.', 'g01 x1.', 'G01 X1. X2.']) one(withLine(7, l));
    // Left over on a line: not read.
    one(withLine(7, 'G00 Z5. /'));
    one(withLine(7, 'G00 Z5. (A NOTE (IN A NOTE))'));
  });
  it('a trip that never comes back to the clearance height, a cut at it, a retract by feed, no rapid Z at all', () => {
    one([...ok.slice(0, 11)]);
    one(withLine(7, 'G01 X20. F300.'));
    one([...ok.slice(0, 6), 'G01 Z5.', ...ok.slice(7)]);
    one(['G00 G90 X0. Y0. S3000 M03', 'G01 Z-2. F300.', 'G01 X10.']);
    // A cut before the tool's place is known, a feed move with no feed, a cut with G00 left out after a cycle's G80.
    one(['G00 G90 X0. Y0. S3000 M03', 'G01 Z-2. F300.', 'G00 Z5.', ...ok.slice(7)]);
    one(ok.map((l) => l.replace(' F300.', '')));
    one(['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G98 G81 X0. Y0. Z-2. R1. F200.', 'G80', 'X5. Y5.', 'G00 Z5.']);
  });
  it('the spindle, the coolant or a stop inside a trip; drilling and milling in one operation; a cycle without its words', () => {
    one(withLine(5, 'M09'));
    one(withLine(5, 'M0 (CHECK)'));
    one(withLine(5, 'S4000'));
    one([...ok.slice(0, 11), 'G00 Z5.', 'G98 G81 X70. Y0. Z-2. R1. F200.', 'G80']);
    for (const l of ['G81 X0. Y0. Z-2. R1. F200.', 'G98 G81 X0. Y0. Z-2. F200.', 'G98 G83 X0. Y0. Z-9. R1. F200.', 'G98 G81 X0. Y0. Z-2. R1.', 'G98 G76 X0. Y0. Z-2. R1. Q1. F200.']) one(['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', l, 'X10. Y0.', 'G80'], 4);
    // In a cycle: a line with no X or Y, a motion word with no G80 before it.
    one(['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G98 G81 X0. Y0. Z-2. R1. F200.', 'Z-3.', 'X10. Y0.', 'G80'], 4);
    one(['G00 G90 X0. Y0. S3000 M03', 'G00 Z5.', 'G98 G81 X0. Y0. Z-2. R1. F200.', 'G00 X10. Y0.', 'G98 G81 X10. Y0. Z-2. R1. F200.', 'G80'], 4);
  });
  it('an engraving that lifts only 1 mm between its strokes is one part, as it never goes back to the clearance height between them', () => {
    const strokes = ['G00 G90 X0. Y0. S20000 M03', 'G00 Z5.', 'G00 X0. Y0.', 'G00 Z1.', 'G01 Z-0.2 F100.', 'G01 X5. Y0. F400.', 'G00 Z1.', 'G00 X30. Y0.', 'G00 Z1.', 'G01 Z-0.2 F100.', 'G01 X35. Y0. F400.', 'G00 Z1.', 'G00 Z5.'];
    const parts = opParts(strokes, 0.4);
    expect(parts.length).toBe(1);
    // All of it off is the operation deleted.
    expect(withoutParts(strokes, 0.4, [0])).toEqual([]);
    // No tool diameter to tell two toolpaths apart by: one part.
    one(ok, 0);
  });
  it('keeps a spindle, coolant or stop line that stands between two trips, and every comment', () => {
    const lines = [...ok.slice(0, 7), 'M0 (CHECK THE FIRST)', '(SECOND)', ...ok.slice(7)];
    expect(opParts(lines, 6).length).toBe(2);
    expect(proves(lines, 6, [0])).toEqual([ok[0], ok[1], 'M0 (CHECK THE FIRST)', '(SECOND)', ...ok.slice(7)]);
    expect(proves(lines, 6, [1])).toEqual([...ok.slice(0, 7), 'M0 (CHECK THE FIRST)', '(SECOND)', 'G00 Z5.']);
  });
});

/** The same numbers every run (mulberry32). */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const n1 = (v: number) => (Number.isInteger(v) ? `${v}.` : String(Math.round(v * 1000) / 1000));

describe('many operations written many ways (the same every run): every part and every pair of parts taken out and proved', () => {
  it('milling: regions far apart cut on one to three levels, in turn or one after the other, words left out wherever G-code lets them be', () => {
    const r = rng(20261203);
    const pick = (n: number) => Math.floor(r() * n);
    let split = 0;
    for (let run = 0; run < 150; run++) {
      const d = 4 + pick(9);
      const clear = 2 + pick(4);
      // What may be left out: G00 after a G00, G01 after a G01, an axis that does not change, the feed when it is the same.
      const [g0, g1, axes, fOnce, arcs, notes, lowIn, oneFeed, pre] = [r() < 0.5, r() < 0.5, r() < 0.5, r() < 0.5, r() < 0.4, r() < 0.3, r() < 0.3, r() < 0.4, r() < 0.3];
      // One feed for the way down and the cut (written once, with fOnce), or the usual two.
      const [down, along] = oneFeed ? ['600.', '600.'] : ['300.', '900.'];
      // Each region's cuts more than a tool diameter from the one before it.
      let at = 0;
      const regions = Array.from({ length: 2 + pick(3) }, () => {
        const g = { x: at, y: [0, 0, 20][pick(3)], w: 4 + pick(10), h: 4 + pick(10), levels: 1 + pick(3) };
        at += g.w + d + 3 + pick(30);
        return g;
      });
      const trips = regions.flatMap((g, k) => Array.from({ length: g.levels }, (_, lv) => ({ g, k, lv })));
      if (r() < 0.5) trips.sort((a, b) => a.lv - b.lv || a.k - b.k);
      const lines = [`G00 G90 X${n1(regions[0].x)} Y${n1(regions[0].y)} S6000 M03`];
      let [mode, f, x, y] = [0, '', regions[0].x, regions[0].y];
      const go = (g: number, to: { x?: number; y?: number; z?: number; i?: number; j?: number }, feed = '') => {
        const w: string[] = [];
        if (g !== mode || !(g === 0 ? g0 : g === 1 ? g1 : false)) w.push(`G0${g}`);
        if (to.x !== undefined && (!axes || g > 1 || to.x !== x)) w.push(`X${n1(to.x)}`);
        if (to.y !== undefined && (!axes || g > 1 || to.y !== y)) w.push(`Y${n1(to.y)}`);
        if (to.z !== undefined) w.push(`Z${n1(to.z)}`);
        if (to.i !== undefined) w.push(`I${n1(to.i)}`, `J${n1(to.j ?? 0)}`);
        if (feed && !(fOnce && f === feed)) w.push(`F${feed}`);
        if (feed) f = feed;
        // A move that would write nothing (to where the tool is, every word left out) is not written.
        if (!w.some((t) => /^[XYZ]/.test(t))) return;
        [mode, x, y] = [g, to.x ?? x, to.y ?? y];
        lines.push(w.join(' '));
      };
      if (!lowIn) go(0, { z: clear });
      // G01 and a feed left in force by a line that moves nothing (and stays whatever goes).
      if (pre) {
        lines.push('G01 F600.');
        [mode, f] = [1, '600.'];
      }
      trips.forEach(({ g, lv }, n) => {
        if (notes && r() < 0.5) lines.push(`(REGION AT ${n1(g.x)})`);
        go(0, { x: g.x, y: g.y });
        const z = -1.5 * (lv + 1);
        if (r() < 0.6) go(0, { z: z + 2 });
        if (arcs && r() < 0.5) {
          // A helix down round the region's first corner, then on from there.
          go(1, { z: z + 1.5 }, down);
          go(3, { x: g.x, y: g.y, z, i: -1, j: 0 }, down);
        } else go(1, { z }, down);
        go(1, { x: g.x + g.w, y: g.y }, along);
        go(1, { x: g.x + g.w, y: g.y + g.h }, along);
        if (arcs) go(2, { x: g.x + g.w - 2, y: g.y + g.h + 2, i: 0, j: 2 }, along);
        go(1, { x: g.x, y: g.y + g.h }, along);
        if (r() < 0.7) go(1, { x: g.x, y: g.y }, along);
        go(0, { z: clear });
        if (notes && n === 0 && r() < 0.5) lines.push('M0 (CHECK)');
      });
      const parts = provesAll(lines, d);
      expect(parts === regions.length || parts === 1, lines.join('\n')).toBe(true);
      if (parts > 1) split++;
    }
    // Nearly all of them are split (one that starts low on line 0's own place is not): the proof above is not empty.
    expect(split).toBeGreaterThan(120);
  });

  it('drilling: G98 and G99 holes, cycles written whole or by their first hole only, the planner’s way up before a G98 hole', () => {
    const r = rng(4012);
    const pick = (n: number) => Math.floor(r() * n);
    for (let run = 0; run < 200; run++) {
      const clear = 2 + pick(3);
      const whole = r() < 0.6;
      const holes = Array.from({ length: 2 + pick(6) }, () => ({ x: pick(13) * 5 - 30, y: pick(9) * 5 - 20 }));
      const lines = [`G00 G90 X${n1(holes[0].x)} Y${n1(holes[0].y)} S5000 M03`, `G00 Z${n1(clear)}`];
      let [open, before, cyc] = [false, 'G98', ''];
      holes.forEach((h, k) => {
        if (r() < 0.2) lines.push(`(HOLE ${k + 1})`);
        // Another cycle (deeper, pecked) now and then; G99 only where a next hole follows, as the planner writes.
        const next = r() < 0.25 || !cyc ? [`G81 Z${n1(-2 - pick(3))} R${n1(0.5 + pick(2) / 2)}`, `G83 Z${n1(-9 - pick(4))} R1. Q${n1(2 + pick(3))}`, `G73 Z-12. R0.5 Q5.`][pick(3)] : cyc;
        const ret = k < holes.length - 1 && r() < 0.6 ? 'G99' : 'G98';
        if (ret === 'G98' && before === 'G99' && open && r() < 0.7) {
          lines.push('G80', `G00 X${n1(h.x)} Y${n1(h.y)}`, `G00 Z${n1(clear)}`);
          open = false;
        }
        if (open && next !== cyc && r() < 0.5) {
          lines.push('G80');
          open = false;
        }
        const [g, z, rr, q] = next.split(' ');
        if (whole || !open || next !== cyc) lines.push(`${ret} ${g} X${n1(h.x)} Y${n1(h.y)} ${z} ${rr}${q ? ` ${q}` : ''} F${g === 'G81' ? '200.' : '150.'}`);
        else lines.push(`${ret !== before ? `${ret} ` : ''}X${n1(h.x)} Y${n1(h.y)}`);
        [open, before, cyc] = [true, ret, next];
      });
      lines.push('G80');
      // Two holes at one place are still two parts (a hole is never joined to another).
      expect(provesAll(lines, 3 + pick(5)), lines.join('\n')).toBe(holes.length);
    }
  });
});

describe('trips and holes found from moves alone (the program as posted is read so)', () => {
  it('finds the same trips whether a rapid down is one line or two, and refuses a trip that stays down', () => {
    const a = read(['G00 X0. Y0. Z50.', 'G00 Z5.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X10.', 'G00 Z5.', 'G00 X50.', 'G00 Z1.', 'G01 Z-2.', 'G01 X60.', 'G00 Z50.']);
    const b = read(['G00 X0. Y0. Z50.', 'G00 Z1.', 'G01 Z-2. F300.', 'G01 X10.', 'G00 Z5.', 'G00 X50.', 'G00 Z1.', 'G01 Z-2.', 'G01 X60.', 'G00 Z50.']);
    expect(unitsOf(a, 5)!.map((u) => u.box)).toEqual([[0, 0, 10, 0], [50, 0, 60, 0]]);
    expect(unitsOf(b, 5)!.map((u) => u.box)).toEqual(unitsOf(a, 5)!.map((u) => u.box));
    expect(unitsOf(b.slice(0, -1), 5)).toBeNull();
  });
});

describe('a planned program of a synthetic part: every part of every operation taken out and proved', () => {
  // A 70 x 30 x 12 block with two 14 x 14 pockets 6 deep, 26 mm apart: one end mill cuts both.
  const block = heightPart(Array.from({ length: 30 }, (_, j) => Array.from({ length: 70 }, (_, i) => (j >= 8 && j < 22 && ((i >= 8 && i < 22) || (i >= 48 && i < 62)) ? 6 : 12))));
  const input = { tris: block, material: 'ALU' as const, tools: [], brand: 'HAAS' as const, orient: { side: 'Z+', spin: false }, margins: { lo: [5, 2, 6.5] as [number, number, number], hi: [5, 2, 2] as [number, number, number] } };
  const plate = plateWithHoles(60, 40, 10, [{ c: [10, 10], d: 5 }, { c: [30, 10], d: 5 }, { c: [50, 10], d: 5 }, { c: [10, 30], d: 5 }, { c: [50, 30], d: 3 }, { c: [30, 30], d: 3 }]);

  /** Each operation's moves in the program, as the worker's summary finds them (its TOOLPATH section). */
  function runs(r: ReturnType<typeof camProgram>) {
    const moves = parseToolpath(r.code, SPEEDS).moves;
    const starts = r.code.split('\n').flatMap((l, i) => (/\(TOOLPATH\b/.test(l) ? [i] : []));
    const ops = r.setups.flatMap((s) => s.ops);
    expect(starts.length).toBe(ops.length);
    return ops.map((op, k) => ({ op, moves: moves.filter((m) => m.line > starts[k] && (k + 1 === starts.length || m.line < starts[k + 1])) }));
  }

  it('the pockets’ end mill has two parts, each proved; and each is found again in the program as posted', () => {
    const made = camProgram(input);
    expect(made.check.collisions).toBe(0);
    const counts = made.setups.flatMap((s) => s.ops.map((op) => provesAll(op.lines, op.tool.diameter)));
    expect(Math.max(...counts)).toBe(2);
    let seen = 0;
    for (const { op, moves } of runs(made)) {
      const parts = opParts(op.lines, op.tool.diameter);
      const shown = partsShown(op.lines, op.tool.diameter, [], op.lines, moves);
      // Not split for certain: nothing offered. One toolpath for certain: offered alone (it can be moved, not deleted).
      if (!parts[0].lines.length) {
        expect(shown).toBeUndefined();
        continue;
      }
      if (parts.length < 2) {
        expect(shown!.length).toBe(1);
        continue;
      }
      seen++;
      expect(shown!.length).toBe(parts.length);
      // Every cut of the operation in the program is in one part's lines, inside that part's box; each part has some.
      for (const m of moves) {
        if (m.kind === 'rapid') continue;
        const at = shown!.flatMap((p, i) => (p.lines.some(([a, b]) => m.line >= a && m.line <= b) ? [i] : []));
        expect(at.length).toBe(1);
        const [x0, y0, x1, y1] = parts[at[0]].box;
        for (const p of m.points) expect(p[0] >= x0 - 0.05 && p[0] <= x1 + 0.05 && p[1] >= y0 - 0.05 && p[1] <= y1 + 0.05).toBe(true);
      }
      for (const p of shown!) {
        expect(p.lines.length).toBeGreaterThan(0);
        expect(p.seconds).toBeGreaterThan(0);
      }
      // One part off: the other is still found, the one off has no lines.
      const less = withoutParts(op.lines, op.tool.diameter, [0]);
      const kept = partsShown(op.lines, op.tool.diameter, [0], less, read(less));
      expect(kept![0].lines).toEqual([]);
      expect(kept![1].lines.length).toBeGreaterThan(0);
    }
    expect(seen).toBe(1);
  }, 300_000);

  it('a made program with one toolpath deleted by hand: only its lines gone, the program checked again, the rest found again; every one off is the operation deleted', () => {
    const made = camProgram(input);
    const was = made.setups[0].ops.find((op) => opParts(op.lines, op.tool.diameter).length === 2)!;
    const d = was.tool.diameter;
    const [first, second] = opParts(was.lines, d);
    const r = editProgram(input, made, { [was.key!]: { offParts: [1] } });
    const now = runs(r).find(({ op }) => op.key === was.key)!;
    expect(now.op.lines).toEqual(withoutParts(was.lines, d, [1]));
    // The other operations as made, line for line.
    for (const s of made.setups) for (const op of s.ops) if (op !== was) expect(r.setups.flatMap((x) => x.ops).find((o) => o.key === op.key)!.lines).toBe(op.lines);
    // In the program as it goes out: that tool cuts in the first pocket only, and its tool change is still there.
    const feeds = now.moves.filter((m) => m.kind === 'feed');
    expect(feeds.length).toBeGreaterThan(0);
    for (const m of feeds) for (const p of m.points) expect(p[0]).toBeLessThanOrEqual(first.box[2] + 0.05);
    expect(second.box[0]).toBeGreaterThan(first.box[2] + d);
    expect(r.code).toContain(was.tool.code);
    // And no rapid under the clearance height there that the made program did not have, but straight up or down.
    const clear = clearOf(was.lines);
    const had = new Set(pieces(runs(made).find(({ op }) => op.key === was.key)!.moves).map((x) => JSON.stringify(x)));
    for (const [a, b] of pieces(now.moves)) if (Math.min(a[2], b[2]) < clear - 1e-9 && !had.has(JSON.stringify([a, b]))) expect(a[0] === b[0] && a[1] === b[1], `across under the clearance height: ${JSON.stringify([a, b])}`).toBe(true);
    // Checked again: nothing hit, and what the deleted toolpath would have cut is left (the page says so, the tick accepts it).
    expect(r.check.collisions).toBe(0);
    expect(r.check.match).toBeLessThan(made.check.match);
    expect(r.check.pieces.some((p) => p.kind === 'left')).toBe(true);
    // The worker's summary: the first toolpath where it is in this program, the deleted one nowhere.
    const shown = partsShown(was.lines, d, [1], now.op.lines, now.moves)!;
    expect(shown.length).toBe(2);
    expect(shown[1].lines).toEqual([]);
    for (const m of feeds) expect(shown[0].lines.some(([a, b]) => m.line >= a && m.line <= b)).toBe(true);
    // Then the other changes by hand, on what is left.
    const moved = editProgram(input, made, { [was.key!]: { offParts: [1], dz: 0.5 } });
    const lifted = runs(moved).find(({ op }) => op.key === was.key)!;
    expect(lifted.op.lines).toEqual(editOpLines(withoutParts(was.lines, d, [1]), { dz: 0.5 }));
    expect(partsShown(was.lines, d, [1], lifted.op.lines, lifted.moves)![0].lines.length).toBeGreaterThan(0);
    // Every toolpath off: the operation deleted, the very program its Delete makes.
    const none = editProgram(input, made, { [was.key!]: { offParts: [1, 0] } });
    expect(none.setups[0].ops.some((op) => op.key === was.key)).toBe(false);
    expect(none.code).toBe(editProgram(input, made, { [was.key!]: { off: true } }).code);
    // A toolpath it does not have, or not a number: refused like any change out of range, nothing planned.
    expect(() => editProgram(input, made, { [was.key!]: { offParts: [2] } })).toThrow('An edit by hand out of range.');
    expect(() => editProgram(input, made, { [was.key!]: { offParts: [0.5] } })).toThrow('An edit by hand out of range.');
    // An operation that is one toolpath: 0 is all of it; 1 is not there.
    const one = made.setups[0].ops.find((op) => opParts(op.lines, op.tool.diameter).length === 1)!;
    expect(editProgram(input, made, { [one.key!]: { offParts: [0] } }).setups[0].ops.some((op) => op.key === one.key)).toBe(false);
    expect(() => editProgram(input, made, { [one.key!]: { offParts: [1] } })).toThrow('An edit by hand out of range.');
  }, 900_000);

  it('a plate’s drills: one part a hole, each proved, each found again in the program as posted (its cycles written shorter there)', () => {
    const made = camProgram({ ...input, tris: plate });
    const drills = runs(made).filter(({ op }) => op.kind === 'drill' || op.kind === 'centre');
    expect(drills.length).toBeGreaterThan(1);
    for (const { op, moves } of drills) {
      const holes = op.lines.filter((l) => /^(G9[89] G|X)/.test(l)).length;
      expect(provesAll(op.lines, op.tool.diameter)).toBe(holes);
      const shown = partsShown(op.lines, op.tool.diameter, [], op.lines, moves)!;
      expect(shown.length).toBe(holes);
      const drilled = moves.filter((m) => m.kind === 'drill');
      expect(drilled.length).toBe(holes);
      // The k-th hole drilled in the program is the k-th part, at its place.
      drilled.forEach((m, k) => {
        expect(shown[k].lines).toEqual([[m.line, m.line]]);
        expect([m.points[0][0], m.points[0][1]]).toEqual(shown[k].box.slice(0, 2));
      });
    }
    // A hole out of a chain at the R plane, through the whole of it (the edit, the check, the program as it goes out):
    // the other holes as they were, and no rapid across under the clearance height that the made program did not have.
    const { op: was, moves: before } = drills.find(({ op }) => op.lines.filter((l) => /^G99 /.test(l)).length >= 2)!;
    const r = editProgram({ ...input, tris: plate }, made, { [was.key!]: { offParts: [1] } });
    const now = runs(r).find(({ op }) => op.key === was.key)!;
    expect(now.op.lines).toEqual(withoutParts(was.lines, was.tool.diameter, [1]));
    expect(now.op.lines).toContain('G00 Z2.');
    const holes = (ms: Move[]) => ms.filter((m) => m.kind === 'drill').map((m) => [...m.points[0], m.depth]);
    expect(holes(now.moves)).toEqual(holes(before).filter((_, k) => k !== 1));
    const had = new Set(pieces(before).map((x) => JSON.stringify(x)));
    for (const [a, b] of pieces(now.moves)) if (Math.min(a[2], b[2]) < 2 - 1e-9 && !had.has(JSON.stringify([a, b]))) expect(a[0] === b[0] && a[1] === b[1], `across under the clearance height: ${JSON.stringify([a, b])}`).toBe(true);
    expect(r.check.collisions).toBe(0);
    const shown = partsShown(was.lines, was.tool.diameter, [1], now.op.lines, now.moves)!;
    expect(shown.map((p) => p.lines.length)).toEqual(shown.map((_, k) => (k === 1 ? 0 : 1)));
  }, 300_000);
});

/*
 * One toolpath moved by hand (you, 2026-12-04: dragged in the view, "without affecting the other toolpaths"): proved with
 * the app's own reader like the deletes above. Its cuts exactly where they were moved to (heights under the clearance
 * by dz), every other toolpath's exactly as it was, nothing new across under the clearance height.
 */
function provesMove(lines: string[], d: number, moves: PartMove[], off: number[] = []): string[] {
  const parts = opParts(lines, d);
  const clear = clearOf(lines);
  const out = editParts(lines, d, off, moves);
  const mine = new Map(moves.flatMap((m) => parts[m.part].lines.map((l) => [l, m] as const)));
  const gone = new Set(off.flatMap((i) => parts[i].lines));
  const z = (v: number, m: PartMove) => (v >= clear - 1e-9 ? v : v + m.dz);
  const want = cuts(lines)
    .filter((c) => !gone.has(c.line))
    .map((c) => {
      const m = mine.get(c.line);
      if (!m) return shape(c);
      const pts = c.points.map((q) => [q[0] + m.dx, q[1] + m.dy, z(q[2], m)]);
      return shape({ ...c, points: pts, depth: c.depth === undefined ? undefined : z(c.depth, m), cycle: c.cycle && c.cycle.replace(/Z(-?[\d.]+)/, (_, v) => `Z${z(Number(v), m)}`).replace(/R(-?[\d.]+)/, (_, v) => `R${z(Number(v), m)}`) });
    });
  expect(cuts(out).map(shape)).toEqual(want);
  for (const c of cuts(out)) expect(c.feed).toBeGreaterThan(0);
  // Across only at the clearance height: under it, a rapid goes straight up or down (or one the program had).
  const had = new Set(rapidPieces(lines).map((x) => JSON.stringify(x)));
  for (const [a, b] of rapidPieces(out)) if (Math.min(a[2], b[2]) < clear - 1e-9 && !had.has(JSON.stringify([a, b]))) expect([a[0], a[1]], 'across under the clearance height').toEqual([b[0], b[1]]);
  expect(out[0]).toBe(lines[0]);
  return out;
}

describe('one toolpath moved by hand, the others as they were', () => {
  it('moves one pocket in X, Y and Z: its cuts by the move, the other pocket line for line', () => {
    const out = provesMove(TWO, 8, [{ part: 0, dx: 2, dy: -1, dz: -0.5 }]);
    expect(out.slice(23)).toEqual(TWO.slice(23));
    // The clearance height stays where it was on the moved one too (the way across is as safe as before).
    expect(out.filter((l) => /^G00 Z2\.$/.test(l)).length).toBe(TWO.filter((l) => /^G00 Z2\.$/.test(l)).length);
    provesMove(TWO, 8, [{ part: 1, dx: -3.25, dy: 0, dz: 0.4 }]);
    provesMove(TWO, 8, [{ part: 0, dx: 1, dy: 1, dz: 0 }, { part: 1, dx: -1, dy: 0, dz: -1 }]);
  });

  it('moves one and deletes another in the same change', () => {
    const out = provesMove(TWO, 8, [{ part: 1, dx: 0, dy: 2, dz: 0 }], [0]);
    expect(cuts(out).length).toBe(cuts(TWO).length / 2);
  });

  it('moves one hole of a chain: up to the clearance height to it and back, never across at the R plane', () => {
    const out = provesMove(DRILL, 5, [{ part: 1, dx: 1.5, dy: -0.5, dz: -1 }]);
    expect(out).toContain('G99 G73 X-18.5 Y9.5 Z-13. R-0.5 Q5. F480.');
    provesMove(DRILL, 5, [{ part: 3, dx: 0, dy: 2, dz: 0 }]);
    provesMove(DRILL, 5, [{ part: 0, dx: -2, dy: 0, dz: 0 }]);
  });

  it('refuses what it cannot do for certain: a toolpath it does not have, one both deleted and moved, a cut lifted to the clearance height', () => {
    expect(() => editParts(TWO, 8, [], [{ part: 2, dx: 1, dy: 0, dz: 0 }])).toThrow(RangeError);
    expect(() => editParts(TWO, 8, [0], [{ part: 0, dx: 1, dy: 0, dz: 0 }])).toThrow(RangeError);
    expect(() => editParts(TWO, 8, [], [{ part: 0, dx: 0, dy: 0, dz: 6 }])).toThrow();
    expect(() => editParts(TWO, 8, [], [{ part: 0, dx: Number.NaN, dy: 0, dz: 0 }])).toThrow(RangeError);
    // No move at all: the very same lines.
    expect(editParts(TWO, 8, [], [{ part: 0, dx: 0, dy: 0, dz: 0 }])).toBe(TWO);
  });
});
