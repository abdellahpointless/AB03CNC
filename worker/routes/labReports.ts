import { HttpError, json, readBytes, readJson } from '../http';
import type { Ctx } from '../context';
import { auditCtx } from '../security';
import { requireLab } from './lab';

/*
 * Problems found on a part (the owner, 2026-12-02, A087): a text, a screenshot of the 3D view where it happened and the
 * part's STEP file, from anyone who may use the lab. Every one of them sees every report and may mark it done; done, its
 * files are deleted (the text and who and when stay). The files live in D1 in chunks (a value is 2 MB at most there).
 */

export const MAX_STEP = 20 * 1024 * 1024;
export const MAX_SHOT = 3 * 1024 * 1024;
/** Files of open reports, all together: well under the free plan's 500 MB database. */
export const MAX_OPEN_BYTES = 200 * 1024 * 1024;
const CHUNK = 1_000_000;
const KINDS = new Set(['shot', 'step']);

const idOf = (ctx: Ctx) => {
  const id = Number(ctx.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, 'Not found');
  return id;
};
const kindOf = (ctx: Ctx) => {
  const kind = ctx.params.kind;
  if (!KINDS.has(kind)) throw new HttpError(404, 'Not found');
  return kind as 'shot' | 'step';
};
/** A file name as kept and given back: what a download header and a file system take. */
const cleanName = (s: string | null) =>
  (s ?? '')
    .replace(/[^\w .()+-]/g, '_')
    .slice(0, 120)
    .trim() || 'part.stp';

type Row = { id: number; part: string; text: string; username: string; created_at: number; done_by: string | null; done_at: number | null; step_name: string | null; step_size: number | null; shot_size: number | null };

// GET /api/lab/reports  -> every report, newest first (open ones first)
export async function handleListReports(ctx: Ctx): Promise<Response> {
  await requireLab(ctx);
  const { results } = await ctx.env.DB.prepare('SELECT id, part, text, username, created_at, done_by, done_at, step_name, step_size, shot_size FROM lab_reports ORDER BY done_at IS NOT NULL, created_at DESC LIMIT 500').all<Row>();
  return json({
    reports: results.map((r) => ({ id: r.id, part: r.part, text: r.text, by: r.username, at: r.created_at, doneBy: r.done_by, doneAt: r.done_at, stepName: r.step_name, stepSize: r.step_size, hasShot: r.shot_size !== null })),
  });
}

// POST /api/lab/reports { part, text }  -> { id }
export async function handleCreateReport(ctx: Ctx): Promise<Response> {
  await requireLab(ctx);
  const body = await readJson<{ part?: unknown; text?: unknown }>(ctx.request, 16 * 1024);
  const part = typeof body.part === 'string' ? body.part.trim().slice(0, 120) : '';
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
  if (!part || !text) throw new HttpError(400, 'A part and a text are needed.');
  const row = await ctx.env.DB.prepare('INSERT INTO lab_reports (part, text, username, created_at) VALUES (?, ?, ?, ?) RETURNING id').bind(part, text, ctx.user!.username, Date.now()).first<{ id: number }>();
  await auditCtx(ctx, 'lab_report_created', `#${row!.id} ${part}`);
  return json({ id: row!.id });
}

