import { HttpError, json, num, optNum, readJson, str } from '../http';
import { bumpStmt, type Ctx, type Env } from '../context';
import { MATERIALS, TOOL_CATEGORIES, type Tool } from '../../src/types';
import { requireMachine, type MachineRow } from './fleet';
import { readFeatures } from '../features';
import { loadCatalog } from './catalog';
import { toolFromCatalog } from '../../src/lib/toolCatalog';
export const MAX_TOOLS_PER_MACHINE = 400;
import { defaultToolbox } from '../../src/lib/defaultTools';

interface ToolRow {
  machine: string;
  id: string;
  sort_order: number;
  number: number;
  pocket: number | null;
  category: string;
  description: string;
  diameter: number;
  length: number;
  materials: string | null;
  changed: number;
}

export function rowToTool(r: ToolRow): Tool {
  const t: Tool = {
    id: r.id,
    number: r.number,
    category: r.category as Tool['category'],
    description: r.description,
    diameter: r.diameter,
    length: r.length,
  };
  if (r.pocket !== null && r.pocket !== undefined) t.pocket = r.pocket;
  if (r.changed) t.changed = true;
  if (r.materials) {
    try {
      const m = JSON.parse(r.materials);
      if (Array.isArray(m) && m.length) t.materials = m;
    } catch {
      /* ignore malformed */
    }
  }
  return t;
}

/** A machine of this country that has a tool inventory; anything else is refused. */
export async function validateMachine(env: Env, machine: string): Promise<string> {
  return (await requireMachine(env, machine, { forTools: true })).id;
}

async function assertRoom(env: Env, machine: string, adding: number): Promise<void> {
  if (adding <= 0) return;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM tools WHERE machine = ?').bind(machine).first<{ n: number }>();
  if ((row?.n ?? 0) + adding > MAX_TOOLS_PER_MACHINE) {
    throw new HttpError(400, `A machine can hold at most ${MAX_TOOLS_PER_MACHINE} tools`);
  }
}

function finiteIn(v: unknown, min: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : 0;
}

/** Strict validation for tools coming from the UI. */
export function parseTool(body: any, idOverride?: string): Tool {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Tool body required');
  const id = str(idOverride ?? body.id, 'Tool id', { min: 1, max: 64 });
  const category = str(body.category, 'Category', { min: 1, max: 40 });
  if (!(TOOL_CATEGORIES as string[]).includes(category)) throw new HttpError(400, `Unknown category "${category}"`);
  const materials = Array.isArray(body.materials)
    ? body.materials.filter((m: unknown) => typeof m === 'string' && (MATERIALS as string[]).includes(m))
    : [];
  const pocket = optNum(body.pocket, 'Pocket', { min: 0, max: 9999, integer: true });
  const tool: Tool = {
    id,
    // T0 calls no tool (an empty slot may carry it).
    number: num(body.number, 'Tool number', { min: category === 'empty' ? 0 : 1, max: 999_999_999, integer: true }),
    category: category as Tool['category'],
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 200) : '',
    diameter: num(body.diameter ?? 0, 'Diameter', { min: 0, max: 10_000 }),
    length: num(body.length ?? 0, 'Length', { min: 0, max: 10_000 }),
  };
  if (pocket !== null) tool.pocket = pocket;
  if (materials.length) tool.materials = materials;
  if (body.changed) tool.changed = true;
  return tool;
}

/** Lenient normalisation used when importing old data: never throws, skips junk. */
export function normalizeImportedTool(raw: any, index: number): Tool | null {
  if (!raw || typeof raw !== 'object') return null;
  const number = Number(raw.number);
  if (!Number.isFinite(number)) return null;
  const category = typeof raw.category === 'string' && (TOOL_CATEGORIES as string[]).includes(raw.category) ? raw.category : 'empty';
  const pocketNum = raw.pocket === undefined || raw.pocket === null || raw.pocket === '' ? null : Number(raw.pocket);
  const t: Tool = {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : `imported-${index}-${number}`,
    number: Math.round(finiteIn(number, 0, 999_999_999)),
    category: category as Tool['category'],
    description: typeof raw.description === 'string' ? raw.description.slice(0, 200) : '',
    diameter: finiteIn(raw.diameter, 0, 10_000),
    length: finiteIn(raw.length, 0, 10_000),
  };
  if (pocketNum !== null && Number.isFinite(pocketNum) && pocketNum >= 0 && pocketNum <= 9999) t.pocket = Math.round(pocketNum);
  if (Array.isArray(raw.materials) && raw.materials.length) {
    const mats = raw.materials.filter((m: unknown) => typeof m === 'string' && (MATERIALS as string[]).includes(m));
    if (mats.length) t.materials = mats;
  }
  if (raw.changed) t.changed = true;
  return t;
}

