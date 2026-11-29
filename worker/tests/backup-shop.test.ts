import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { HttpError } from '../http';
import type { AuthedUser, Ctx } from '../context';
import { handleExportShop, handleImportShop } from '../routes/admin';
import { SHOP_TABLES } from '../../src/lib/backupTables';

// Hunt R3C-5: the backup carries machines, preventive maintenance, the cales and the tool database. They are restored only
// into a new installation of the same country: added to one in use, they would bring back what was since fixed or found.
let mf: Miniflare;
let A: D1Database; // the shop the backup is made of
let B: D1Database; // a new installation
let C: D1Database; // an installation in use
let gone = ''; // a default check the shop deleted
const admin: AuthedUser = { id: 'u-admin', username: 'chef', role: 'ADMIN' };

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-01-01', script: 'export default { fetch: () => new Response() }', d1Databases: ['A', 'B', 'C', 'D', 'E'] }));
  A = (await mf.getD1Database('A')) as unknown as D1Database;
  B = (await mf.getD1Database('B')) as unknown as D1Database;
  C = (await mf.getD1Database('C')) as unknown as D1Database;
  // Three Moroccan databases: ensureSchema runs once per country and module, so a fresh module for each.
  for (const db of [A, B, C]) {
    vi.resetModules();
    await (await import('../schema')).ensureSchema(db, 'ma');
  }
  gone = (await A.prepare("SELECT id FROM machine_checks WHERE id LIKE '%-default-%' ORDER BY id LIMIT 1").first<{ id: string }>())!.id;
  await A.batch([
    A.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('a-ali', 'ali', 'x', 'MACHINIST', 0)"),
    A.prepare("INSERT INTO machine_checks (id, machine_id, kind, title, frequency, status, sort, created_at) VALUES ('c1', 'HAAS-1', 'CHECK', 'Oil level', 'DAILY', 'OK', 0, 0)"),
    A.prepare('DELETE FROM machine_checks WHERE id = ?').bind(gone),
    A.prepare("UPDATE machines SET name = 'HAAS-1 renamed' WHERE id = 'HAAS-1'"),
    A.prepare("INSERT INTO machine_owners (machine_id, user_id, assigned_at) VALUES ('HAAS-1', 'a-ali', 0)"),
    A.prepare('INSERT INTO cales_spare (height, qty, updated_at) VALUES (30, 3, 0)'),
    A.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('tool_catalog', '{\"tools\":[]}', 5)"),
    A.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('auth_secret_like', 'never', 5)"),
    // More events than one page: the export pages by rowid.
    A.prepare(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1200) INSERT INTO cales_events (machine_id, height, kind, count, username, shift_key, at) SELECT 'HAAS-1', 30, 'FOUND', 1, 'ali', 'k', i FROM n",
    ),
  ]);
  // The new installation: ali made again (another id). The one in use: a spare count of its own.
  await B.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('b-ali', 'ali', 'x', 'MACHINIST', 0)").run();
  await C.prepare('INSERT INTO cales_spare (height, qty, updated_at) VALUES (30, 9, 7)').run();
}, 60_000);
afterAll(() => mf?.dispose());