// PUT /api/lab/reports/:id/:kind  (body: the file's bytes; ?name= for the STEP file)  -> its author only, while open, once
export async function handlePutReportFile(ctx: Ctx): Promise<Response> {
  await requireLab(ctx);
  const id = idOf(ctx);
  const kind = kindOf(ctx);
  const r = await ctx.env.DB.prepare('SELECT username, done_at, step_size, shot_size FROM lab_reports WHERE id = ?').bind(id).first<Pick<Row, 'username' | 'done_at' | 'step_size' | 'shot_size'>>();
  if (!r) throw new HttpError(404, 'Not found');
  if (r.username !== ctx.user!.username || r.done_at !== null) throw new HttpError(403, 'Only its author adds files, while it is open.');
  if ((kind === 'step' ? r.step_size : r.shot_size) !== null) throw new HttpError(409, 'That file is there already.');
  const bytes = await readBytes(ctx.request, kind === 'step' ? MAX_STEP : MAX_SHOT);
  if (!bytes.byteLength) throw new HttpError(400, 'Empty file');
  // A screenshot is a JPEG or a PNG, nothing else is ever served back as an image.
  if (kind === 'shot' && !(bytes[0] === 0xff && bytes[1] === 0xd8) && !(bytes[0] === 0x89 && bytes[1] === 0x50)) throw new HttpError(400, 'Not an image');
  const held = await ctx.env.DB.prepare('SELECT COALESCE(SUM(COALESCE(step_size, 0) + COALESCE(shot_size, 0)), 0) AS n FROM lab_reports WHERE done_at IS NULL').first<{ n: number }>();
  if ((held?.n ?? 0) + bytes.byteLength > MAX_OPEN_BYTES) throw new HttpError(409, 'The reports’ storage is full: mark some reports done first.');
  // Chunks a failed try left behind go first; the size is set last (until then the file is not there).
  const db = ctx.env.DB;
  await db.prepare('DELETE FROM lab_report_files WHERE report_id = ? AND kind = ?').bind(id, kind).run();
  const stmts: D1PreparedStatement[] = [];
  for (let at = 0, seq = 0; at < bytes.byteLength; at += CHUNK, seq++) stmts.push(db.prepare('INSERT INTO lab_report_files (report_id, kind, seq, data) VALUES (?, ?, ?, ?)').bind(id, kind, seq, bytes.subarray(at, at + CHUNK)));
  for (let i = 0; i < stmts.length; i += 4) await db.batch(stmts.slice(i, i + 4));
  if (kind === 'step') await db.prepare('UPDATE lab_reports SET step_size = ?, step_name = ? WHERE id = ?').bind(bytes.byteLength, cleanName(ctx.url.searchParams.get('name')), id).run();
  else await db.prepare('UPDATE lab_reports SET shot_size = ? WHERE id = ?').bind(bytes.byteLength, id).run();
  return json({ ok: true });
}

// GET /api/lab/reports/:id/:kind  -> the screenshot (shown) or the STEP file (downloaded)
export async function handleGetReportFile(ctx: Ctx): Promise<Response> {
  await requireLab(ctx);
  const id = idOf(ctx);
  const kind = kindOf(ctx);
  const r = await ctx.env.DB.prepare('SELECT step_name, step_size, shot_size FROM lab_reports WHERE id = ?').bind(id).first<Pick<Row, 'step_name' | 'step_size' | 'shot_size'>>();
  const size = kind === 'step' ? r?.step_size : r?.shot_size;
  if (!r || size === null || size === undefined) throw new HttpError(404, 'Not found');
  const { results } = await ctx.env.DB.prepare('SELECT data FROM lab_report_files WHERE report_id = ? AND kind = ? ORDER BY seq').bind(id, kind).all<{ data: ArrayBuffer }>();
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of results) {
    const part = new Uint8Array(c.data);
    out.set(part.subarray(0, Math.max(0, size - at)), at);
    at += part.byteLength;
  }
  if (at !== size) throw new HttpError(500, 'The file is incomplete.');
  const image = out[0] === 0x89 ? 'image/png' : 'image/jpeg';
  return new Response(out, {
    headers: {
      'Content-Type': kind === 'shot' ? image : 'application/octet-stream',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(kind === 'step' ? { 'Content-Disposition': `attachment; filename="${cleanName(r.step_name)}"` } : {}),
    },
  });
}

// POST /api/lab/reports/:id/done  -> done by this user; its files deleted
export async function handleReportDone(ctx: Ctx): Promise<Response> {
  await requireLab(ctx);
  const id = idOf(ctx);
  const r = await ctx.env.DB.prepare('SELECT part, done_at FROM lab_reports WHERE id = ?').bind(id).first<Pick<Row, 'part' | 'done_at'>>();
  if (!r) throw new HttpError(404, 'Not found');
  if (r.done_at !== null) return json({ ok: true });
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM lab_report_files WHERE report_id = ?').bind(id),
    ctx.env.DB.prepare('UPDATE lab_reports SET done_by = ?, done_at = ?, step_size = NULL, shot_size = NULL WHERE id = ?').bind(ctx.user!.username, Date.now(), id),
  ]);
  await auditCtx(ctx, 'lab_report_done', `#${id} ${r.part}`);
  return json({ ok: true });
}
