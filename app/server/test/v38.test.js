import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Institutes: two coaching brands on one install. Students, staff, batches and announcements stay apart; the mocks are shared.
const f = path.join(os.tmpdir(), `admins38-${Date.now()}.txt`);
fs.writeFileSync(f, 'boss38@example.com\n');
process.env.MOCKDESK_ADMINS_FILE = f; process.env.MOCKDESK_ADMIN_EMAILS = '';
const { createApp } = await import('../app.js');
const { openDb } = await import('../lib/db.js');
let clock = Date.parse('2026-11-04T00:00:00Z');
const app = createApp(openDb(':memory:'), { allowIncomplete: false, now: () => clock, serveClient: false });
const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}`;
const jar = {};
async function call(who, method, url, body, headers = {}) {
  const r = await fetch(base + '/api' + url, { method, headers: { 'content-type': 'application/json', cookie: jar[who] || '', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}
test.after(() => { server.close(); fs.rmSync(f, { force: true }); });
const reg = (who, email, headers) => call(who, 'POST', '/auth/register', { name: who, email, password: 'password123' }, headers);
const BRIGHT = { 'x-institute': 'bright' };

test('institutes: create one, sign students up into each, brand each', async () => {
  assert.equal((await reg('admin', 'boss38@example.com')).status, 201);
  const made = await call('admin', 'POST', '/admin/institutes', { name: 'Bright Academy', slug: 'bright', domain: 'bright.example.com', brand: { name: 'Bright Academy', accent: '#9f1239', tagline: 'Bright mocks' } });
  assert.equal(made.status, 201);
  assert.equal((await call('admin', 'POST', '/admin/institutes', { name: 'Again', slug: 'bright' })).status, 400); // short name must be unique
  assert.equal((await call('admin', 'POST', '/admin/institutes', { name: 'Pale', slug: 'pale', brand: { accent: '#ffffcc' } })).status, 400); // too light for white text
  await reg('a', 'a38@example.com'); await reg('b', 'b38@example.com', BRIGHT); await reg('c', 'c38@example.com', BRIGHT);
  assert.equal((await call('a', 'GET', '/me')).body.user.instituteId, 1);
  assert.equal((await call('b', 'GET', '/me')).body.user.instituteId, made.body.id);
  const site = await call('anon', 'GET', '/public/site', null, BRIGHT);
  assert.equal(site.body.name, 'Bright Academy'); assert.equal(site.body.accent, '#9f1239'); assert.equal(site.body.institute.slug, 'bright');
  const main = await call('anon', 'GET', '/public/site'); assert.notEqual(main.body.name, 'Bright Academy');
});

test('institute staff only see their own institute and only the pages meant for them', async () => {
  const inst = (await call('admin', 'GET', '/admin/institutes')).body.institutes.find((i) => i.slug === 'bright');
  assert.equal(inst.students, 2);
  const c = (await call('c', 'GET', '/me')).body.user;
  assert.equal((await call('admin', 'POST', `/admin/institutes/${inst.id}/staff`, { contact: 'c38@example.com', role: 'admin' })).status, 201);
  const users = (await call('c', 'GET', '/admin/users')).body.users.map((u) => u.email);
  assert.ok(users.includes('b38@example.com')); assert.ok(!users.includes('a38@example.com')); assert.ok(!users.includes('boss38@example.com'));
  const a = (await call('admin', 'GET', '/admin/users?q=a38')).body.users[0];
  assert.equal((await call('c', 'GET', `/admin/users/${a.id}`)).status, 404);
  assert.equal((await call('c', 'PATCH', `/admin/users/${a.id}`, { name: 'X' })).status, 404);
  assert.equal((await call('c', 'POST', `/admin/users/${a.id}/password`, { password: 'hacked12345' })).status, 404);
  const b = (await call('admin', 'GET', '/admin/users?q=b38')).body.users[0];
  assert.equal((await call('c', 'PATCH', `/admin/users/${b.id}`, { role: 'editor', confirm: 'b38@example.com' })).status, 403); // roles stay with platform admins
  assert.equal((await call('c', 'GET', '/admin/overview')).body.totals.users, 1); // b only: c is staff, a is elsewhere
  assert.equal((await call('admin', 'GET', '/admin/overview')).body.totals.users, 2);
  for (const p of ['/admin/analytics', '/admin/institutes', '/admin/system', '/admin/audit', '/admin/administrators', '/admin/live']) { const r = await call('c', 'GET', p); assert.equal(r.status, 403, p); }
  assert.equal((await call('c', 'GET', '/admin/context')).body.institute.slug, 'bright');
  assert.equal(c.role, 'student'); // before promotion
});

test('batches and announcements belong to one institute', async () => {
  const mk = await call('c', 'POST', '/admin/batches', { name: 'Bright batch' }); assert.equal(mk.status, 201);
  assert.equal((await call('a', 'POST', '/batches/join', { code: mk.body.code })).status, 404); // another institute's code looks like no batch
  assert.equal((await call('b', 'POST', '/batches/join', { code: mk.body.code })).status, 200);
  assert.equal((await call('admin', 'GET', '/admin/batches')).body.batches.length, 1);
  const ann = await call('c', 'POST', '/admin/announcements', { text: 'Bright only notice', level: 'info', audience: 'all' }); assert.equal(ann.status, 201);
  await call('admin', 'POST', '/admin/announcements', { text: 'Everyone notice', level: 'info', audience: 'all' });
  const texts = (who) => call(who, 'GET', '/announcements').then((r) => r.body.announcements.map((x) => x.text));
  assert.ok((await texts('b')).includes('Everyone notice')); assert.ok((await texts('a')).includes('Everyone notice'));
  assert.ok((await texts('b')).includes('Bright only notice')); assert.ok(!(await texts('a')).includes('Bright only notice'));
  const cList = (await call('c', 'GET', '/admin/announcements')).body.announcements.map((x) => x.text);
  assert.deepEqual(cList, ['Bright only notice']);
  const row = (await call('admin', 'GET', '/admin/announcements')).body.announcements.find((x) => x.text === 'Everyone notice');
  assert.equal((await call('c', 'PATCH', `/admin/announcements/${row.id}`, { text: 'hijack', level: 'info', audience: 'all' })).status, 404);
});

test('a mock can be limited to chosen institutes, and an institute with people cannot be removed', async () => {
  const mocks = (await call('admin', 'GET', '/admin/institutes')).body.mocks; assert.ok(mocks.length);
  const m = mocks[0]; const bright = (await call('admin', 'GET', '/admin/institutes')).body.institutes.find((i) => i.slug === 'bright');
  const listed = async (who) => (await call(who, 'GET', '/mocks')).body.mocks?.map((x) => x.id) || [];
  const before = await listed('b'); assert.ok(before.includes(m.id));
  assert.equal((await call('admin', 'PUT', `/admin/institutes/mocks/${m.id}`, { institutes: [1] })).status, 200);
  assert.ok(!(await listed('b')).includes(m.id)); assert.ok((await listed('a')).includes(m.id));
  assert.equal((await call('admin', 'PUT', `/admin/institutes/mocks/${m.id}`, { institutes: [1, bright.id] })).status, 200);
  assert.ok((await listed('b')).includes(m.id));
  assert.equal((await call('admin', 'DELETE', `/admin/institutes/${bright.id}`)).status, 400);
  assert.equal((await call('admin', 'DELETE', '/admin/institutes/1')).status, 400);
});

test('messages to an institute\'s students carry that institute\'s name', async () => {
  const { createNotifier } = await import('../lib/notify.js');
  const db = openDb(':memory:'); const settings = { get: (k, d) => d, set() {} };
  db.prepare("INSERT INTO institutes(id,slug,name,domain,brand,active,created_at) VALUES (2,'bright','Bright Academy','','{\"name\":\"Bright Mocks\"}',1,0)").run();
  db.prepare("INSERT INTO users(id,name,email,institute_id,created_at) VALUES (1,'A','a@x.test',1,''),(2,'B','b@x.test',2,'')").run();
  const n = createNotifier({ db, now: () => 0, settings });
  assert.equal(n.siteName(2), 'Bright Mocks'); assert.equal(n.siteName(1), n.siteName()); assert.equal(n.siteName(), n.siteName(999));
});

test('exam hall look is a valid theme choice and defaults to clean', async () => {
  const { cleanTheme } = await import('../lib/site.js');
  assert.equal(cleanTheme({}).examLook, 'clean'); assert.equal(cleanTheme({ examLook: 'hall' }).examLook, 'hall'); assert.equal(cleanTheme({ examLook: 'x' }).examLook, 'clean');
});
