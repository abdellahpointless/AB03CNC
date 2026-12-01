import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, it } from 'vitest';
import { stepMesh } from '../../src/lib/step';
import { camProgram, modelShapes } from '../../src/lib/cam/program';
import { layouts } from '../../src/lib/cam/layouts';
import { haasTools } from '../../src/lib/defaultTools';
import { runGates, type GateId } from '../../src/lib/verify/gates';
import { meshBrep } from '../../src/lib/plan/stepBrep';
import type { Feature } from '../../src/lib/cam/recognize';

/*
 * Phase 0 of the owner's full-coverage brief: today's planner measured, before any new planning code. Every test part in
 * tests/models (and, given DEV_STEP_DIR, the development STEP parts kept out of the repo) is planned as the page plans it
 * (first layout that fits), the gates I1-I6 run on it, and its shapes are matched to its answer key where it has one.
 * Writes <PLAN_BASELINE>/phase0.json (per part) and phase0.md (the summary with each rate's 95 % upper bound, 3/n at zero).
 *
 *   PLAN_BASELINE=<dir> [DEV_STEP_DIR=<dir>] [ONLY=name,name] [NO_BREP=1] npx vitest run tests/plan/phase0Baseline.test.ts
 */
const OUT = process.env.PLAN_BASELINE;
const IDS: GateId[] = ['I1', 'I2', 'I3', 'I4', 'I5', 'I6'];

type Want = Omit<Feature, 'faces'> & { expect?: string };
interface Row {
  part: string;
  set: 'synthetic' | 'dev';
  material: string;
  error?: string;
  /** Read with the file's exact surfaces (its B-rep matched the mesh). */
  exact?: boolean;
  ms?: number;
  minutes?: number;
  setups?: string[];
  gates?: Record<GateId, { pass: boolean; count: number; detail: string[] }>;
  blocked?: boolean;
  residualMm3?: number;
  unexplainedMm3?: number;
  flags?: string[];
  /** Answer-key shapes found exactly (kind, sides, sizes, box), of all; shapes found that the key does not have. */
  keyFound?: number;
  keyTotal?: number;
  extra?: number;
  missing?: string[];
}

/** A found shape is the wanted one: kind and sides, sizes to 0.01 mm, box to 0.02 mm (camRecognize.test.ts's rule). */
function same(got: Feature, want: Want): boolean {
  const { faces: _f, ...g } = got;
  const { expect: _e, ...w } = want;
  const keys = new Set([...Object.keys(g), ...Object.keys(w)]);
  for (const k of keys) {
    const [a, b] = [(g as Record<string, unknown>)[k], (w as Record<string, unknown>)[k]];
    if (a === undefined || b === undefined) return false;
    const tol = k === 'box' ? 0.02 : 0.01;
    if (typeof b === 'number' ? Math.abs((a as number) - b) > tol : Array.isArray(b) && typeof b[0] === 'number' ? (a as number[]).length !== b.length || (a as number[]).some((v, i) => Math.abs(v - (b as number[])[i]) > tol) : JSON.stringify(a) !== JSON.stringify(b)) return false;
  }
  return true;
}

const upper = (fails: number, n: number) => (n ? Math.min(1, fails === 0 ? 3 / n : (fails + 1.96 * Math.sqrt(fails)) / n) : NaN);
const pct = (v: number) => `${(v * 100).toFixed(1)} %`;

