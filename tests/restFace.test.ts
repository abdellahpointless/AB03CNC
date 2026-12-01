import { describe, expect, it } from 'vitest';
import { restFace } from '../src/lib/restFace';
import { IDENTITY, type Mat3 } from '../src/lib/orient';
import type { Vec } from '../src/lib/toolpath';

/*
 * You (2026-12-01): a click anywhere on the part in the simulation rests it on the parallels by the face under that point.
 * A flange 40 x 20 x 5 on top (Z0), a body 20 x 10 hanging 20 under it (the seal cage, turned over).
 */

/** A rectangle at height z, x0..x1 by y0..y1, its two triangles turned to face down (or up). */
const quad = (x0: number, y0: number, x1: number, y1: number, z: number, up: boolean): number[] => {
  const a = [x0, y0, z], b = [x1, y0, z], c = [x1, y1, z], d = [x0, y1, z];
  return up ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c];
};
const flangeRing = [...quad(-20, -10, 20, -5, -5, false), ...quad(-20, 5, 20, 10, -5, false), ...quad(-20, -5, -10, 5, -5, false), ...quad(10, -5, 20, 5, -5, false)];
const part = [...quad(-20, -10, 20, 10, 0, true), ...flangeRing, ...quad(-10, -5, 10, 5, -25, false)];

describe('the face a part rests on, picked in the simulation', () => {
  it('a click on the flange’s top rests it on the flange’s underside, both sides of the body lit', () => {
    const r = restFace([{ pos: part }], IDENTITY, [0, 0, 0], [15, 8, 0], [0, 0, 1])!;
    expect(r.z).toBeCloseTo(-5, 6);
    expect(r.bottom).toBeCloseTo(-25, 6);
    // The whole underside round the body: its 8 triangles.
    expect(r.tris.length).toBe(flangeRing.length);
  });

  it('a click on the underside itself rests it there; one on the body rests it on its own bottom', () => {
    expect(restFace([{ pos: part }], IDENTITY, [0, 0, 0], [15, 8, -5], [0, 0, -1])!.z).toBeCloseTo(-5, 6);
    const side = restFace([{ pos: part }], IDENTITY, [0, 0, 0], [10, 0, -15], [1, 0, 0])!;
    expect(side.z).toBeCloseTo(-25, 6);
    expect(side.z).toBeCloseTo(side.bottom, 6);
  });

  it('reads the clamping’s frame (turned over: the flange under) and a grid surface’s normals over its corners’ turn', () => {
    // Turned 180° about X, its top at Z0: the part's flange is now its bottom, the body standing on it.
    const R: Mat3 = [1, 0, 0, 0, -1, 0, 0, 0, -1];
    const t: Vec = [0, 0, -25];
    const turned = restFace([{ pos: part }], R, t, [0, 0, -25], [0, 0, -1]);
    // The body's end is now its top (looking up): the material under it ends on the flange's top, the part's bottom.
    expect(turned!.z).toBeCloseTo(-25, 6);
    // Corners turned the wrong way (a surface drawn from both sides), the normals say which way it looks.
    const flipped = flangeRing.slice();
    for (let i = 0; i < flipped.length; i += 9) for (let k = 0; k < 3; k++) [flipped[i + 3 + k], flipped[i + 6 + k]] = [flipped[i + 6 + k], flipped[i + 3 + k]];
    const nor = flipped.map((_, i) => (i % 3 === 2 ? -1 : 0));
    const r = restFace([{ pos: flipped, nor }], IDENTITY, [0, 0, 0], [15, 8, 0], [0, 0, 1])!;
    expect(r.z).toBeCloseTo(-5, 6);
  });

  it('nothing under the point (a click off the part): no face', () => {
    expect(restFace([{ pos: quad(-5, -5, 5, 5, 0, true) }], IDENTITY, [0, 0, 0], [0, 0, 0], [0, 0, 1])).toBeNull();
  });
});
