import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { camProgram, finerRapids, posted, type CamInput } from '../src/lib/cam/program';
import { haasTools } from '../src/lib/defaultTools';
import { bounds } from '../src/lib/cam/geom';
import { arcs, collinear, shopStyle, shorten, straighter } from '../src/lib/cam/style';
import { forMachine } from '../src/lib/cam/export';
import { parseToolpath, speedsFor, type Move } from '../src/lib/toolpath';

/*
 * The shortenings on the repository's test parts, step by step as camProgram takes them: each machine's export reads
 * back as the same moves before and after every step (an arc within 0.035 mm of the pieces it replaces: A058, a STEP
 * model's faceting), with the
 * same machine words and clampings, and the program gets shorter.
 */
const MACHINES = ['HAAS-1', 'FANUC-1', 'FANUC-2'];
const near = (p: number[], q: number[], t = 1e-3) => p.every((v, c) => Math.abs(v - q[c]) <= t);
const feedOf = (m: Move) => (m.kind === 'feed' && m.seconds > 0 ? m.length / m.seconds : 0);

/** Distance of p from the polyline from `from` on, and how far along it (piece index plus fraction): a closed path in order. */
function toPoly(pts: number[][], p: number[], from = 0): { d: number; t: number } {
  let best = { d: Infinity, t: from };
  for (let k = Math.floor(from); k + 1 < pts.length; k++) {
    const v = pts[k + 1].map((x, c) => x - pts[k][c]);
    const L2 = v.reduce((s, x) => s + x * x, 0);
    const t = Math.max(k === Math.floor(from) ? from - k : 0, L2 < 1e-18 ? 0 : Math.min(1, v.reduce((s, x, c) => s + x * (p[c] - pts[k][c]), 0) / L2));
    const d = Math.hypot(...p.map((x, c) => x - (pts[k][c] + t * v[c])));
    if (d < best.d - 1e-12) best = { d, t: k + t };
  }
  // From its end on: its last point.
  return best.d < Infinity ? best : { d: Math.hypot(...p.map((x, c) => x - pts[pts.length - 1][c])), t: pts.length - 1 };
}

/** The one axis from p to q, with its way (1 X+, -3 Z-), or 0 for more than one. */
const axis = (p: number[], q: number[]) => {
  const c = [0, 1, 2].filter((k) => Math.abs(q[k] - p[k]) > 1e-9);
  return c.length === 1 ? (c[0] + 1) * Math.sign(q[c[0]] - p[c[0]]) : 0;
};

/**
 * The moves that go somewhere; rapids one after the other as one path, without the points where it goes on along the
 * same axis the same way; straight feeds that go on along one straight at one feed as one.
 */
function lean(ms: Move[]): Move[] {
  const out: Move[] = [];
  for (const m of ms.filter((x) => x.kind === 'drill' || x.points.some((p) => !near(p, x.points[0], 1e-9)))) {
    const l = out.at(-1);
    const same = l && l.kind === m.kind && l.tool === m.tool && l.setup === m.setup && l.op === m.op && near(l.points.at(-1)!, m.points[0], 1e-9);
    const on = same && m.kind === 'feed' && l.points.length === 2 && m.points.length === 2 && !l.comp && !m.comp && Math.abs(feedOf(l) - feedOf(m)) <= 1e-6 * feedOf(m) && toPoly([l.points[0], m.points[1]], m.points[0]);
    if (same && m.kind === 'rapid') out[out.length - 1] = { ...l, points: [...l.points, ...m.points.slice(1)], length: l.length + m.length, seconds: l.seconds + m.seconds };
    else if (on && on.d <= 1e-6 && on.t > 0 && on.t < 1) out[out.length - 1] = { ...l, points: [l.points[0], m.points[1]], length: l.length + m.length, seconds: l.seconds + m.seconds };
    else out.push(m);
  }
  return out.map((m) => (m.kind !== 'rapid' ? m : { ...m, points: m.points.filter((p, j, ps) => j === 0 || j === ps.length - 1 || !axis(ps[j - 1], p) || axis(ps[j - 1], p) !== axis(p, ps[j + 1])) }));
}

/**
 * Where old and new moves differ (null when alike, in order): kind, tool, clamping, operation, feed, depth, every point
 * to 0.001 mm. With `arcsToo`, a run of old feeds may be one new arc: the same start and end (its end drawn on its
 * start radius, 0.0025 mm), every old point within 0.009 mm of it in order, every point of it within 0.035 mm of them.
 */