describe.skipIf(!OUT)('Phase 0 baseline (today’s planner)', () => {
  it('plans every part, runs the gates, scores recognition', async () => {
    const parts: { file: string; set: Row['set']; material: string }[] = [
      ...readdirSync('tests/models').filter((f) => f.endsWith('.step')).sort().map((f) => ({ file: join('tests/models', f), set: 'synthetic' as const, material: 'ALU' })),
      ...(process.env.DEV_STEP_DIR ? readdirSync(process.env.DEV_STEP_DIR).filter((f) => /\.(step|stp)$/i.test(f)).sort().map((f) => ({ file: join(process.env.DEV_STEP_DIR!, f), set: 'dev' as const, material: 'ALU' })) : []),
    ].filter((p) => !process.env.ONLY || process.env.ONLY.split(',').some((o) => basename(p.file).startsWith(o)));
    const rows: Row[] = [];
    for (const p of parts) {
      const name = basename(p.file).replace(/\.(step|stp)$/i, '');
      // A development part is named by its place in the list, never by its file (customer data).
      const row: Row = { part: p.set === 'dev' ? `dev-${rows.filter((r) => r.set === 'dev').length + 1}` : name, set: p.set, material: p.material };
      try {
        const bytes = new Uint8Array(readFileSync(p.file));
        const { tris, faces } = await stepMesh(bytes);
        // The file's exact surfaces where its B-rep matches the mesh, as the page reads a STEP part (NO_BREP: fitted only).
        const brep = process.env.NO_BREP ? undefined : meshBrep(bytes, tris, faces);
        row.exact = !!brep;
        const ls = layouts(tris);
        const l = ls[Math.max(0, ls.findIndex((x) => x.fits))];
        const raw = l.size.map((v, k) => Math.round((v + [4, 4, 7][k]) * 10) / 10) as [number, number, number];
        const input = { tris, faces, brep, material: p.material, tools: haasTools, brand: 'HAAS', raw, orient: { side: l.side, spin: l.spin } };
        const t0 = performance.now();
        const r = camProgram(input);
        row.ms = Math.round(performance.now() - t0);
        row.minutes = +r.check.minutes.toFixed(2);
        row.setups = r.setups.map((s) => s.side);
        const g = runGates(input, r);
        row.gates = Object.fromEntries(IDS.map((id) => [id, { pass: g.gates[id].pass, count: g.gates[id].count, detail: g.gates[id].detail.slice(0, 6) }])) as Row['gates'];
        row.blocked = g.blocked;
        row.residualMm3 = +g.residualMm3.toFixed(1);
        row.unexplainedMm3 = +g.unexplainedMm3.toFixed(1);
        row.flags = g.flags.map((f) => `${f.reason}: ${f.detail}`);
        const keyFile = p.file.replace(/\.(step|stp)$/i, '.json');
        if (p.set === 'synthetic' && existsSync(keyFile)) {
          const key: Want[] = JSON.parse(readFileSync(keyFile, 'utf8')).features ?? [];
          const found = [...(modelShapes(input) ?? [])];
          let hit = 0;
          const missing: string[] = [];
          for (const w of key) {
            const i = found.findIndex((f) => same(f, w));
            if (i >= 0) {
              hit++;
              found.splice(i, 1);
            } else missing.push(w.kind);
          }
          Object.assign(row, { keyFound: hit, keyTotal: key.length, extra: found.length, missing });
        }
      } catch (e) {
        row.error = String(e).slice(0, 160);
      }
      rows.push(row);
    }
    mkdirSync(OUT!, { recursive: true });
    writeFileSync(join(OUT!, 'phase0.json'), JSON.stringify(rows, null, 1));
    writeFileSync(join(OUT!, 'phase0.md'), summary(rows));
  }, 4 * 3600_000);
});

function summary(rows: Row[]): string {
  const ok = rows.filter((r) => !r.error);
  const lines: string[] = ['# Phase 0 baseline: today’s planner against the brief’s gates', ''];
  for (const set of ['synthetic', 'dev'] as const) {
    const s = ok.filter((r) => r.set === set);
    if (!s.length) continue;
    const blocked = s.filter((r) => r.blocked).length;
    lines.push(`## ${set === 'synthetic' ? 'Synthetic parts' : 'Development parts'} (${s.length} planned, ${rows.filter((r) => r.set === set && r.error).length} failed to plan)`, '');
    lines.push(`- Blocked by at least one gate: ${blocked} of ${s.length} (${pct(blocked / s.length)}; clean rate's error bound ${pct(upper(blocked, s.length))})`);
    for (const id of IDS) {
      const f = s.filter((r) => !r.gates![id].pass).length;
      lines.push(`- ${id} failed on ${f} part(s) (95 % upper bound on its rate: ${pct(upper(f, s.length))})`);
    }
    const res = s.reduce((t, r) => t + (r.residualMm3 ?? 0), 0);
    const un = s.reduce((t, r) => t + (r.unexplainedMm3 ?? 0), 0);
    lines.push(`- Stock left: ${res.toFixed(0)} mm³, of it with no reason: ${un.toFixed(0)} mm³`);
    const keyed = s.filter((r) => r.keyTotal);
    if (keyed.length) {
      const total = keyed.reduce((t, r) => t + r.keyTotal!, 0);
      const found = keyed.reduce((t, r) => t + r.keyFound!, 0);
      lines.push(`- Shapes found exactly (answer keys): ${found} of ${total} (${pct(found / total)}; error bound ${pct(upper(total - found, total))}), shapes found that no key has: ${keyed.reduce((t, r) => t + r.extra!, 0)}`);
    }
    const ms = s.map((r) => r.ms!).sort((a, b) => a - b);
    lines.push(`- Planning time: median ${(ms[ms.length >> 1] / 1000).toFixed(1)} s, slowest ${(ms[ms.length - 1] / 1000).toFixed(1)} s`, '');
    lines.push('| part | setups | min | blocked | failed gates | left mm³ (no reason) | key found | flags |', '|---|---|---|---|---|---|---|---|');
    for (const r of s)
      lines.push(`| ${r.part} | ${r.setups!.join(' ')} | ${r.minutes} | ${r.blocked ? 'yes' : ''} | ${IDS.filter((id) => !r.gates![id].pass).map((id) => `${id}×${r.gates![id].count}`).join(' ')} | ${r.residualMm3} (${r.unexplainedMm3}) | ${r.keyTotal ? `${r.keyFound}/${r.keyTotal}${r.extra ? ` +${r.extra}` : ''}` : ''} | ${r.flags!.length} |`);
    lines.push('');
  }
  const errs = rows.filter((r) => r.error);
  if (errs.length) lines.push('## Could not plan', '', ...errs.map((r) => `- ${r.part}: ${r.error}`), '');
  return lines.join('\n');
}