/** One statement that inserts/updates many tools for a machine (keeps array order as sort order). */
type SlotRow = { id: string; number: number; pocket: number | null; category: string };
/** One tool per slot (hunt D1-6): why these tools may not join the machine's rows, or null. A tool of the same T-number or id
 *  replaces its row instead of sharing the slot. */
export function slotClash(rows: SlotRow[], tools: Tool[]): string | null {
  for (const [k, tool] of tools.entries()) {
    if (tool.category === 'empty') continue;
    const slot = tool.pocket ?? tool.number;
    const other = rows.find((r) => r.id !== tool.id && r.number !== tool.number && r.category !== 'empty' && (r.pocket ?? r.number) === slot && !tools.some((t) => t.number === r.number || t.id === r.id))
      ?? tools.find((t, j) => j < k && t.category !== 'empty' && (t.pocket ?? t.number) === slot);
    if (other) return `Slot ${slot} already holds T${other.number}`;
  }
  return null;
}

export function bulkInsertToolsStmt(env: Env, machine: string, tools: Tool[], username: string, startOrder = 0): D1PreparedStatement {
  const payload = tools.map((t) => ({
    id: t.id,
    number: t.number,
    pocket: t.pocket ?? null,
    category: t.category,
    description: t.description ?? '',
    diameter: t.diameter ?? 0,
    length: t.length ?? 0,
    materials: t.materials && t.materials.length ? JSON.stringify(t.materials) : null,
    changed: t.changed ? 1 : 0,
  }));
  return env.DB.prepare(
    `INSERT INTO tools (machine, id, sort_order, number, pocket, category, description, diameter, length, materials, changed, updated_at, updated_by)
     SELECT ?1, json_extract(value, '$.id'), ?2 + CAST(key AS INTEGER), json_extract(value, '$.number'), json_extract(value, '$.pocket'),
            json_extract(value, '$.category'), json_extract(value, '$.description'), json_extract(value, '$.diameter'),
            json_extract(value, '$.length'), json_extract(value, '$.materials'), json_extract(value, '$.changed'), ?3, ?4
     FROM json_each(?5) WHERE true
     ON CONFLICT(machine, id) DO UPDATE SET
       number = excluded.number, pocket = excluded.pocket, category = excluded.category,
       description = excluded.description, diameter = excluded.diameter, length = excluded.length,
       materials = excluded.materials, changed = excluded.changed, updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  ).bind(machine, startOrder, Date.now(), username, JSON.stringify(payload));
}

export async function seedDefaultToolsIfEmpty(env: Env, username: string): Promise<void> {
  const any = await env.DB.prepare('SELECT 1 AS x FROM tools LIMIT 1').first();
  if (any) return;
  const stmts = Object.entries(defaultToolbox).map(([machine, tools]) => bulkInsertToolsStmt(env, machine, tools || [], username));
  stmts.push(bumpStmt(env, 'tools'));
  await env.DB.batch(stmts);
}

async function loadToolbox(env: Env): Promise<Record<string, Tool[]>> {
  const { results } = await env.DB.prepare(
    'SELECT machine, id, sort_order, number, pocket, category, description, diameter, length, materials, changed FROM tools ORDER BY machine, sort_order',
  ).all<ToolRow>();
  const toolbox: Record<string, Tool[]> = {};
  for (const r of results) (toolbox[r.machine] ||= []).push(rowToTool(r));
  return toolbox;
}

// GET /api/tools
export async function handleGetTools(ctx: Ctx): Promise<Response> {
  const [toolbox, version] = await Promise.all([
    loadToolbox(ctx.env),
    ctx.env.DB.prepare("SELECT value FROM counters WHERE name = 'v_tools'").first<{ value: number }>(),
  ]);
  return json({ toolbox, version: version?.value ?? 0 });
}

async function nextSortOrder(env: Env, machine: string, id: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COALESCE((SELECT sort_order FROM tools WHERE machine = ?1 AND id = ?2),
                     (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tools WHERE machine = ?1)) AS o`,
  )
    .bind(machine, id)
    .first<{ o: number }>();
  return row?.o ?? 0;
}

