import { describe, expect, it } from 'vitest';
import { faceText, FONTS, textOk, textStrokes } from '../src/lib/cam/strokeFont';

const xs = (s: [number, number][][]) => s.flat().map((p) => p[0]);
const ys = (s: [number, number][][]) => s.flat().map((p) => p[1]);

describe('engraving fonts (A055)', () => {
  it('draws a capital as high as asked, on the baseline, in every font', () => {
    for (const font of FONTS) {
      const { strokes, width } = textStrokes('H', font, 5);
      expect(strokes.length).toBeGreaterThan(0);
      expect(Math.min(...ys(strokes))).toBeCloseTo(0, 5);
      // The Hershey capitals stand 21 units of 22 over the baseline: 5 mm asked, 5 mm drawn (Bold's double stroke a hair over).
      expect(Math.max(...ys(strokes))).toBeGreaterThan(4.7);
      expect(Math.max(...ys(strokes))).toBeLessThan(5.3);
      expect(Math.max(...xs(strokes))).toBeLessThanOrEqual(width + 1e-9);
    }
  });

  it('lays the letters left to right, a space as half a capital, and scales with the height', () => {
    const one = textStrokes('AB', 'plain', 3);
    const spaced = textStrokes('A B', 'plain', 3);
    expect(spaced.width - one.width).toBeCloseTo((10 * 3) / 21, 9);
    expect(textStrokes('AB', 'plain', 6).width).toBeCloseTo(2 * one.width, 9);
    const a = textStrokes('A', 'plain', 3).width;
    // B's strokes all lie after A's box.
    const bOnly = one.strokes.slice(textStrokes('A', 'plain', 3).strokes.length);
    expect(Math.min(...xs(bOnly))).toBeGreaterThanOrEqual(a - 1e-9);
  });

  it('takes only printable ASCII, 40 characters at most', () => {
    expect(textOk('PART 12-B')).toBe(true);
    expect(textOk('')).toBe(false);
    expect(textOk('   ')).toBe(false);
    expect(textOk('Ç')).toBe(false);
    expect(textOk('A\nB')).toBe(false);
    expect(textOk('x'.repeat(41))).toBe(false);
  });

  it('puts the text flat on its face, centred where clicked, readable from outside', () => {
    const tx = { text: 'AB', font: 'plain' as const, height: 4, turn: 0, at: [10, 20, 5] };
    const { width } = textStrokes('AB', 'plain', 4);
    const top = faceText(tx, [0, 0, 1]).flat();
    expect(top.every((p) => Math.abs(p[2] - 5) < 1e-9)).toBe(true);
    expect(Math.min(...top.map((p) => p[0]))).toBeGreaterThanOrEqual(10 - width / 2 - 1e-9);
    expect(Math.max(...top.map((p) => p[0]))).toBeLessThanOrEqual(10 + width / 2 + 1e-9);
    expect(Math.min(...top.map((p) => p[1]))).toBeCloseTo(20 - 2, 5);
    // On the top face the baseline runs along +X and the letters stand up along +Y.
    const strokes = faceText(tx, [0, 0, 1]);
    const midX = (st: number[][]) => st.reduce((t, p) => t + p[0], 0) / st.length;
    expect(midX(strokes[0])).toBeLessThan(midX(strokes[strokes.length - 1]));
    // On the Y- face: in its plane, lifted off it outward (to -Y), reading along +X from outside (u × v = d).
    const side = faceText({ ...tx, at: [10, 0, 5] }, [0, -1, 0], 0.03).flat();
    expect(side.every((p) => Math.abs(p[1] + 0.03) < 1e-9)).toBe(true);
    expect(Math.min(...side.map((p) => p[2]))).toBeCloseTo(5 - 2, 5);
    // Turned a quarter: the baseline runs along the face's up (+Y on the top face).
    const span = (pts: number[][], k: number) => Math.max(...pts.map((p) => p[k])) - Math.min(...pts.map((p) => p[k]));
    const turned = faceText({ ...tx, turn: 90 }, [0, 0, 1]).flat();
    expect(span(turned, 1)).toBeCloseTo(span(top, 0), 9);
    expect(span(turned, 0)).toBeCloseTo(span(top, 1), 9);
  });
});
