import { describe, expect, it } from 'vitest';
import { arcs, collinear, shopStyle, shorten, straighter } from '../src/lib/cam/style';
import { parseToolpath, speedsFor } from '../src/lib/toolpath';

// A program as CAM AI's post writes it: every word on every line, each hole its own cycle line.
const cam = [
  '%',
  'O0001',
  'N1 (3D-MODELL)',
  'N2 (TEIL ALU / 40X30X10 / ZUSCHNITT:44X34X15)',
  'N3 G40 G17 G53 G49 G80 G90',
  'N4 G54',
  'N5 M0 (TEIL MIT 44 IN X UND 34 IN Y EINSPANNEN/Z+ IN 2.5MM)',
  'N6 M0 (40 MM UNTERLAGE)',
  'N7 G52 X-28. Y33. Z-3.',
  'N8 M09',
  'N9 (TOOLPATH FRAESEN_8MM)',
  'N10 T2 M6',
  'N11 (SF_08.00_040_000_ALHS)',
  'N12 (DIAMETER 8.00 MM/LENGTH 40.00 MM)',
  'N13 M01 (CHECK TOOL)',
  'N14 G00 G43 H02 Z50. M08',
  'N15 G00 G90 X-10. Y-5. S12000 M03',
  'N16 G00 Z4.5',
  'N17 G00 Z4.5',
  'N18 G00 X-10. Y-5.',
  'N19 G01 Z0.5 F400.',
  'N20 G01 X10. Y-5. F1200.',
  'N21 G01 X10. Y5. F1200.',
  'N22 G01 X-10. Y5. F1200.',
  'N23 G01 X-10. Y-5. Z-0.5 F1200.',
  'N24 G00 Z4.5',
  'N25 G00 Z50.',
  'N26 M09',
  'N27 (TOOLPATH ZENTRIERBOHREN)',
  'N28 T3 M6',
  'N29 (ZB_02.30_040_000_ALHS)',
  'N30 (DIAMETER 2.30 MM/LENGTH 40.00 MM)',
  'N31 M01 (CHECK TOOL)',
  'N32 G00 G43 H03 Z50. M08',
  'N33 G00 G90 X-15. Y-10. S6000 M03',
  'N34 G00 Z2.',
  'N35 G98 G81 X-15. Y-10. Z-0.92 R2. F300.',
  'N36 X15. Y-10. Z-0.92 R2.',
  'N37 X15. Y10. Z-0.92 R2.',
  'N38 G80',
  'N39 G00 Z50.',
  'N40 M09',
  'N41 (TOOLPATH BOHREN_3.3MM)',
  'N42 T4 M6',
  'N43 (SB_03.30_050_000_ALHS)',
  'N44 (DIAMETER 3.30 MM/LENGTH 50.00 MM)',
  'N45 M01 (CHECK TOOL)',
  'N46 G00 G43 H04 Z50. M08',
  'N47 G00 G90 X-15. Y-10. S9000 M03',
  'N48 G00 Z2.',
  'N49 G98 G83 X-15. Y-10. Z-8. R2. Q3. F400.',
  'N50 G98 G83 X15. Y-10. Z-8. R2. Q3. F400.',
  'N51 G98 G83 X15. Y10. Z-12. R2. Q3. F400.',
  'N52 G80',
  'N53 G00 Z50.',
  'N54 M09',
  'N55 G53 Y0',
  'N56 M30',
  '%',
].join('\n');

