import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { ensureSchema } from '../schema';
import { HttpError } from '../http';
import type { AuthedUser, Ctx } from '../context';
import { handleExportShop, handleImportShop } from '../routes/admin';
import { SHOP_TABLES } from '../../src/lib/backupTables';

// Hunt R3C-5: the backup carries machines, preventive maintenance, the cales and the tool database; a restore adds only.
let mf: Miniflare;
let A: D1Database;
let B: D1Database;
const admin: AuthedUser = { id: 'u-admin', username: 'chef', role: 'ADMIN' };

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-01-01', script: 'export default { fetch: () => new Response() }', d1Databases: ['A', 'B'] }));
  A = (await mf.getD1Database('A')) as unknown as D1Database;
  B = (await mf.getD1Database('B')) as unknown as D1Database;
  await ensureSchema(A, 'tr');
  await ensureSchema(B, 'ma');
  await A.batch([
    A.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('a-ali', 'ali', 'x', 'MACHINIST', 0)"),
    A.prepare("INSERT INTO machine_checks (id, machine_id, kind, title, frequency, status, sort, created_at) VALUES ('c1', 'HAAS-1', 'CHECK', 'Oil level', 'DAILY', 'OK', 0, 0)"),
    A.prepare("INSERT INTO machine_owners (machine_id, user_id, assigned_at) VALUES ('HAAS-1', 'a-ali', 0)"),
    A.prepare("INSERT INTO cales_spare (height, qty, updated_at) VALUES (30, 3, 0)"),
    A.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('tool_catalog', '{\"tools\":[]}', 5)"),
    A.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('auth_secret_like', 'never', 5)"),
  ]);
  // The installation restored into: ali made again (another id), and a live spare count of its own.
  await B.batch([
    B.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('b-ali', 'ali', 'x', 'MACHINIST', 0)"),
    B.prepare("INSERT INTO cales_spare (height, qty, updated_at) VALUES (30, 9, 7)"),
  ]);
}, 60_000);
afterAll(() => mf?.dispose());

const ctx = (db: D1Database, url: string, body?: unknown) => {
  const u = new URL(`https://cnc.test/api/admin/${url}`);
  const request = new Request(u, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  return { env: { DB: db, REGION: 'ma' } as Ctx['env'], request, url: u, params: {}, user: admin } as Ctx;
};
const exportAll = async (db: D1Database) => {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of SHOP_TABLES) out[table] = ((await (await handleExportShop(ctx(db, `export/shop?table=${table}&offset=0`))).json()) as { rows: Record<string, unknown>[] }).rows;
  return out;
};
const restore = async (shop: Record<string, unknown[]>) => {
  let n = 0;
  for (const table of SHOP_TABLES) n += ((await (await handleImportShop(ctx(B, 'import/shop', { table, rows: shop[table], idMap: { 'a-ali': 'b-ali' } }))).json()) as { inserted: number }).inserted;
  return n;
};

describe('backup of the shop records', () => {
  it('exports the tables a restore needs, and no other setting', async () => {
    const shop = await exportAll(A);
    expect(shop.machine_checks).toHaveLength(1);
    expect(shop.tool_catalog).toEqual([{ key: 'tool_catalog', value: '{"tools":[]}', updated_at: 5 }]);
    expect(JSON.stringify(shop)).not.toContain('auth_secret_like');
  });

  it('a restore adds what is missing, follows the accounts by name, keeps live rows, and twice adds nothing', async () => {
    const shop = await exportAll(A);
    expect(await restore(shop)).toBeGreaterThanOrEqual(3);
    expect(await B.prepare("SELECT title FROM machine_checks WHERE id = 'c1'").first('title')).toBe('Oil level');
    expect(await B.prepare("SELECT user_id FROM machine_owners WHERE machine_id = 'HAAS-1'").first('user_id')).toBe('b-ali');
    expect(await B.prepare('SELECT qty FROM cales_spare WHERE height = 30').first('qty')).toBe(9); // the live count stays
    expect(await B.prepare("SELECT value FROM settings WHERE key = 'tool_catalog'").first('value')).toBe('{"tools":[]}');
    expect(await restore(shop)).toBe(0);
  });

  it('refuses a table that is not the shop\'s', async () => {
    const status = await handleImportShop(ctx(B, 'import/shop', { table: 'sessions', rows: [] })).then(
      (r) => r.status,
      (e) => (e instanceof HttpError ? e.status : Promise.reject(e)),
    );
    expect(status).toBe(400);
  });
});