/**
 * Where the country has a tool database (A034), anyone but an admin adds or changes a tool only by picking it there:
 * the tool is the database's entry (its code sent as `code`) in the slot asked for, a new one within the machine's
 * slots. Returns null where tools may be typed (admins, or no tool database).
 */
async function catalogPicker(ctx: Ctx, m: MachineRow): Promise<((raw: any, id?: string) => Promise<Tool>) | null> {
  const region = ctx.env.REGION;
  if (ctx.user!.role === 'ADMIN' || !region || region === 'master' || !(await readFeatures(ctx.env.DB, region)).toolCatalog) return null;
  const catalog = new Map((await loadCatalog(ctx.env)).tools.map((t) => [t.code, t]));
  return async (raw, idOverride) => {
    if (!raw || typeof raw !== 'object') throw new HttpError(400, 'Tool body required');
    const code = typeof raw.code === 'string' ? raw.code.trim().toUpperCase() : '';
    if (!code) throw new HttpError(403, 'Pick the tool from the tool database');
    const entry = catalog.get(code);
    if (!entry) throw new HttpError(400, 'That tool is not in the tool database');
    const id = str(idOverride ?? raw.id, 'Tool id', { min: 1, max: 64 });
    const tool = toolFromCatalog(entry, num(raw.number, 'Tool number', { min: 1, max: 999_999_999, integer: true }), id);
    const pocket = optNum(raw.pocket, 'Pocket', { min: 1, max: 9999, integer: true });
    if (pocket !== null) tool.pocket = pocket;
    const slot = tool.pocket ?? tool.number;
    if (m.pockets && slot > m.pockets) {
      // A tool already there keeps its place (the shop's older tools may sit past the slots it has now).
      const had = await ctx.env.DB.prepare('SELECT number, pocket FROM tools WHERE machine = ? AND id = ?').bind(m.id, id).first<{ number: number; pocket: number | null }>();
      if ((had?.pocket ?? had?.number) !== slot) throw new HttpError(400, `Slot ${slot} is past the last slot of this machine (${m.pockets})`);
    }
    return tool;
  };
}

// PUT /api/tools/:machine/:id  (create or update one tool)
export async function handlePutTool(ctx: Ctx): Promise<Response> {
  const m = await requireMachine(ctx.env, ctx.params.machine, { forTools: true });
  const machine = m.id;
  const body = await readJson(ctx.request, 50_000);
  const pick = await catalogPicker(ctx, m);
  const tool = pick ? await pick(body, ctx.params.id) : parseTool(body, ctx.params.id);

  const conflict = await ctx.env.DB.prepare(
    `SELECT id FROM tools WHERE machine = ? AND number = ? AND id != ? AND category != 'empty' LIMIT 1`,
  )
    .bind(machine, tool.number, tool.id)
    .first();
  if (conflict) throw new HttpError(409, `T-number ${tool.number} is already used by another tool!`);
  // One tool per slot (its pocket, else its T-number): two in one, the remapper would call a tool the machine does not
  // hold there (hunt D1-6). A tool already sharing one (older data) keeps its place.
  const slot = tool.pocket ?? tool.number;
  const was = await ctx.env.DB.prepare('SELECT COALESCE(pocket, number) AS s FROM tools WHERE machine = ? AND id = ?').bind(machine, tool.id).first<{ s: number }>();
  if (tool.category !== 'empty' && was?.s !== slot) {
    const taken = await ctx.env.DB.prepare(`SELECT number FROM tools WHERE machine = ? AND id != ? AND number != ? AND category != 'empty' AND COALESCE(pocket, number) = ? LIMIT 1`)
      .bind(machine, tool.id, tool.number, slot)
      .first<{ number: number }>();
    if (taken) throw new HttpError(409, `Slot ${slot} already holds T${taken.number}`);
  }

  const isNew = !(await ctx.env.DB.prepare('SELECT 1 AS x FROM tools WHERE machine = ? AND id = ?').bind(machine, tool.id).first());
  if (isNew) await assertRoom(ctx.env, machine, 1);
  const order = await nextSortOrder(ctx.env, machine, tool.id);
  await ctx.env.DB.batch([
    // An empty slot carrying the same T-number is replaced by this tool.
    ctx.env.DB.prepare('DELETE FROM tools WHERE machine = ? AND number = ? AND id != ?').bind(machine, tool.number, tool.id),
    bulkInsertToolsStmt(ctx.env, machine, [tool], ctx.user!.username, order),
    bumpStmt(ctx.env, 'tools'),
  ]);
  return json({ tool });
}

