import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { ensureSchema } from '../schema';
import { HttpError } from '../http';
import { hashPassword } from '../auth';
import type { AuthedUser, Ctx } from '../context';
import { handleDeleteUser, handleUpdateUser } from '../routes/users';

// Hunt F1-5 / F1-7: any change to an admin's account asks for the acting admin's own password, and a new admin gets a
// password that meets the admin rule.
let mf: Miniflare;
let DB: D1Database;
const chef: AuthedUser = { id: 'u-chef', username: 'chef', role: 'ADMIN' };
const OWN = 'Chef-Pass-2026';

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-01-01', script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] }));
  DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  await ensureSchema(DB, 'ma');
  const env = { DB } as Ctx['env'];
  const add = async (id: string, name: string, role: string, pw: string) =>
    DB.prepare('INSERT INTO users (id, username, password_hash, role, created_at, password_changed_at) VALUES (?, ?, ?, ?, 0, 0)').bind(id, name, await hashPassword(env, pw, 1000), role).run();
  await add('u-chef', 'chef', 'ADMIN', OWN);
  await add('u-boss2', 'boss2', 'ADMIN', 'Other-Admin-2026');
  await add('u-boss3', 'boss3', 'ADMIN', 'Third-Admin-2026');
  await add('u-ali', 'ali', 'MACHINIST', 'ali-pass');
}, 60_000);
afterAll(() => mf?.dispose());

const status = (p: Promise<Response>) => p.then((r) => r.status, (e) => (e instanceof HttpError ? e.status : Promise.reject(e)));
const call = (handler: (c: Ctx) => Promise<Response>, id: string, method: string, body?: object) => {
  const url = new URL(`https://cnc.test/ma/api/users/${id}`);
  const request = new Request(url, body ? { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : { method });
  return status(handler({ env: { DB, REGION: 'ma' } as Ctx['env'], request, url, params: { id }, user: chef }));
};
const roleOf = async (id: string) => (await DB.prepare('SELECT role FROM users WHERE id = ?').bind(id).first<{ role: string }>())?.role;

describe("changes to an admin's account", () => {
  it('demoting an admin, or turning off their two-step sign-in, asks for your own password', async () => {
    expect(await call(handleUpdateUser, 'u-boss2', 'PATCH', { role: 'MACHINIST' })).toBe(400);
    expect(await call(handleUpdateUser, 'u-boss2', 'PATCH', { resetMfa: true })).toBe(400);
    expect(await call(handleUpdateUser, 'u-boss2', 'PATCH', { resetMfa: true, currentPassword: 'wrong-one' })).toBe(400);
    expect(await roleOf('u-boss2')).toBe('ADMIN');
    expect(await call(handleUpdateUser, 'u-boss2', 'PATCH', { role: 'MACHINIST', currentPassword: OWN })).toBe(200);
    expect(await roleOf('u-boss2')).toBe('MACHINIST');
  });

  it('deleting an admin asks for your own password; a machinist is deleted as before', async () => {
    expect(await call(handleDeleteUser, 'u-boss3', 'DELETE')).toBe(400);
    expect(await call(handleDeleteUser, 'u-boss3', 'DELETE', { currentPassword: 'wrong-one' })).toBe(400);
    expect(await roleOf('u-boss3')).toBe('ADMIN');
    expect(await call(handleDeleteUser, 'u-boss3', 'DELETE', { currentPassword: OWN })).toBe(200);
    expect(await roleOf('u-boss3')).toBeUndefined();
  });

  it('a new admin gets a new password of at least 10 characters', async () => {
    expect(await call(handleUpdateUser, 'u-ali', 'PATCH', { role: 'ADMIN', currentPassword: OWN })).toBe(400);
    expect(await call(handleUpdateUser, 'u-ali', 'PATCH', { role: 'ADMIN', password: 'short-pw', currentPassword: OWN })).toBe(400);
    expect(await roleOf('u-ali')).toBe('MACHINIST');
    expect(await call(handleUpdateUser, 'u-ali', 'PATCH', { role: 'ADMIN', password: 'Long-Enough-2026', currentPassword: OWN })).toBe(200);
    expect(await roleOf('u-ali')).toBe('ADMIN');
  });
});
