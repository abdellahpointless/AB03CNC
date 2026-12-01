import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepMesh } from '../src/lib/step';
import { recognizeFaces, type Feature } from '../src/lib/cam/recognize';
import { exactFaces } from '../src/lib/cam/faces';
import { meshBrep } from '../src/lib/plan/stepBrep';

/*
 * The full-coverage brief's catalogue (tools/test-part/make_catalogue_parts.py): 43 parts, each shape keyed with what a
 * 3-axis CAM must do with it ("typed": find and cut it; "flag:<REASON>": say why not). A ratchet, not a pass mark: each
 * part's record (catalogue.record.json) says how many typed shapes the recognizer finds exactly today, how many faces no
 * shape owns and how much material no shape explains; none may get worse. A key's field the recognizer has no word for
 * (a hole pattern, a pocket's floor radius) is not compared; one it has (corner, depth...) is, strictly.
 *
 *   RECORD=1 npx vitest run tests/camCatalogue.test.ts   (writes the record after a recognizer fix)
 */
type Want = Omit<Feature, 'faces'> & { expect?: string };
const FIELDS = new Set(['kind', 'from', 'box', 'axis', 'at', 'dir', 'on', 'd', 'depth', 'through', 'open', 'point', 'angle', 'corner', 'width', 'wide', 'curved', 'height', 'size', 'r', 'count']);
const RECORD = 'tests/models/catalogue.record.json';
const PARTS = readdirSync('tests/models')
  .filter((f) => /^(cat|pair)-.*\.step$/.test(f) && existsSync(`tests/models/${f.slice(0, -5)}.json`))
  .map((f) => f.slice(0, -5))
  .sort();

function same(got: Feature, want: Want): boolean {
  const { faces: _f, ...g } = got;
  for (const k of new Set([...Object.keys(g), ...Object.keys(want)])) {
    if (!FIELDS.has(k)) continue;
    const [a, b] = [(g as Record<string, unknown>)[k], (want as Record<string, unknown>)[k]];
    if (a === undefined || b === undefined) return false;
    const tol = k === 'box' ? 0.02 : 0.01;
    if (typeof b === 'number' ? Math.abs((a as number) - b) > tol : Array.isArray(b) && typeof b[0] === 'number' ? (a as number[]).length !== b.length || (a as number[]).some((v, i) => Math.abs(v - (b as number[])[i]) > tol) : JSON.stringify(a) !== JSON.stringify(b)) return false;
  }
  return true;
}

interface Score { typed: number; found: number; unowned: number; unexplainedMm3: number }
const scores: Record<string, Score> = {};

describe('the catalogue (ratchet: no part reads worse than its record)', () => {
  const record: Record<string, Score> = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : {};

  it.each(PARTS)('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(`tests/models/${name}.step`));
    const { tris, faces } = await stepMesh(bytes);
    const brep = meshBrep(bytes, tris, faces);
    expect(brep, 'the B-rep matches the mesh').toBeDefined();
    const r = recognizeFaces(tris, faces, exactFaces(tris, faces, brep));
    const key: Want[] = JSON.parse(readFileSync(`tests/models/${name}.json`, 'utf8')).features;
    const left = [...r.features];
    let found = 0;
    const typed = key.filter((w) => w.expect === 'typed');
    for (const w of typed) {
      const i = left.findIndex((g) => same(g, w));
      if (i >= 0) {
        found++;
        left.splice(i, 1);
      }
    }
    const s: Score = { typed: typed.length, found, unowned: r.unowned.length, unexplainedMm3: Math.round(r.unexplained.reduce((t, u) => t + u.mm3, 0) * 10) / 10 };
    scores[name] = s;
    const was = record[name];
    if (process.env.RECORD || !was) return;
    expect(s.found, 'typed shapes found exactly').toBeGreaterThanOrEqual(was.found);
    expect(s.unowned, 'faces no shape owns').toBeLessThanOrEqual(was.unowned);
    expect(s.unexplainedMm3, 'material no shape explains (mm³)').toBeLessThanOrEqual(was.unexplainedMm3 + 1);
  }, 600_000);

  it('has a record for every part (RECORD=1 writes it)', () => {
    if (process.env.RECORD) writeFileSync(RECORD, JSON.stringify(Object.fromEntries(Object.entries(scores).sort()), null, 1) + '\n');
    else expect(PARTS.filter((p) => !record[p])).toEqual([]);
  });
});