// POST /api/tools/:machine/batch  { tools: Tool[] }  (tools approved from the remapper)
export async function handleBatchTools(ctx: Ctx): Promise<Response> {
  const m = await requireMachine(ctx.env, ctx.params.machine, { forTools: true });
  const machine = m.id;
  const body = await readJson<{ tools?: unknown[] }>(ctx.request, 200_000);
  if (!Array.isArray(body.tools) || body.tools.length === 0 || body.tools.length > 100) {
    throw new HttpError(400, 'tools must be a non-empty array (max 100)');
  }
  const pick = await catalogPicker(ctx, m);
  const tools = pick ? await Promise.all(body.tools.map((t) => pick(t))) : body.tools.map((t) => parseTool(t));
  const stmts: D1PreparedStatement[] = [];
  // One query for every existing row of this machine (instead of one query per tool).
  const { results: rows } = await ctx.env.DB.prepare('SELECT id, number, pocket, category, sort_order FROM tools WHERE machine = ?')
    .bind(machine)
    .all<{ id: string; number: number; pocket: number | null; category: string; sort_order: number }>();
  const clash = slotClash(rows, tools);
  if (clash) throw new HttpError(409, clash);
  const byId = new Map<string, { id: string; number: number; sort_order: number }>(rows.map((r) => [r.id, r]));
  const byNumber = new Map<number, { id: string; number: number; sort_order: number }>();
  for (const r of rows) if (!byNumber.has(r.number)) byNumber.set(r.number, r);
  let maxOrder = rows.reduce((m, r) => Math.max(m, r.sort_order), -1);
  const added = tools.filter((t) => !byId.has(t.id) && !byNumber.has(t.number)).length;
  if (rows.length + added > MAX_TOOLS_PER_MACHINE) throw new HttpError(400, `A machine can hold at most ${MAX_TOOLS_PER_MACHINE} tools`);

  for (const tool of tools) {
    // Same behaviour as before: the new tool takes the place of a tool with the same id or T-number.
    const existing = byId.get(tool.id) ?? byNumber.get(tool.number);
    const order = existing ? existing.sort_order : ++maxOrder;
    const placed = { id: tool.id, number: tool.number, sort_order: order };
    byId.set(tool.id, placed);
    byNumber.set(tool.number, placed);
    stmts.push(ctx.env.DB.prepare('DELETE FROM tools WHERE machine = ? AND number = ? AND id != ?').bind(machine, tool.number, tool.id));
    stmts.push(bulkInsertToolsStmt(ctx.env, machine, [{ ...tool, changed: true }], ctx.user!.username, order));
  }
  stmts.push(bumpStmt(ctx.env, 'tools'));
  await ctx.env.DB.batch(stmts);
  return json({ ok: true, count: tools.length });
}

// DELETE /api/tools/:machine/:id
export async function handleDeleteTool(ctx: Ctx): Promise<Response> {
  const machine = await validateMachine(ctx.env, ctx.params.machine);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM tools WHERE machine = ? AND id = ?').bind(machine, ctx.params.id),
    bumpStmt(ctx.env, 'tools'),
  ]);
  return json({ ok: true });
}

// POST /api/tools/:machine/:id/ack  (clear the orange "modified" marker)
export async function handleAckTool(ctx: Ctx): Promise<Response> {
  const machine = await validateMachine(ctx.env, ctx.params.machine);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('UPDATE tools SET changed = 0 WHERE machine = ? AND id = ?').bind(machine, ctx.params.id),
    bumpStmt(ctx.env, 'tools'),
  ]);
  return json({ ok: true });
}