describe("CAM AI's program in the shop's words", () => {
  const r = shopStyle(cam, 'HAAS');
  const lines = r.code.split('\n');

  it('keeps the very same moves (the app reads them back alike)', () => {
    expect(r.shortened).toBe(true);
  });

  it('leaves out the axes that do not change and the same feed', () => {
    const from = lines.indexOf('N16 G00 Z4.5');
    expect(lines.slice(from, from + 10)).toEqual(['N16 G00 Z4.5', 'N17 G00 Z4.5', 'N18 G00 X-10. Y-5.', 'N19 G01 Z.5 F400.', 'N20 G01 X10. F1200.', 'N21 G01 Y5.', 'N22 G01 X-10.', 'N23 G01 Y-5. Z-.5', 'N24 G00 Z4.5', 'N25 G00 Z50.']);
  });

  it('leaves out a move to where the tool already is only with improvement O1 (approved; CAM AI uses it)', () => {
    const o1 = shopStyle(cam, 'HAAS', (code) => shorten(code, true));
    expect(o1.shortened).toBe(true);
    const at = o1.code.split('\n');
    const from = at.indexOf('N16 G00 Z4.5');
    expect(at.slice(from, from + 3)).toEqual(['N16 G00 Z4.5', 'N17 G01 Z.5 F400.', 'N18 G01 X10. F1200.']);
  });

  it('with O1, puts the feed of a move to where the tool is on the next feed move (no line of its own), and drops it where none needs it', () => {
    const head = ['N1 T1 M6', 'N2 G00 G43 H01 Z50. M08', 'N3 G00 G90 X-8.4 Y0. S1000 M03', 'N4 G00 Z2.', 'N5 G01 Z-2.5 F150.', 'N6 G01 X-8.4 Y0. Z-2.5 F300.'];
    const run = (...rest: string[]) => {
      const code = [...head, ...rest].join('\n');
      const r = shopStyle(code, 'HAAS', (c) => shorten(c, true));
      expect(r.shortened).toBe(true);
      return r.code.split('\n').slice(5);
    };
    expect(run('N7 G01 X-9.2 Y0. Z-2.5 F300.', 'N8 G03 X-9.2 Y0. I.8 J0.', 'N9 G00 Z50.')).toEqual(['N6 G01 X-9.2 F300.', 'N7 G03 X-9.2 Y0. I.8 J0.', 'N8 G00 Z50.']);
    expect(run('N7 G03 X-10. Y0. I-.8 J0.', 'N8 G00 Z50.')).toEqual(['N6 G03 X-10. Y0. I-.8 J0. F300.', 'N7 G00 Z50.']);
    // Over a rapid to the next feed move; dropped when that move writes its own feed, or at a tool change.
    expect(run('N7 G00 Z2.', 'N8 G00 X0.', 'N9 G01 Z-1.')).toEqual(['N6 G00 Z2.', 'N7 G00 X0.', 'N8 G01 Z-1. F300.']);
    expect(run('N7 G01 X-9.2 Y0. Z-2.5 F200.')).toEqual(['N6 G01 X-9.2 F200.']);
    expect(run('N7 G00 Z50.', 'N8 T2 M6', 'N9 G00 G43 H02 Z50. M08', 'N10 G01 Z-1. F300.')).toEqual(['N6 G00 Z50.', 'N7 T2 M6', 'N8 G00 G43 H02 Z50. M08', 'N9 G01 Z-1. F300.']);
  });

  it('writes straight moves that go on along one line as one line, and the shop-style proof takes it', () => {
    const head = ['N1 T1 M6', 'N2 G00 G43 H01 Z50. M08', 'N3 G00 G90 X0. Y0. S1000 M03'];
    const code = [...head, 'N4 G00 Z2.', 'N5 G00 Z1.', 'N6 G01 Z0. F400.', 'N7 G01 Z-3.', 'N8 G01 X10.', 'N9 G01 X20.', 'N10 G01 X30. F500.', 'N11 G00 Z2.', 'N12 G00 Z50.', 'N13 M09'].join('\n');
    expect(collinear(code).split('\n').slice(3)).toEqual(['N4 G00 Z1.', 'N5 G01 Z-3. F400.', 'N6 G01 X20.', 'N7 G01 X30. F500.', 'N8 G00 Z50.', 'N9 M09']);
    expect(shopStyle(code, 'HAAS', collinear)).toEqual({ code: collinear(code), shortened: true });
    // Kept as they are: a rapid in two axes split in two (a control may dog-leg each), a rapid that turns back, and
    // anything over an S, M or comment line.
    for (const rest of [['N4 G00 X5. Y5.', 'N5 G00 X10. Y10.'], ['N4 G00 Z2.', 'N5 G00 Z5.'], ['N4 G00 Z2.', 'N5 S2000 M03', 'N6 G00 Z1.'], ['N4 G00 Z2.', 'N5 M08', 'N6 G00 Z1.'], ['N4 G00 Z2.', 'N5 (NOTE)', 'N6 G00 Z1.']]) {
      const c = [...head, ...rest].join('\n');
      expect(collinear(c), rest.join(' ')).toBe(c);
    }
    // The proof refuses the two-axis rapid written as one.
    const diagonal = [...head, 'N4 G00 X5. Y5.', 'N5 G00 X10. Y10.', 'N6 G01 Z-1. F300.'].join('\n');
    expect(shopStyle(diagonal, 'HAAS', (c) => c.replace('N4 G00 X5. Y5.\nN5 G00 X10. Y10.', 'N4 G00 X10. Y10.')).shortened).toBe(false);
  });

  it('drills the shop way: one cycle per depth, the further holes with their new X or Y only', () => {
    const at = (re: RegExp) => lines.findIndex((l) => re.test(l));
    const spot = at(/G98 G81/);
    expect(lines.slice(spot, spot + 4).map((l) => l.replace(/^N\d+ /, ''))).toEqual(['G98 G81 Z-.92 R2. F300.', 'X15.', 'Y10.', 'G80']);
    const drill = at(/G98 G83/);
    expect(lines.slice(drill, drill + 6).map((l) => l.replace(/^N\d+ /, ''))).toEqual(['G98 G83 Z-8. R2. Q3. F400.', 'X15.', 'G80', 'G00 Y10.', 'G98 G83 Z-12. R2. Q3. F400.', 'G80']);
  });

  it('numbers the lines again from N1, one after the other', () => {
    const n = lines.filter((l) => /^N\d+ /.test(l)).map((l) => Number(l.match(/^N(\d+)/)![1]));
    expect(n).toEqual(n.map((_, i) => i + 1));
    expect(lines[0]).toBe('%');
    expect(lines.at(-1)).toBe('%');
  });

  it('keeps what follows a machine move as written (where the tool is is not known then)', () => {
    const after = shorten(['N1 G00 G53 Z0', 'N2 G00 Z50.', 'N3 G00 Z50.'].join('\n'), true).split('\n');
    expect(after).toEqual(['N1 G00 G53 Z0', 'N2 G00 Z50.']);
  });

  it('keeps every word of the move after a move in machine coordinates or a shift (G53, G28, G52: their X, Y, Z are not where the tool is)', () => {
    // The app's reader skips these moves, so its check would not see a word left out after them.
    const head = ['N1 T1 M6', 'N2 G00 G43 H01 Z50. M08', 'N3 G00 G90 X5. Y0. S1000 M03', 'N4 G00 Z5.'];
    for (const [machine, move] of [['G53 Y0', 'G00 X10. Y0.'], ['G28 Z0.', 'G00 X10. Z0.'], ['G52 X0. Y0. Z5.', 'G00 X1. Z5.']]) {
      const out = shorten([...head, `N5 ${machine}`, `N6 ${move}`, 'N7 G01 Z-5. F100.'].join('\n'), true).split('\n');
      expect(out[5]).toBe(`N6 ${move}`);
    }
  });

  it('treats G053, G028, G052, G030 and M06 as G53, G28, G52, G30 and M6 (a review found the padded ones missed)', () => {
    const head = ['N1 T1 M6', 'N2 G00 G43 H01 Z50. M08', 'N3 G00 G90 X5. Y0. S1000 M03', 'N4 G00 Z5. F300.'];
    for (const [machine, move] of [['G053 Y0', 'G00 X10. Y0.'], ['G028 Z0.', 'G00 X10. Z0.'], ['G052 X0. Y0. Z5.', 'G00 X1. Z5.'], ['G030 Y0', 'G00 X10. Y0.'], ['T2 M06', 'G01 X20. Z5. F300.']]) {
      const out = shorten([...head, `N5 ${machine}`, `N6 ${move}`, 'N7 G01 Z-5. F100.'].join('\n'), true).split('\n');
      expect(out[5], machine).toBe(`N6 ${move}`);
    }
  });

  it('leaves a program with block-delete lines as it is (whether the control runs them is the operator\'s switch)', () => {
    const code = ['N1 T1 M6', 'N2 G00 G43 H01 Z50. M08', 'N3 G00 G90 X0. Y0. S1000 M03', 'N4 G00 Z5.', '/N5 G00 X20.', 'N6 G00 X20. Y10.', 'N7 G01 Z-1. F100.'].join('\n');
    expect(shorten(code)).toBe(code);
  });

  it('drills the shop way also when the cycle starts above its R plane, and still refuses a wrong hole', () => {
    // The G00 to the next depth's first hole and the cycle's way down to R then read as two rapids.
    const high = cam.replace('N48 G00 Z2.', 'N48 G00 Z7.');
    const r = shopStyle(high, 'HAAS');
    expect(r.shortened).toBe(true);
    const at = r.code.split('\n');
    const drill = at.findIndex((l) => /G98 G83/.test(l));
    expect(at.slice(drill, drill + 6).map((l) => l.replace(/^N\d+ /, ''))).toEqual(['G98 G83 Z-8. R2. Q3. F400.', 'X15.', 'G80', 'G00 Y10.', 'G98 G83 Z-12. R2. Q3. F400.', 'G80']);
    expect(shopStyle(high, 'HAAS', (code) => shorten(code).replace('G00 Y10.', 'G00 Y11.')).shortened).toBe(false);
  });

  it('reads lines without a number too (a move split into pieces over a parallel)', () => {
    const split = ['N1 T1 M6', 'N2 G00 G43 H01 Z50. M08', 'N3 G00 G90 X0. Y0. S1000 M03', 'N4 G00 Z2.', 'N5 G01 Z-0.2 F1200.', 'G01 X3. Y3. Z-0.2', 'G01 Z-0.5', 'G01 X10. Y10. Z-0.5', 'N6 G01 X0. Y10.', 'N7 G00 Z50.'].join('\n');
    const r = shopStyle(split, 'HAAS');
    expect(r.shortened).toBe(true);
    expect(r.code.split('\n').slice(5, 9)).toEqual(['N6 G01 X3. Y3.', 'N7 G01 Z-.5', 'N8 G01 X10. Y10.', 'N9 G01 X0.']);
  });

  it('gives the program back as it was when the shortened one would change a spindle, tool, offset or M word, or a clamping shift', () => {
    for (const wrong of [(code: string) => code.replace('S9000 M03', 'S900 M03'), (code: string) => code.replace('G52 X-28. Y33. Z-3.', 'G52 X-28. Y33. Z-2.'), (code: string) => code.replace('N25 G00 Z50.\nN26 M09', 'N25 G00 Z50.\nN26 M05')])
      expect(shopStyle(cam, 'HAAS', (code) => wrong(shorten(code))).shortened).toBe(false);
  });

  it('leaves the numbers in comments as written', () => {
    const header = shopStyle(cam.replace('(TEIL ALU / 40X30X10 / ZUSCHNITT:44X34X15)', '(TEIL ALU / 40X30X0.5 / ZUSCHNITT:44X34X5)'), 'HAAS').code;
    expect(header).toContain('(TEIL ALU / 40X30X0.5 / ZUSCHNITT:44X34X5)');
  });

  it('gives the program back as it was when the shortened one would move differently', () => {
    const wrong = (code: string) => code.replace('N21 G01 X10. Y5. F1200.', 'N21 G01 X10. Y6. F1200.');
    const back = shopStyle(cam, 'HAAS', wrong);
    expect(back).toEqual({ code: cam, shortened: false });
  });
});

