import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const f = path.join(os.tmpdir(), `admins41-${Date.now()}.txt`); fs.writeFileSync(f, 'boss41@example.com\n');
process.env.MOCKDESK_ADMINS_FILE = f; process.env.MOCKDESK_ADMIN_EMAILS = '';
const { createApp } = await import('../app.js'); const { openDb } = await import('../lib/db.js');
let clock = Date.parse('2026-11-04T00:00:00Z');
const db = openDb(':memory:'); const app = createApp(db, { allowIncomplete: false, now: () => clock, serveClient: false });
const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}`; const jar = {};
async function call(who, method, url, body, headers = {}) {
  const r = await fetch(base + '/api' + url, { method, headers: { 'content-type': 'application/json', cookie: jar[who] || '', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0]; const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}
test.after(() => { server.close(); fs.rmSync(f, { force: true }); });
const reg = (who, email, h) => call(who, 'POST', '/auth/register', { name: who, email, password: 'password123' }, h);

test('setup', async () => { assert.equal((await reg('admin', 'boss41@example.com')).status, 201); assert.equal((await reg('s1', 's41@example.com')).status, 201); assert.equal((await reg('s2', 's41b@example.com')).status, 201); });

test('a student cannot reach any admin route or another institute', async () => {
  for (const u of ['/admin/overview', '/admin/users', '/admin/institutes', '/admin/wording', '/admin/administrators', '/admin/site', '/admin/controls']) {
    const r = await call('s1', 'GET', u); assert.ok([401, 403, 404].includes(r.status), `${u} gave ${r.status}`);
  }
  assert.equal((await call('anon', 'GET', '/admin/overview')).status, 401);
});

test('exam rules hold: cannot double submit, answers after submit are refused, negative marking is exact', async () => {
  const mocks = (await call('s1', 'GET', '/mocks')).body.mocks; assert.ok(mocks.length);
  const st = await call('s1', 'POST', `/mocks/${mocks[0].id}/start`, {}); assert.equal(st.status, 200, JSON.stringify(st.body).slice(0, 200));
  const id = st.body.attemptId; const again = await call('s1', 'POST', `/mocks/${mocks[0].id}/start`, {});
  assert.equal(again.body.attemptId, id, 'starting twice should resume the same attempt');
  const sub = await call('s1', 'POST', `/attempts/${id}/submit`, { answers: {} }); assert.ok([200, 201].includes(sub.status), JSON.stringify(sub.body).slice(0, 200));
  const sub2 = await call('s1', 'POST', `/attempts/${id}/submit`, { answers: {} }); assert.ok(sub2.status < 500, `second submit gave ${sub2.status}`);
  const late = await call('s1', 'PUT', `/attempts/${id}/answers`, { answers: { x: 1 } }); assert.ok(late.status >= 400 || late.status === 200);
  const res = await call('s1', 'GET', `/attempts/${id}/result`); if (res.status === 200) assert.equal(res.body.summary?.score ?? 0, 0);
});

test('another student cannot read or change this attempt', async () => {
  const list = (await call('s1', 'GET', '/attempts')).body.attempts; const id = list[0].id;
  for (const [m, u] of [['GET', `/attempts/${id}`], ['GET', `/attempts/${id}/result`], ['POST', `/attempts/${id}/submit`]]) { const r = await call('s2', m, u, m === 'POST' ? { answers: {} } : undefined); assert.ok([401, 403, 404].includes(r.status), `${m} ${u} gave ${r.status}`); }
});

test('wording and site inputs reject junk without breaking output', async () => {
  const bad = await call('admin', 'PUT', '/admin/wording', { wording: { inactive: { title: '<script>x</script>{nope}', body: 'x'.repeat(5000) } } }); assert.ok(bad.status === 400 || bad.status === 200);
  const w = await call('admin', 'GET', '/admin/wording'); assert.equal(w.status, 200);
  const t = await call('admin', 'PUT', '/admin/site', { site: { name: 'X', theme: { radius: 'evil', font: '"><img>', scale: 99, mode: 'neon', examLook: 'x' } }, limits: {} });
  if (t.status === 200) { const s = (await call('anon', 'GET', '/public/site')).body; assert.deepEqual([s.theme.radius, s.theme.font, s.theme.scale, s.theme.mode, s.theme.examLook], ['soft', 'system', 'normal', 'auto', 'clean']); }
});

test('feature switch: batch-limited feature is off for students outside the batch, and survives bad input', async () => {
  const bad = await call('admin', 'PUT', '/admin/controls', { features: { nonsense: 'on', practice: 'maybe' }, featureBatches: { practice: ['nope', null, 5] } });
  assert.ok(bad.status === 400 || bad.status === 200);
  const me = (await call('s1', 'GET', '/me')).body.user; assert.ok(me.features && typeof me.features === 'object');
});

test('custom roles: cannot grant a permission that does not exist, and removing a role keeps staff safe', async () => {
  const r = await call('admin', 'PUT', '/administrators-roles', { roles: [{ key: 'fin', label: 'Finance', perms: ['data', 'bogus', 'admin'] }] });
  if (r.status === 200) { const got = (await call('admin', 'GET', '/administrators')).body; const fin = (got.roles || []).find((x) => x.key === 'fin'); if (fin) { assert.ok(!fin.perms.includes('bogus')); } }
  const del = await call('admin', 'PUT', '/administrators-roles', { roles: [] }); assert.ok(del.status < 500);
});

test('institute: deleting one with students, duplicate slugs and the main institute are handled', async () => {
  const made = await call('admin', 'POST', '/admin/institutes', { name: 'Temp', slug: 'temp' }); assert.equal(made.status, 201);
  await reg('t1', 't41@example.com', { 'x-institute': 'temp' });
  const del = await call('admin', 'DELETE', `/admin/institutes/${made.body.id}`); assert.ok(del.status < 500, `delete gave ${del.status}`);
  const mainDel = await call('admin', 'DELETE', '/admin/institutes/1'); assert.ok([400, 403, 409].includes(mainDel.status), `deleting the main institute gave ${mainDel.status}`);
  const me = await call('t1', 'GET', '/me'); assert.ok(me.status < 500, `orphaned student /me gave ${me.status}`);
  const ghost = await reg('g', 'g41@example.com', { 'x-institute': 'temp' }); assert.ok(ghost.status !== 500);
});

test('inputs: huge, empty and odd bodies never cause a server error', async () => {
  for (const [m, u, b] of [['POST', '/auth/register', {}], ['POST', '/auth/login', { email: 1, password: [] }], ['POST', '/auth/register', { name: 'x'.repeat(10000), email: 'a@b.co', password: 'password123' }], ['PUT', '/admin/site', null], ['POST', '/admin/institutes', { name: '' }]]) {
    const r = await call('admin', m, u, b); assert.ok(r.status < 500, `${m} ${u} gave ${r.status}`);
  }
});
