import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { recognizeFaces, type Feature } from '../src/lib/cam/recognize';
import { toolFor } from '../src/lib/cam/shapeTool';

/* The shape picker's tool for a recognised shape: the sizes that bound it, from the shape alone. */
const f = (x: Partial<Feature> & Pick<Feature, 'kind'>): Feature => ({ from: ['Z+'], faces: [], ...x });

describe('the tool a shape needs', () => {
  it('drills a hole of its Ø; a blind one with no drill point is flat-bottomed', () => {
    expect(toolFor(f({ kind: 'hole', axis: 'Z', d: 5, depth: 11.2, through: false }))).toEqual({ key: 'drill', d: 5, depth: 11.2, through: false, flat: true });
    expect(toolFor(f({ kind: 'hole', axis: 'Z', d: 3.6, depth: 14.6, through: true }))).toEqual({ key: 'drill', d: 3.6, depth: 14.6, through: true, flat: false });
    expect(toolFor(f({ kind: 'hole', axis: 'Z', d: 4, depth: 6, point: 118 }))).toMatchObject({ flat: false });
  });

  it('bounds a milled shape’s mill by twice its inside corner and by its width', () => {
    expect(toolFor(f({ kind: 'pocket', corner: 3, depth: 8 }))).toEqual({ key: 'mill', max: 6, depth: 8, draft: undefined });
    expect(toolFor(f({ kind: 'slot', corner: 1, width: 1.6, depth: 4 }))).toMatchObject({ max: 1.6 });
    expect(toolFor(f({ kind: 'step', depth: 10 }))).toMatchObject({ key: 'mill', max: undefined });
  });

  it('gives chamfers and countersinks the 90° graver, other angles their own; rounds and fillets their radius', () => {
    expect(toolFor(f({ kind: 'chamfer', size: 0.5, angle: 45 }))).toEqual({ key: 'graver', size: 0.5 });
    expect(toolFor(f({ kind: 'countersink', d: 10, angle: 90 }))).toEqual({ key: 'graver', d: 10 });
    expect(toolFor(f({ kind: 'chamfer', size: 0.3, angle: 54.736 }))).toEqual({ key: 'chamferAngle', angle: 54.74, size: 0.3 });
    expect(toolFor(f({ kind: 'round', r: 3 }))).toEqual({ key: 'cornerRound', r: 3 });
    expect(toolFor(f({ kind: 'fillet', r: 2 }))).toEqual({ key: 'fillet', r: 2 });
  });

  it('names a tool for every shape of a real test part', async () => {
    const { tris, faces } = await stepMesh(new Uint8Array(readFileSync('tests/models/rule-hole-slot-end.step')));
    const shapes = recognizeFaces(tris, faces).features;
    expect(shapes.map((s) => toolFor(s).key)).toEqual(['drill', 'mill']);
    expect(toolFor(shapes[1])).toMatchObject({ max: 2, depth: 6 });
  });
});
