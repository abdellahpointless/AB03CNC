import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { ensureSchema } from '../schema';
import { handleLogin, hashPassword } from '../auth';
import { HttpError } from '../http';
import { listRecipients, saveRecipient } from '../alerts';
import { handleDeleteMaster } from '../routes/master';
import { handleUpdateUser } from '../routes/users';
import type { Ctx, Env } from '../context';

// Password guesses: counted before the password is checked, per name and network, the same for
// real and unknown names. Deleted masters get no alerts.
let mf: Miniflare;
let DB: D1Database;
let hub: D1Database;

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-01-01', script: 'export default { fetch: () => new Response() }', d1Databases: ['DB', 'HUB'] }));
  DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  hub = (await mf.getD1Database('HUB')) as unknown as D1Database;
  await ensureSchema(DB, 'ma');
  await ensureSchema(hub, 'master');
  const hash = await hashPassword({ DB } as Env, 'Right-Password-1');
  await DB.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('u-chef', 'chef', ?, 'ADMIN', 0)").bind(hash).run();
  await hub.batch([
    hub.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('m-1', 'boss', 'x', 'ADMIN', 0), ('m-2', 'gone', 'x', 'ADMIN', 0)"),
  ]);
}, 60_000);
afterAll(() => mf?.dispose());

const login = async (username: string, password: string, ip = '10.0.0.1') => {
  const url = new URL('https://cnc.test/api/auth/login');
  const request = new Request(url, { method: 'POST', body: JSON.stringify({ username, password }), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip } });
  try {
    return (await handleLogin({ env: { DB, REGION: 'ma' } as Env, request, url, params: {}, user: null, waitUntil: () => undefined })).status;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
};

describe('sign-in limits', () => {
  it('parallel guesses cannot get past the limit', async () => {
    const results = await Promise.all(Array.from({ length: 25 }, (_, i) => login('chef', `wrong-${i}`)));
    expect(results.filter((s) => s === 401).length).toBeLessThanOrEqual(10);
    expect(results.filter((s) => s === 429).length).toBeGreaterThanOrEqual(15);
    // Locked even with the right password, from that network.
    expect(await login('chef', 'Right-Password-1')).toBe(429);
  });

  it('a stranger elsewhere does not lock the person out', async () => {
    expect(await login('chef', 'Right-Password-1', '10.9.9.9')).toBe(200);
  });

  it('an unknown name locks the same way, so the lock reveals no names', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push(await login('nobody-here', `wrong-${i}`));
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('an admin lets a locked-out person in', () => {
  it('a new password set by an admin clears the lock on that name (hunt F1-6)', async () => {
    await DB.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('u-sami', 'sami', ?, 'MACHINIST', 0)").bind(await hashPassword({ DB } as Env, 'sami-old-pw', 1000)).run();
    for (let i = 0; i < 11; i++) await login('sami', `wrong-${i}`, '10.0.0.7');
    await new Promise((r) => setTimeout(r, 300)); // the failures are counted after each answer
    expect(await login('sami', 'sami-old-pw', '10.0.0.7')).toBe(429);
    const url = new URL('https://cnc.test/ma/api/users/u-sami');
    const request = new Request(url, { method: 'PATCH', body: JSON.stringify({ password: 'brand-new-pw-7' }), headers: { 'Content-Type': 'application/json' } });
    expect((await handleUpdateUser({ env: { DB, REGION: 'ma' } as Env, request, url, params: { id: 'u-sami' }, user: { id: 'u-chef', username: 'chef', role: 'ADMIN' } } as Ctx)).status).toBe(200);
    expect(await login('sami', 'brand-new-pw-7', '10.0.0.7')).toBe(200);
  });
});

describe('when a lock ends', () => {
  it('tries made during the lock are not counted: the right password signs in once it ends', async () => {
    await DB.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('u-tariq', 'tariq', ?, 'MACHINIST', 0)").bind(await hashPassword({ DB } as Env, 'tariq-pw-1', 1000)).run();
    for (let i = 0; i < 11; i++) await login('tariq', `wrong-${i}`, '10.0.0.8');
    await new Promise((r) => setTimeout(r, 300));
    for (let i = 0; i < 11; i++) expect(await login('tariq', i % 2 ? 'tariq-pw-1' : `again-${i}`, '10.0.0.8')).toBe(429);
    // The 15 minutes go by.
    await DB.prepare('UPDATE login_attempts SET locked_until = ? WHERE locked_until > ?').bind(Date.now() - 1, Date.now()).run();
    expect(await login('tariq', 'tariq-pw-1', '10.0.0.8')).toBe(200);
  });
});

describe('alerts after a master is deleted', () => {
  it('their linked chat and pending link are removed, and a leftover row is ignored', async () => {
    const rec = { username: '', chatId: 1, name: 'x', lang: 'en' as const, tgUsername: null, modes: {} as never, linkedAt: 0 };
    await saveRecipient(hub, { ...rec, userId: 'm-1', username: 'boss' });
    await saveRecipient(hub, { ...rec, userId: 'm-2', username: 'gone' });
    await hub.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('alerts:link:abc', ?, ?)").bind(JSON.stringify({ userId: 'm-2', username: 'gone', lang: 'en' }), Date.now()).run();
    const url = new URL('https://cnc.test/master/api/masters/m-2');
    // Removing a master asks for your own password (hunt F1-7).
    await hub.prepare("UPDATE users SET password_hash = ? WHERE id = 'm-1'").bind(await hashPassword({ DB: hub } as Env, 'Boss-Pass-2026', 1000)).run();
    const request = new Request(url, { method: 'DELETE', body: JSON.stringify({ currentPassword: 'Boss-Pass-2026' }), headers: { 'Content-Type': 'application/json' } });
    const ctx = { env: { DB: hub, REGION: 'master' } as Env, request, url, params: { id: 'm-2' }, user: { id: 'm-1', username: 'boss', role: 'ADMIN' } } as Ctx;
    expect((await handleDeleteMaster(ctx)).status).toBe(200);
    expect((await listRecipients(hub)).map((r) => r.userId)).toEqual(['m-1']);
    expect(await hub.prepare("SELECT COUNT(*) AS n FROM settings WHERE key LIKE 'alerts:%' AND key != 'alerts:recipient:m-1'").first('n')).toBe(0);
    // A row left over from before this fix is not sent to either.
    await saveRecipient(hub, { ...rec, userId: 'm-old', username: 'old' });
    expect((await listRecipients(hub)).map((r) => r.userId)).toEqual(['m-1']);
  });
});
