import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { ensureSchema } from '../schema';
import { HttpError } from '../http';
import { hashPassword } from '../auth';
import type { AuthedUser, Ctx } from '../context';
import { handleCreateCountryAdmin, handleCreateFirstMaster } from '../routes/master';

// Hunt F1-2: a master makes a country's admin with their own password, as every other way to give admin rights asks.
let mf: Miniflare;
let HUB: D1Database;
let TR: D1Database;
const master: AuthedUser = { id: 'm1', username: 'boss', role: 'ADMIN' };

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-01-01', script: 'export default { fetch: () => new Response() }', d1Databases: ['HUB', 'TR'] }));
  HUB = (await mf.getD1Database('HUB')) as unknown as D1Database;
  TR = (await mf.getD1Database('TR')) as unknown as D1Database;
  await ensureSchema(HUB, 'master');
  await ensureSchema(TR, 'tr');
  const env = { DB: HUB } as Ctx['env'];
  await HUB.prepare("INSERT INTO users (id, username, password_hash, role, created_at, password_changed_at) VALUES ('m1', 'boss', ?, 'ADMIN', 0, 0)").bind(await hashPassword(env, 'Master-Pass-2026', 1000)).run();
}, 60_000);
afterAll(() => mf?.dispose());

const create = (body: object) => {
  const url = new URL('https://cnc.test/master/api/countries/tr/admins');
  const request = new Request(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  return handleCreateCountryAdmin({ env: { DB: HUB, REGION: 'master', COUNTRIES: { tr: TR } } as unknown as Ctx['env'], request, url, params: { region: 'tr' }, user: master }).then(
    (r) => r.status,
    (e) => (e instanceof HttpError ? e.status : Promise.reject(e)),
  );
};
const exists = async (name: string) => !!(await TR.prepare('SELECT 1 AS x FROM users WHERE username = ?').bind(name).first());

describe("a master adds a country's admin", () => {
  it('is refused without the master\'s own password, or with a wrong one', async () => {
    expect(await create({ username: 'tradmin1', password: 'Admin-Pass-2026' })).toBe(400);
    expect(await create({ username: 'tradmin1', password: 'Admin-Pass-2026', currentPassword: 'wrong-one' })).toBe(400);
    expect(await exists('tradmin1')).toBe(false);
  });

  it('is made with it', async () => {
    expect(await create({ username: 'tradmin1', password: 'Admin-Pass-2026', currentPassword: 'Master-Pass-2026' })).toBe(200);
    expect(await exists('tradmin1')).toBe(true);
  });
});

describe('the first master, made from Morocco', () => {
  it('cannot take a name a Türkiye user has (the hub-first sign-in would shadow them)', async () => {
    const mf2 = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-01-01', script: 'export default { fetch: () => new Response() }', d1Databases: ['MA'] }));
    try {
      const MA = (await mf2.getD1Database('MA')) as unknown as D1Database;
      await HUB.prepare('DELETE FROM users').run(); // no master yet (the earlier tests made one)
      await ensureSchema(MA, 'ma');
      await MA.prepare("INSERT INTO users (id, username, password_hash, role, created_at, password_changed_at) VALUES ('a1', 'chef', ?, 'ADMIN', 0, 0)").bind(await hashPassword({ DB: MA } as Ctx['env'], 'Chef-Pass-2026', 1000)).run();
      await TR.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('t9', 'ayse', 'x', 'MACHINIST', 0)").run();
      const taken = async (region: string, name: string) => region === 'tr' && !!(await TR.prepare('SELECT 1 AS x FROM users WHERE username = ?').bind(name).first());
      const make = (username: string) => {
        const url = new URL('https://cnc.test/ma/api/admin/master-account');
        const request = new Request(url, { method: 'POST', body: JSON.stringify({ username, password: 'Master-Pass-2026', currentPassword: 'Chef-Pass-2026' }), headers: { 'Content-Type': 'application/json' } });
        const env = { DB: MA, HUB, REGION: 'ma', NAME_TAKEN: taken } as unknown as Ctx['env'];
        return handleCreateFirstMaster({ env, request, url, params: {}, user: { id: 'a1', username: 'chef', role: 'ADMIN' } } as Ctx).then(
          (r) => r.status,
          (e) => (e instanceof HttpError ? e.status : Promise.reject(e)),
        );
      };
      expect(await make('ayse')).toBe(409);
      expect(await make('patron')).toBe(200);
    } finally {
      await mf2.dispose();
    }
  }, 60_000);
});