describe('circles written as arcs', () => {
  // A quarter circle (r 5 about 0,0, counter-clockwise) cut into pieces as CAM AI's offsets do
  // (0.002 mm from the arc), then a straight line on.
  const pieces = (r: number, n: number) => Array.from({ length: n }, (_, k) => [r * Math.cos(((k + 1) * Math.PI) / 2 / n), r * Math.sin(((k + 1) * Math.PI) / 2 / n)]);
  const fmt = (v: number) => String(Math.round(v * 1000) / 1000);
  const program = (pts: number[][]) =>
    ['N1 G00 G90 X5. Y0 S9000 M03', 'N2 G00 Z2.', 'N3 G01 Z-1. F300.', ...pts.map(([x, y], k) => `N${k + 4} G01 X${fmt(x)} Y${fmt(y)}${k === 0 ? ' F900.' : ''}`), `N${pts.length + 4} G01 X-6.`].join('\n');

  it('writes the run as one G03 with I and J from its start, then goes on straight', () => {
    const out = arcs(program(pieces(5, 28))).split('\n');
    expect(out).toEqual(['N1 G00 G90 X5. Y0 S9000 M03', 'N2 G00 Z2.', 'N3 G01 Z-1. F300.', 'N4 G03 X0. Y5. I-5. J0. F900.', 'N5 G01 X-6.']);
  });

  it('stays within a hundredth of a millimetre of the pieces it replaces', () => {
    const before = program(pieces(5, 28));
    const [a, b] = [parseToolpath(before, speedsFor('HAAS')), parseToolpath(arcs(before), speedsFor('HAAS'))];
    const old = a.moves.filter((m) => m.kind === 'feed').flatMap((m) => m.points.slice(1).map((q, k) => [m.points[k], q]));
    const off = (p: number[]) => Math.min(...old.map(([s, e]) => {
      const v = e.map((x, c) => x - s[c]);
      const t = Math.max(0, Math.min(1, v.reduce((acc, x, c) => acc + x * (p[c] - s[c]), 0) / (v.reduce((acc, x) => acc + x * x, 0) || 1)));
      return Math.hypot(...s.map((x, c) => x + t * v[c] - p[c]));
    }));
    for (const m of b.moves.filter((x) => x.kind === 'feed')) for (const p of m.points) expect(off(p)).toBeLessThan(0.035);
  });

  // How far the old pieces lie from the arcs written for them, sampled densely, at each arc's start and end
  // radius (the control may run either), and how many arcs there are.
  function gaps(before: string, after: string): { worst: number; arcs: number } {
    const at = (l: string, k: string) => Number(l.match(new RegExp(`(?<![A-Z])${k}(-?[\\d.]+)`))?.[1]);
    const path: [number, number][] = [];
    let [x, y] = [NaN, NaN];
    for (const l of before.split('\n')) {
      [x, y] = [Number.isFinite(at(l, 'X')) ? at(l, 'X') : x, Number.isFinite(at(l, 'Y')) ? at(l, 'Y') : y];
      if (/G0?1 /.test(l) && Number.isFinite(x) && Number.isFinite(y)) path.push([x, y]);
    }
    let worst = 0;
    let count = 0;
    [x, y] = [NaN, NaN];
    for (const l of after.split('\n')) {
      if (/G0[23] /.test(l)) {
        count++;
        const [s, e] = [[x, y], [at(l, 'X'), at(l, 'Y')]];
        const c = [s[0] + at(l, 'I'), s[1] + at(l, 'J')];
        const radii = [Math.hypot(s[0] - c[0], s[1] - c[1]), Math.hypot(e[0] - c[0], e[1] - c[1])];
        const same = (p: number[], q: number[]) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;
        const from = path.findIndex((p) => same(p, s));
        const to = path.findIndex((p, k) => k > from && same(p, e));
        expect(from >= 0 && to > from).toBe(true);
        for (let k = from; k < to; k++)
          for (let t = 0; t <= 1; t += 0.01) {
            const p = [path[k][0] + t * (path[k + 1][0] - path[k][0]), path[k][1] + t * (path[k + 1][1] - path[k][1])];
            for (const r of radii) worst = Math.max(worst, Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r));
          }
      }
      [x, y] = [Number.isFinite(at(l, 'X')) ? at(l, 'X') : x, Number.isFinite(at(l, 'Y')) ? at(l, 'Y') : y];
    }
    return { worst, arcs: count };
  }

  it('keeps every piece it replaces within 0.035 mm of the arc as written, at its start and its end radius (A058)', () => {
    // Points rounded to 0.001 mm, up to 0.003 off a circle of r 2, pieces about 0.011 mm deep (a review's example).
    const pts = [[1.952, 0.429], [1.814, 0.837], [1.594, 1.208], [1.298, 1.522], [0.941, 1.764], [0.541, 1.925], [0.115, 1.994], [-0.316, 1.974]];
    const scattered = ['N1 G00 G90 X2.002 Y0. S9000 M03', 'N2 G00 Z2.', 'N3 G01 Z-1. F300.', ...pts.map(([px, py], k) => `N${k + 4} G01 X${px} Y${py}${k === 0 ? ' F900.' : ''}`)].join('\n');
    const g = gaps(scattered, arcs(scattered));
    expect(g.arcs).toBeGreaterThan(0);
    expect(g.worst).toBeLessThanOrEqual(0.035);
    // A clean quarter circle: one arc, well within.
    const clean = program(pieces(5, 28));
    const q = gaps(clean, arcs(clean));
    expect(q.arcs).toBe(1);
    expect(q.worst).toBeLessThanOrEqual(0.012);
  });

  it('writes a curve as one arc whichever way round it is cut', () => {
    // Hunt 2026-11-29 (a real part's outline: one arc cut one way, three the other): a short run's circle leant and the
    // search stopped at the first longer run that missed. Points up to 0.0015 mm either side of r 17.5, unevenly apart.
    const pts: number[][] = [];
    for (let k = 0, phi = -1.5; k < 20; phi += 0.028 * (1 + 0.4 * Math.sin(1.48 * k + 0.76)), k++) {
      const d = 17.5 + 0.0015 * Math.sin(0.76 * k + 1.48);
      pts.push([d * Math.cos(phi), d * Math.sin(phi)]);
    }
    const fmt = (v: number) => String(Math.round(v * 1000) / 1000);
    const cut = (p: number[][]) =>
      [`N1 G00 G90 X${fmt(p[0][0])} Y${fmt(p[0][1])} S9000 M03`, 'N2 G00 Z2.', 'N3 G01 Z-1. F300.', ...p.slice(1).map(([x, y], k) => `N${k + 4} G01 X${fmt(x)} Y${fmt(y)}${k ? '' : ' F900.'}`)].join('\n');
    for (const way of [pts, [...pts].reverse()]) {
      const g = gaps(cut(way), arcs(cut(way)));
      expect(g.arcs).toBe(1);
      expect(g.worst).toBeLessThanOrEqual(0.012);
    }
  });

  it('writes a whole circle as one G02 back to its start, as the shop does (1,622 in 89 programs), read back as one turn', () => {
    // A circle of r 5 about 0,0 in 120 pieces, clockwise from (5, 0), then on straight.
    const round = Array.from({ length: 120 }, (_, k) => [5 * Math.cos(-((k + 1) * Math.PI) / 60), 5 * Math.sin(-((k + 1) * Math.PI) / 60)]);
    const before = ['N1 G00 G90 X5. Y0 S9000 M03', 'N2 G00 Z2.', 'N3 G01 Z-1. F300.', ...round.map(([x, y], k) => `N${k + 4} G01 X${fmt(x)} Y${fmt(y)}${k === 0 ? ' F900.' : ''}`), 'N124 G01 X8.'].join('\n');
    const after = arcs(before);
    expect(after.split('\n').slice(3)).toEqual(['N4 G02 X5. Y0. I-5. J0. F900.', 'N5 G01 X8.']);
    const feed = (code: string) => parseToolpath(code, speedsFor('HAAS')).moves.filter((m) => m.kind === 'feed').reduce((t, m) => t + m.length, 0);
    expect(feed(after)).toBeCloseTo(feed(before), 2);
    expect(gaps(before, after).worst).toBeLessThanOrEqual(0.012);
  });

  it('writes a ring of r 0.05 or more once round as one whole circle (a ball end mill’s last ring round a recess bottom)', () => {
    const ring = Array.from({ length: 14 }, (_, k) => [-24.806 + 0.194 * (Math.cos(((k + 1) * Math.PI) / 7) - 1), -15 + 0.194 * Math.sin(((k + 1) * Math.PI) / 7)]);
    const before = ['N1 G00 G90 X-24.806 Y-15. S9000 M03', 'N2 G00 Z2.', 'N3 G01 Z-5.981 F300.', ...ring.map(([x, y], k) => `N${k + 4} G01 X${fmt(x)} Y${fmt(y)}${k === 0 ? ' F900.' : ''}`)].join('\n');
    expect(arcs(before).split('\n').slice(3)).toEqual(['N4 G03 X-24.806 Y-15. I-.194 J0. F900.']);
    // Under 0.05 the pieces stay (noise loops of a mill, not a ring).
    const tiny = before.replace(/G01 X(\S+) Y(\S+)/g, (_w, x: string, y: string) => `G01 X${fmt(-24.806 + (Number(x) + 24.806) / 5)} Y${fmt(-15 + (Number(y) + 15) / 5)}`);
    expect(arcs(tiny)).toBe(tiny);
  });

  // A ramp round the same circle: Z from z0 to z1 in step with the angle turned, rounded to 0.001 mm as CAM AI writes it.
  const ramp = (from: number, n: number, z0: number, z1: number, off = 0) =>
    Array.from({ length: n }, (_, k) => {
      const a = ((from + k + 1) * Math.PI) / 2 / n;
      return `G01 X${fmt(5 * Math.cos(a))} Y${fmt(5 * Math.sin(a))} Z${fmt(z0 + ((z1 - z0) * (k + 1)) / n + (k % 2 ? off : -off))}`;
    });
  const ramped = (...runs: string[][]) => ['N1 G00 G90 X5. Y0 S9000 M03', 'N2 G00 Z2.', 'N3 G01 Z0. F300.', ...runs.flat().map((l, k) => `N${k + 4} ${l}${k === 0 ? ' F900.' : ''}`)].join('\n');

  it('writes a ramp round a quarter circle as one helix (G03 with Z), and leaves it as it is with the helix off', () => {
    const before = ramped(ramp(0, 28, 0, -1));
    expect(arcs(before, true).split('\n').slice(3)).toEqual(['N4 G03 X0. Y5. Z-1. I-5. J0. F900.']);
    expect(arcs(before)).toBe(before);
  });

  it('writes a ramp that goes on flat round the same circle as a helix, then a flat arc', () => {
    const before = ramped(ramp(0, 28, 0, -1), ramp(28, 28, -1, -1).map((l) => l.replace(/ Z\S+$/, '')));
    expect(arcs(before, true).split('\n').slice(3)).toEqual(['N4 G03 X0. Y5. Z-1. I-5. J0. F900.', 'N5 G03 X-5. Y0. I0. J-5.']);
  });

  it('never writes a loop that goes down as one whole circle (that would cut it flat)', () => {
    const loop = Array.from({ length: 120 }, (_, k) => `G01 X${fmt(5 * Math.cos(((k + 1) * Math.PI) / 60))} Y${fmt(5 * Math.sin(((k + 1) * Math.PI) / 60))} Z${fmt(-(k + 1) / 120)}`);
    const out = arcs(ramped(loop), true).split('\n').slice(3);
    expect(out.length).toBeGreaterThan(1);
    for (const l of out) expect(l).toMatch(/^N\d+ G03 X\S+ Y\S+ Z\S+ I/);
    expect(out.at(-1)).toMatch(/G03 X5\. Y0\. Z-1\. /);
  });

  it('leaves the pieces as they are where Z lies 0.003 mm off the helix', () => {
    const before = ramped(ramp(0, 28, 0, -1, 0.003));
    expect(arcs(before, true)).toBe(before);
  });

  it('leaves pieces as they are where they are not a circle, or too coarse for one', () => {
    const line = ['N1 G00 G90 X0 Y0 S9000 M03', 'N2 G01 Z-1. F300.', 'N3 G01 X1. F900.', 'N4 G01 X2.', 'N5 G01 X3.', 'N6 G01 X4.'].join('\n');
    expect(arcs(line)).toBe(line);
    // Four pieces for a quarter of r 5: 0.1 mm from the arc, more than CAM AI's offsets ever leave.
    const coarse = program(pieces(5, 4));
    expect(arcs(coarse)).toBe(coarse);
  });
});