function differs(a0: Move[], b0: Move[], arcsToo: boolean): string | null {
  const [a, b] = [lean(a0), lean(b0)];
  const like = (m: Move, n: Move) => m.kind === n.kind && m.tool === n.tool && m.setup === n.setup && m.op === n.op && Math.abs(feedOf(m) - feedOf(n)) <= 1e-6 * Math.max(1, feedOf(n));
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    const [m, n] = [a[i], b[j]];
    if (like(m, n) && m.depth === n.depth && m.points.length === n.points.length && m.points.every((p, k) => near(p, n.points[k]))) {
      [i, j] = [i + 1, j + 1];
      continue;
    }
    if (!arcsToo || n.kind !== 'feed' || !like(m, n) || !near(m.points[0], n.points[0])) return `old line ${m.line}, new line ${n.line}`;
    let k = i;
    while (k < a.length && like(a[k], n) && !near(a[k].points.at(-1)!, n.points.at(-1)!, 0.0025)) k++;
    if (k === a.length || !like(a[k], n)) return `no old run for new line ${n.line}`;
    const old = [m.points[0], ...a.slice(i, k + 1).flatMap((x) => x.points.slice(1))];
    let at = -1;
    for (const p of old) {
      // From where the last old point fell on: a whole circle ends where it starts (its start is also t 0).
      const { d, t } = toPoly(n.points, p, Math.max(0, at));
      if (d > 0.009 || t < at - 1e-6) return `new line ${n.line}: an old point ${d.toFixed(4)} mm off or out of order`;
      at = t;
    }
    if (n.points.some((p) => toPoly(old, p).d > 0.035)) return `new line ${n.line} off the old path`;
    [i, j] = [k + 1, j + 1];
  }
  return i < a.length || j < b.length ? `moves ${a.length} / ${b.length}` : null;
}