const ctx = (db: D1Database, url: string, body?: unknown) => {
  const u = new URL(`https://cnc.test/api/admin/${url}`);
  const request = new Request(u, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  return { env: { DB: db, REGION: 'ma' } as Ctx['env'], request, url: u, params: {}, user: admin } as Ctx;
};
const exportAll = async (db: D1Database) => {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of SHOP_TABLES) {
    out[table] = [];
    for (let after = 0; ; ) {
      const page = (await (await handleExportShop(ctx(db, `export/shop?table=${table}&after=${after}`))).json()) as { rows: Record<string, unknown>[]; next: number | null };
      out[table].push(...page.rows);
      if (page.next == null) break;
      after = page.next;
    }
  }
  return out;
};
const status = (p: Promise<unknown>) => p.then(() => 200, (e) => (e instanceof HttpError ? e.status : Promise.reject(e)));
const restore = async (db: D1Database, shop: Record<string, unknown[]>, region = 'ma', close = true) => {
  let n = 0;
  let start = true;
  for (const table of SHOP_TABLES)
    for (let i = 0; i < Math.max(1, shop[table].length); i += 300) {
      const rows = shop[table].slice(i, i + 300);
      n += ((await (await handleImportShop(ctx(db, 'import/shop', { table, rows, region, start, idMap: { 'a-ali': 'b-ali' } }))).json()) as { inserted: number }).inserted;
      start = false;
    }
  if (close) await handleImportShop(ctx(db, 'import/shop', { table: SHOP_TABLES[0], rows: [], region, end: true }));
  return n;
};
const count = async (db: D1Database, table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

describe('backup of the shop records', () => {
  it('exports every row of the tables a restore needs, page by page, and no other setting', async () => {
    const shop = await exportAll(A);
    expect(shop.cales_events).toHaveLength(1200);
    expect(new Set(shop.cales_events.map((e) => e.id)).size).toBe(1200);
    expect(shop.machine_checks.some((c) => c.id === 'c1')).toBe(true);
    expect(shop.tool_catalog).toEqual([{ key: 'tool_catalog', value: '{"tools":[]}', updated_at: 5 }]);
    expect(JSON.stringify(shop)).not.toContain('auth_secret_like');
  });

  it('refuses a backup made in another country, adding nothing', async () => {
    const shop = await exportAll(A);
    expect(await status(restore(B, shop, 'tr'))).toBe(400);
    expect(await count(B, 'machine_owners')).toBe(0);
  });

  it("refuses an installation in use, adding nothing (last week's rows would bring back what was since fixed)", async () => {
    const shop = await exportAll(A);
    const checks = await count(C, 'machine_checks');
    expect(await status(restore(C, shop))).toBe(409);
    expect(await count(C, 'machine_checks')).toBe(checks);
    expect(await C.prepare('SELECT qty FROM cales_spare WHERE height = 30').first('qty')).toBe(9);
  });

  it('refuses an installation that only converts programs (its machines are in use even with no checks done)', async () => {
    const shop = await exportAll(A);
    const D = (await mf.getD1Database('D')) as unknown as D1Database;
    vi.resetModules();
    await (await import('../schema')).ensureSchema(D, 'ma');
    await D.prepare("INSERT INTO history (id, created_at, date_label, username, original_file_name, exported_file_name, changes) VALUES ('h1', 1, 'd', 'ali', 'a.nc', 'b.nc', '[]')").run();
    expect(await status(restore(D, shop))).toBe(409);
    expect(await D.prepare("SELECT name FROM machines WHERE id = 'HAAS-1'").first('name')).toBe('HAAS-1');
  });

  it('a new installation gets the shop as it was: its machines, the checks it kept, owners by name; then it is in use', async () => {
    const shop = await exportAll(A);
    expect(await restore(B, shop)).toBeGreaterThanOrEqual(3);
    expect(await B.prepare("SELECT name FROM machines WHERE id = 'HAAS-1'").first('name')).toBe('HAAS-1 renamed');
    expect(await B.prepare("SELECT title FROM machine_checks WHERE id = 'c1'").first('title')).toBe('Oil level');
    expect(await B.prepare('SELECT id FROM machine_checks WHERE id = ?').bind(gone).first()).toBeNull();
    expect(await count(B, 'machine_checks')).toBe(await count(A, 'machine_checks'));
    expect(await B.prepare("SELECT user_id FROM machine_owners WHERE machine_id = 'HAAS-1'").first('user_id')).toBe('b-ali');
    expect(await count(B, 'cales_events')).toBe(1200);
    expect(await B.prepare("SELECT value FROM settings WHERE key = 'tool_catalog'").first('value')).toBe('{"tools":[]}');
    expect(await status(restore(B, shop))).toBe(409);
  });

  it('a restore cut off partway may run again and finish; once finished, the installation is in use', async () => {
    const shop = await exportAll(A);
    const E = (await mf.getD1Database('E')) as unknown as D1Database;
    vi.resetModules();
    await (await import('../schema')).ensureSchema(E, 'ma');
    await E.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('b-ali', 'ali', 'x', 'MACHINIST', 0)").run();
    // Cut off after the owners: no 'end'.
    const part = Object.fromEntries(SHOP_TABLES.map((t) => [t, ['machines', 'machine_owners'].includes(t) ? shop[t] : []]));
    await restore(E, part, 'ma', false);
    expect(await count(E, 'machine_owners')).toBe(1);
    await restore(E, shop);
    expect(await count(E, 'cales_events')).toBe(1200);
    expect(await count(E, 'machine_checks')).toBe(await count(A, 'machine_checks'));
    expect(await status(restore(E, shop))).toBe(409);
  });

  it("refuses a table that is not the shop's", async () => {
    expect(await status(handleImportShop(ctx(B, 'import/shop', { table: 'sessions', rows: [], region: 'ma' })))).toBe(400);
  });
});
