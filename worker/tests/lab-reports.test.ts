import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { ensureSchema } from '../schema';
import { HttpError } from '../http';
import type { AuthedUser, Ctx } from '../context';
import { handleCreateReport, handleGetReportFile, handleListReports, handlePutReportFile, handleReportDone, MAX_SHOT } from '../routes/labReports';
import { handleLabApproved, handleLabMade } from '../routes/lab';

// Problems reported on parts (A087): every lab user sees them all and may mark one done, which deletes its files.
let mf: Miniflare;
let DB: D1Database;
const admin: AuthedUser = { id: 'u-admin', username: 'chef', role: 'ADMIN' };
const other: AuthedUser = { id: 'u-2', username: 'second', role: 'ADMIN' };
const omar: AuthedUser = { id: 'u-omar', username: 'omar', role: 'MACHINIST', toolpathBeta: true };

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-01-01', script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] }));
  DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  await ensureSchema(DB, 'ma');
}, 60_000);
afterAll(() => mf?.dispose());

type Out = { status: number; res?: Response };
const call = (handler: (c: Ctx) => Promise<Response>, user: AuthedUser, opts: { method?: string; json?: unknown; bytes?: Uint8Array; params?: Record<string, string>; query?: string; region?: string } = {}): Promise<Out> => {
  const url = new URL(`https://cnc.test/api/lab/reports${opts.query ?? ''}`);
  const init: RequestInit = opts.json !== undefined ? { method: 'POST', body: JSON.stringify(opts.json), headers: { 'Content-Type': 'application/json' } } : opts.bytes ? { method: 'PUT', body: opts.bytes } : { method: opts.method ?? 'GET' };
  return handler({ env: { DB, REGION: opts.region ?? 'ma' } as Ctx['env'], request: new Request(url, init), url, params: opts.params ?? {}, user }).then(
    (res) => ({ status: res.status, res }),
    (e) => (e instanceof HttpError ? { status: e.status } : Promise.reject(e)),
  );
};
const jpeg = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i === 0 ? 0xff : i === 1 ? 0xd8 : i % 251));

describe('part problem reports', () => {
  it('a report with its screenshot and STEP file (over 1 MB: several chunks) comes back whole; done deletes the files', async () => {
    const made = await call(handleCreateReport, admin, { json: { part: 'P-1', text: 'Roughs the wrong side' } });
    expect(made.status).toBe(200);
    const { id } = (await made.res!.json()) as { id: number };
    const shot = jpeg(1500);
    const step = new Uint8Array(2_500_000).map((_, i) => i % 253);
    expect((await call(handlePutReportFile, admin, { bytes: shot, params: { id: String(id), kind: 'shot' } })).status).toBe(200);
    expect((await call(handlePutReportFile, admin, { bytes: step, params: { id: String(id), kind: 'step' }, query: '?name=P-1%20(a).stp' })).status).toBe(200);
    // Once only.
    expect((await call(handlePutReportFile, admin, { bytes: shot, params: { id: String(id), kind: 'shot' } })).status).toBe(409);
    // Another lab user sees it and gets its files back exactly.
    const list = (await (await call(handleListReports, other)).res!.json()) as { reports: { id: number; by: string; stepName: string; stepSize: number; hasShot: boolean; doneAt: number | null }[] };
    expect(list.reports.find((r) => r.id === id)).toMatchObject({ by: 'chef', stepName: 'P-1 (a).stp', stepSize: step.byteLength, hasShot: true, doneAt: null });
    const gotStep = await call(handleGetReportFile, other, { params: { id: String(id), kind: 'step' } });
    expect(gotStep.res!.headers.get('Content-Disposition')).toBe('attachment; filename="P-1 (a).stp"');
    expect(new Uint8Array(await gotStep.res!.arrayBuffer())).toEqual(step);
    const gotShot = await call(handleGetReportFile, other, { params: { id: String(id), kind: 'shot' } });
    expect(gotShot.res!.headers.get('Content-Type')).toBe('image/jpeg');
    expect(new Uint8Array(await gotShot.res!.arrayBuffer())).toEqual(shot);
    // Done by another lab user: the files go, the text and who stay.
    expect((await call(handleReportDone, other, { method: 'POST', params: { id: String(id) } })).status).toBe(200);
    expect((await DB.prepare('SELECT COUNT(*) AS n FROM lab_report_files WHERE report_id = ?').bind(id).first<{ n: number }>())?.n).toBe(0);
    const after = (await (await call(handleListReports, admin)).res!.json()) as { reports: { id: number; doneBy: string; hasShot: boolean; stepSize: number | null; text: string }[] };
    expect(after.reports.find((r) => r.id === id)).toMatchObject({ doneBy: 'second', hasShot: false, stepSize: null, text: 'Roughs the wrong side' });
    expect((await call(handleGetReportFile, admin, { params: { id: String(id), kind: 'step' } })).status).toBe(404);
  }, 60_000);

  it('files only from its author, only images as screenshots, never over the size', async () => {
    const { id } = (await (await call(handleCreateReport, admin, { json: { part: 'P-2', text: 'x' } })).res!.json()) as { id: number };
    expect((await call(handlePutReportFile, other, { bytes: jpeg(10), params: { id: String(id), kind: 'shot' } })).status).toBe(403);
    expect((await call(handlePutReportFile, admin, { bytes: Uint8Array.from([60, 115, 118, 103]), params: { id: String(id), kind: 'shot' } })).status).toBe(400);
    expect((await call(handlePutReportFile, admin, { bytes: jpeg(MAX_SHOT + 1), params: { id: String(id), kind: 'shot' } })).status).toBe(413);
    expect((await call(handlePutReportFile, admin, { bytes: jpeg(10), params: { id: String(id), kind: 'other' } })).status).toBe(404);
    expect((await call(handleCreateReport, admin, { json: { part: 'P-3', text: '  ' } })).status).toBe(400);
  });

  it('is not there for anyone who may not use the lab', async () => {
    expect((await call(handleListReports, omar)).status).toBe(404);
    expect((await call(handleCreateReport, omar, { json: { part: 'P', text: 'x' } })).status).toBe(404);
    expect((await call(handleListReports, admin, { region: 'tr' })).status).toBe(404);
  });
});

describe('parts approved in the batch (A088)', () => {
  it('are listed with who approved them; a program downloaded before becomes approved, counted once', async () => {
    const h = 'd'.repeat(64);
    expect((await call(handleLabMade, admin, { json: { hash: h, via: 'download' } })).status).toBe(200);
    const r = await call(handleLabMade, other, { json: { hash: h, via: 'approved', part: 'P-9' } });
    expect(((await r.res!.json()) as { count: number }).count).toBe(1);
    const list = (await (await call(handleLabApproved, admin)).res!.json()) as { parts: { part: string; by: string }[] };
    expect(list.parts).toEqual([expect.objectContaining({ part: 'P-9', by: 'second' })]);
    // Approved needs its part's name.
    expect((await call(handleLabMade, admin, { json: { hash: 'e'.repeat(64), via: 'approved' } })).status).toBe(400);
    expect((await call(handleLabApproved, omar)).status).toBe(404);
  });
});
