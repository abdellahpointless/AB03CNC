import { describe, expect, it } from 'vitest';
import { readTris } from '../src/lib/model';

// Hunt A1-7: a model with no thickness is no part (it was planned as '10 x 10 x 0 mm').
const stl = (tris: number[][][]) =>
  new TextEncoder().encode(`solid t\n${tris.map((t) => `facet normal 0 0 1\nouter loop\n${t.map((v) => `vertex ${v.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid t\n`);

describe('a model to plan', () => {
  it('a single flat triangle cannot be read as a part', async () => {
    expect(await readTris(stl([[[0, 0, 0], [10, 0, 0], [0, 10, 0]]]))).toEqual({ error: 'unreadable' });
  });

  it('a solid one is read', async () => {
    const r = await readTris(stl([[[0, 0, 0], [10, 0, 0], [0, 10, 0]], [[0, 0, 5], [10, 0, 5], [0, 10, 5]]]));
    expect('error' in r).toBe(false);
  });
});