/** The spindle, tool, offset and M words in order (comments left out). */
const machineWords = (code: string) =>
  code
    .split('\n')
    .map((l) => l.replace(/^N\d+ /, '').replace(/\([^)]*\)?/g, ''))
    .flatMap((l) => [...l.matchAll(/(?<![A-Z])([STHMD])(-?[\d.]+|#\d+)/g)].map((m) => `${m[1]}${m[2].startsWith('#') ? m[2] : Number(m[2])}`))
    .join(' ');
const lines = (code: string) => code.split('\n').length;

const plan = async (name: string, material: string, overZ = 8.5) => {
  const { tris, faces } = await stepMesh(new Uint8Array(readFileSync(`tests/models/${name}.step`)));
  const b = bounds(tris);
  const raw = [0, 1, 2].map((k) => b.max[k] - b.min[k] + (k === 2 ? overZ : 4)) as [number, number, number];
  const input: CamInput = { material, tools: haasTools, brand: 'HAAS', orient: { side: 'Z+', spin: false }, tris, faces, raw };
  const r = camProgram(input);
  // The program as the post writes it, before the shop's words.
  return { r, post: posted(input, r) };
};

describe('fewer lines, the same moves on every machine', () => {
  it('a whole circle passes only the way round its pieces go', () => {
    const ring = Array.from({ length: 36 }, (_, k) => `G01 X${Math.cos(((k + 1) * Math.PI) / 18).toFixed(3)} Y${Math.sin(((k + 1) * Math.PI) / 18).toFixed(3)}`);
    const prog = (cut: string[]) => ['%', 'O0001', 'T1 M6', 'G00 G90 X1. Y0. S1000 M03', 'G00 G43 H1 Z5.', 'G01 Z0. F100.', ...cut, 'G00 Z5.', 'M30', '%'].join('\n');
    const moves = (cut: string[]) => parseToolpath(prog(cut), speedsFor('HAAS')).moves;
    expect(differs(moves(ring), moves(['G03 X1. Y0. I-1. J0.']), true)).toBeNull();
    expect(differs(moves(ring), moves(['G02 X1. Y0. I-1. J0.']), true)).not.toBeNull();
  });

  // A pocket and an outline with ramps round their corners (helices); balls round recesses, rings and feed-only lines.
  // feat-cones-balls has no ramp round a corner since the POM nest went (2026-11-30: held in the vise, both clampings): its
  // helix step leaves it as it is.
  it.each([
    ['feat-pocket-hole', 'POM', true],
    ['feat-cones-balls', 'POM', false],
  ] as const)('%s in %s', async (name, mat, helices) => {
    const { r, post } = await plan(name, mat);
    const words = shopStyle(post, 'HAAS', (c) => shorten(c, true));
    expect(words.shortened).toBe(true);
    // The flat arcs, then the feeds nearly straight as one line (camProgram checks them together).
    const flat = straighter(arcs(words.code));
    const helix = arcs(flat, true);
    const joined = shopStyle(helix, 'HAAS', collinear);
    expect(joined.shortened).toBe(true);
    const steps: [string, string, string, boolean][] = [
      ['shop words', post, words.code, false],
      ['arcs and nearly straight lines', words.code, flat, true],
      ['helices', flat, helix, true],
      ['one line', helix, joined.code, false],
    ];
    if (!helices) expect(helix).toBe(flat);
    for (const [step, before, after, arcsToo] of steps) {
      if (step === 'helices' && !helices) continue;
      expect(lines(after), step).toBeLessThan(lines(before));
      for (const machine of MACHINES) {
        const speeds = speedsFor(machine.startsWith('FANUC') ? 'FANUC' : 'HAAS');
        const [x, y] = [before, after].map((c) => forMachine(c, machine, 'O0001', mat));
        const [p, q] = [x, y].map((c) => parseToolpath(c, speeds));
        expect(differs(p.moves, q.moves, arcsToo), `${step}, ${machine}`).toBeNull();
        expect(machineWords(y), `${step}, ${machine}`).toBe(machineWords(x));
        expect(q.setups.map((s) => [s.shift, s.notes.map((n) => n.text)]), `${step}, ${machine}`).toEqual(p.setups.map((s) => [s.shift, s.notes.map((n) => n.text)]));
        expect(q.unsupported.map((u) => [u.kind, u.count]), `${step}, ${machine}`).toEqual(p.unsupported.map((u) => [u.kind, u.count]));
      }
    }
    // What camProgram ships is that last step, then its rapids down past stock fed the rest of the way (finerRapids,
    // checked again), its time filled in.
    const time = (c: string) => c.replace(/=(\d+\.\d|\?\.\?)MIN/, '=MIN').replace(/ERSTELLUNG: [\d.]+/, '');
    expect(time(r.code)).toBe(time(finerRapids(joined.code, 'HAAS')));
    // The post's own lines: coolant off on the retract to Z50 (only the first M09 alone, after the first G52), no
    // operation's retract left before it, the tool check on the tool's comment, the time on the M30 line.
    const text = r.code.split('\n').map((l) => l.replace(/^N\d+ /, ''));
    expect(text.filter((l) => l === 'M09')).toHaveLength(1);
    expect(text.filter((l) => l === 'G00 Z50. M09').length).toBe(text.filter((l) => /T\d+ M6$/.test(l)).length);
    text.forEach((l, k) => l === 'G00 Z50. M09' && expect(text[k - 1]).not.toMatch(/^G00 Z[\d.]+$/));
    // A flip's first tool keeps its comment and its own check after the clamping notes.
    const named = text.flatMap((l, k) => (/T\d+ M6$/.test(l) ? [text[k + 1]] : []));
    expect(named.filter((l) => l.startsWith('M01 ('))).toHaveLength(named.length - (r.setups.length - 1));
    expect(text.filter((l) => l === 'M01 (CHECK TOOL)')).toHaveLength(r.setups.length - 1);
    expect(text.at(-2)).toMatch(/^M30 \( Gesamt-Bearbeitungszeit =\d+\.\dMIN \)$/);
  }, 600_000);
});

describe('no lift where the next cut starts', () => {
  // Hunt 2026-11-29 (a real part, and this one 3 times): a piece ended where the next began, at its depth, and the tool went
  // up to the clearance and straight back down to the same place (3 lines and the air time, for nothing).
  it('feat-pockets-more in POM: never up and back down to the same X/Y and depth', async () => {
    // The blank as the page makes it (7 mm over in Z).
    const { r } = await plan('feat-pockets-more', 'POM', 7);
    const text = r.code.split('\n').map((l) => l.replace(/^N\d+ /, '').replace(/\s*\(.*\)$/, ''));
    const zOf = (l: string) => Number(l.match(/Z(-?[\d.]+)/)?.[1]);
    const back = text.flatMap((l, k) => {
      if (k < 1 || !/^G00 Z/.test(l) || !/^G00 Z/.test(text[k + 1] ?? '') || !/^G01 Z/.test(text[k + 2] ?? '')) return [];
      // The depth the tool was at before going up, from the last line that set Z.
      const before = text.slice(0, k).reverse().find((x) => /Z-?[\d.]/.test(x));
      return before && zOf(before) === zOf(text[k + 2]) ? [k] : [];
    });
    expect(back).toEqual([]);
    expect(r.check.match).toBeGreaterThan(0.99);
  }, 600_000);
});