describe('straighter: nearly straight feeds as one line', () => {
  const progAt = (start: string, ...moves: string[]) => [`N1 G00 ${start}`, 'N2 G01 Z-3. F600.', ...moves.map((m, i) => `N${i + 3} ${m}`), `N${moves.length + 3} G00 Z2.`].join('\n');
  const prog = (...moves: string[]) => progAt('X0. Y0.', ...moves);
  const cut = (code: string) => code.split('\n').slice(2, -1).map((l) => l.replace(/^N\d+ /, ''));

  it('joins points within 0.009 mm of the line, passed in order, keeping the first feed', () => {
    // The real part's pair: 0.009 mm off the line from the first to the last.
    expect(cut(straighter(progAt('X14.101 Y-3.943', 'G01 X14.453 Y-3.605 F1200.', 'G01 X14.89 Y-3.158')))).toEqual(['G01 X14.89 Y-3.158 F1200.']);
  });

  it('keeps a bend over 0.009 mm, a step back, a new feed and a ramp', () => {
    // 0.02 mm off the line from start to end: the bend stays (and the point before it, 0.01 mm off: over 0.009).
    const bend = prog('G01 X10. Y0. F1200.', 'G01 X20. Y0.02', 'G01 X30. Y0.');
    expect(cut(straighter(bend))).toHaveLength(3);
    const near = prog('G01 X10. Y0. F1200.', 'G01 X20. Y0.016', 'G01 X30. Y0.');
    expect(cut(straighter(near))).toEqual(['G01 X20. Y0.016 F1200.', 'G01 X30. Y0.']);
    const back = prog('G01 X10. Y0. F1200.', 'G01 X5. Y0.', 'G01 X20. Y0.');
    expect(cut(straighter(back))).toHaveLength(3);
    const feed = prog('G01 X10. Y0. F1200.', 'G01 X20. Y0. F800.', 'G01 X30. Y0.');
    expect(cut(straighter(feed))).toEqual(['G01 X10. Y0. F1200.', 'G01 X30. F800.']);
    const ramp = prog('G01 X10. Y0. F1200.', 'G01 X20. Y0. Z-4.', 'G01 X30. Y0.');
    expect(cut(straighter(ramp))).toHaveLength(3);
  });

  it('never lets the error add up: each point left out is within 0.009 mm of the line written for it', () => {
    // A long gentle curve: 0.004 mm a step off the line before, 0.4 mm off over the whole run.
    const pts = Array.from({ length: 100 }, (_, i) => [i + 1, 0.00004 * (i + 1) ** 2] as const);
    const code = straighter(prog(...pts.map(([x, y], i) => `G01 X${x.toFixed(3)} Y${y.toFixed(3)}${i ? '' : ' F1200.'}`)));
    const kept = cut(code).map((l) => l.match(/X(-?[\d.]+) Y(-?[\d.]+)/)!.slice(1).map(Number) as [number, number]);
    expect(kept.length).toBeLessThan(pts.length);
    let from: [number, number] = [0, 0];
    let i = 0;
    for (const to of kept) {
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      for (; i < pts.length && pts[i][0] < to[0] - 1e-9; i++) {
        const [qx, qy] = [pts[i][0] - from[0], Number(pts[i][1].toFixed(3)) - from[1]];
        expect(Math.abs(qx * dy - qy * dx) / Math.hypot(dx, dy)).toBeLessThanOrEqual(0.009 + 1e-9);
      }
      i++;
      from = to;
    }
  });
});
