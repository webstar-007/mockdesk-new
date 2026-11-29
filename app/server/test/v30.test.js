import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v30-'));
process.env.MOCKDESK_ADMINS_FILE = path.join(dir, 'none.txt'); process.env.MOCKDESK_ADMIN_EMAILS = ''; process.env.MOCKDESK_BACKUPS = path.join(dir, 'backups');
const { createApp } = await import('../app.js');
const { openDb } = await import('../lib/db.js');
const { recordError } = await import('../lib/health.js');
const { RESULT_VERSION } = await import('../lib/scoring.js');
let clock = Date.now(); const bump = (ms = 20000) => { clock += ms; };
const db = openDb(path.join(dir, 't.db'));
const mails = [];
const app = createApp(db, { now: () => clock, allowIncomplete: true, serveClient: false, credKeyFile: path.join(dir, 'k'), mailer: { send: async (m) => { mails.push(m); } } });
const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}`;
const jars = {};
async function call(who, method, url, body) {
  const jar = (jars[who] ||= {});
  const r = await fetch(`${base}/api${url}`, { method, headers: { 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v) jar[k] = v; else delete jar[k]; }
  const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; } return { status: r.status, body: j, text };
}
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const idOf = (email) => db.prepare('SELECT id FROM users WHERE email=?').get(email).id;
const DAY = 86400000;
const ask = async (q) => (await call('boss', 'POST', '/admin/help/ask', { q })).body;
const att = (id, email, mock, score, at) => db.prepare("INSERT INTO attempts(id,user_id,mock_id,status,segment_index,started_at,submitted_at,score,accuracy) VALUES (?,?,?,'submitted',0,?,?,?,?)").run(id, idOf(email), mock, at - 1000, at, score, score);


test('abuse: counts requests, slows down heavy users, blocks and unblocks, refuses to block yourself', async () => {
  await call('boss', 'POST', '/auth/register', { name: 'Boss Admin', email: 'boss30@example.com', password: 'password123' });
  db.prepare("UPDATE users SET role='admin' WHERE email='boss30@example.com'").run();
  let r = await call('boss', 'GET', '/admin/abuse'); assert.equal(r.status, 200); assert.equal(r.body.config.enabled, true); assert.deepEqual(r.body.config.trusted, ['127.0.0.1', '::1']);
  assert.equal((await call('boss', 'PUT', '/admin/abuse/config', { trusted: ['nonsense address'] })).status, 400);
  // the test machine is on loopback, so take it off the trusted list to see the limit work
  r = await call('boss', 'PUT', '/admin/abuse/config', { trusted: [], perIpPerMin: 40 }); assert.equal(r.status, 200); assert.equal(r.body.config.perIpPerMin, 40);
  let limited = 0; for (let i = 0; i < 60; i++) { const x = await call('anon', 'GET', '/mocks'); if (x.status === 429) limited++; }
  assert.ok(limited > 0, 'some requests were slowed down');
  r = await call('boss', 'GET', '/admin/abuse'); assert.ok(r.body.totals.requests60 > 40); assert.ok(r.body.hosts.length >= 1);
  assert.ok(r.body.events.some((e) => e.kind === 'throttled'));
  // an admin stuck behind the limit can still reach the dashboard once the window passes; widen it again
  clock += 120000; r = await call('boss', 'PUT', '/admin/abuse/config', { perIpPerMin: 5000 }); assert.equal(r.status, 200);
  assert.equal((await call('boss', 'POST', '/admin/abuse/block', { ip: '127.0.0.1' })).status, 400, 'cannot block yourself');
  assert.equal((await call('boss', 'POST', '/admin/abuse/block', { ip: 'not an ip' })).status, 400);
  r = await call('boss', 'POST', '/admin/abuse/block', { ip: '203.0.113.9', minutes: 30, reason: 'test' }); assert.equal(r.status, 200);
  r = await call('boss', 'GET', '/admin/abuse'); assert.equal(r.body.blocks.length, 1); assert.ok(r.body.blocks[0].left > 0);
  r = await call('boss', 'POST', '/admin/abuse/unblock', { ip: '203.0.113.9' }); assert.equal(r.status, 200);
  assert.equal((await call('boss', 'POST', '/admin/abuse/unblock', { ip: '203.0.113.9' })).status, 404);
  r = await call('boss', 'PUT', '/admin/abuse/config', { reset: true }); assert.equal(r.body.config.perIpPerMin, 600);
});

test('question scores: every measured question gets 0-100 with reasons, plus grades and per-mock averages', async () => {
  db.prepare("INSERT OR IGNORE INTO mocks(id,number,name,difficulty,status,created_at,updated_at) VALUES ('mq30',300,'Quality 30','moderate','published',?,?)").run(clock, clock);
  const { scoreOf } = await import('../lib/qscore.js');
  const good = scoreOf({ flags: [], pctRight: 62, disc: 0.45, n: 40, pctSkipped: 4 }); assert.equal(good.score, 100); assert.equal(good.grade, 'good');
  const bad = scoreOf({ flags: [{ key: 'wrong_key' }], pctRight: 8, disc: -0.2, n: 40, pctSkipped: 4 }); assert.ok(bad.score < 40); assert.equal(bad.grade, 'poor'); assert.ok(bad.parts.length >= 2);
  const mid = scoreOf({ flags: [{ key: 'no_explanation' }], pctRight: 55, disc: 0.15, n: 40, pctSkipped: 2 }); assert.equal(mid.grade, 'good'.replace('good', mid.score >= 80 ? 'good' : 'fair'));
  const r = await call('boss', 'GET', '/admin/quality?min=1'); assert.equal(r.status, 200); assert.ok('grades' in r.body && 'avgScore' in r.body && Array.isArray(r.body.mockScores));
});

test('load test: sign-in rush, browsing, and admin dashboards, each with a plain result', async () => {
  await call('boss', 'POST', '/auth/register', { name: 'Boss LT', email: 'boss30lt@example.com', password: 'password123' });
  db.prepare("UPDATE users SET role='admin' WHERE email='boss30lt@example.com'").run();
  await call('boss', 'PUT', '/admin/abuse/config', { trusted: ['127.0.0.1', '::1'] });
  const run = async (body) => {
    const st = await call('boss', 'POST', '/admin/loadtest/start', { confirm: 'start', ...body }); assert.equal(st.status, 202, st.text);
    let g; for (let n = 0; n < 120; n++) { await new Promise((r) => setTimeout(r, 400)); g = (await call('boss', 'GET', '/admin/loadtest')).body; if (['done', 'failed'].includes(g.run?.phase)) break; }
    assert.equal(g.run.phase, 'done', g.run.error); return (await call('boss', 'GET', `/admin/loadtest/report/${g.history[0].id}`)).body.report;
  };
  // no mock is needed when nobody sits an exam
  const a = await run({ focus: 'signin', users: 8, durationSec: 5, signinPerMin: 30 });
  assert.equal(a.config.users, 0); assert.equal(a.people, 8); assert.ok(a.kinds.login.n >= 8, 'sign-ins were sent'); assert.equal(a.kinds.login.errors, 0, 'the per-IP sign-in limit does not block the test');
  assert.ok(a.areas.some((x) => x.key === 'signin') && !a.areas.some((x) => x.key === 'save'), 'only tested areas are listed');
  assert.ok(a.score >= 85 && a.scoreWhy.small && a.simple.note, 'a small clean test scores high but is flagged as small'); assert.equal(a.scoreV, 2);
  assert.ok(a.simple.title && a.simple.numbers.length === 4 && Array.isArray(a.simple.fixes));
  const b = await run({ focus: 'browse', users: 6, durationSec: 5, browserPerMin: 30, pages: ['me', 'mocks'] });
  assert.ok(b.pages && b.pages.n > 0 && b.areas.some((x) => x.key === 'browse'));
  const c = await run({ focus: 'staff', users: 3, durationSec: 5, staffPerMin: 30 });
  assert.ok(c.admin && c.admin.n > 0, 'admin pages were opened'); assert.equal(c.totals.coreErrorPct, 0, 'virtual admins can open the dashboards');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM users WHERE email LIKE '%@loadtest.invalid'").get().c, 0, 'virtual accounts removed');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM sessions WHERE ua='loadtest'").get().c, 0);
});

test('load test score: one red or amber part caps it, and a clean run is not capped', async () => {
  const { scoreDetail, areasOf, bandOf } = await import('../loadtest.js');
  const mk = (save, errs = 0, extra = {}) => { const r = { config: { users: 100, browsers: 0, staff: 0, durationSec: 120 }, kinds: { save: { p95: save, p50: 50, n: 10 } }, peaks: { cpuProc: 30, memUsedPct: 40, writeMs: 10, lagMs: 20, diskUsedPct: 30 }, totals: { requests: 1000, errorPct: errs, coreErrorPct: errs, p95: save }, pages: null, admin: null, ...extra }; r.areas = areasOf(r); return scoreDetail(r); };
  const fine = mk(100); assert.ok(fine.score >= 90 && fine.caps.length === 0 && fine.band === 'Excellent', JSON.stringify(fine));
  const amber = mk(1200); assert.ok(amber.score <= 74 && amber.band === 'Shaky' && amber.caps.length === 1);
  const red = mk(5000); assert.ok(red.score <= 49 && red.band === 'Poor');
  const failing = mk(100, 8); assert.ok(failing.score <= 49, 'many failed requests make it poor even when the fast ones were fast');
  const halted = mk(100, 0, { stopped: 'safety' }); assert.ok(halted.score <= 25);
  assert.equal(bandOf(75), 'Good'); assert.equal(bandOf(74), 'Shaky');
});

test('load test from a laptop: the downloaded script runs against the server and saves a result', async () => {
  const { spawn } = await import('node:child_process');
  await call('boss', 'POST', '/auth/register', { name: 'Boss R', email: 'boss30r@example.com', password: 'password123' });
  db.prepare("UPDATE users SET role='admin' WHERE email='boss30r@example.com'").run();
  const bad = await call('boss', 'POST', '/admin/loadtest/remote', { test: 'browse', people: 5, seconds: 20, base: 'javascript:alert(1)' }); assert.equal(bad.status, 400);
  const mk = await call('boss', 'POST', '/admin/loadtest/remote', { test: 'both', people: 6, seconds: 20, base }); assert.equal(mk.status, 200, mk.text);
  assert.ok(mk.body.script.includes('"key"') && !mk.body.script.includes('__CFG__'));
  assert.equal((await call('boss', 'GET', '/admin/loadtest/remote')).body.state, 'waiting');
  const wrong = await fetch(`${base}/api/lt/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'nope' }) }); assert.equal(wrong.status, 401);
  const f = path.join(os.tmpdir(), `lt-client-${Date.now()}.mjs`); fs.writeFileSync(f, mk.body.script);
  const out = await new Promise((resolve) => { let o = ''; const c = spawn(process.execPath, [f]); c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', (d) => { o += d; }); c.on('close', (code) => resolve({ code, o })); });
  fs.unlinkSync(f); assert.equal(out.code, 0, out.o); assert.ok(/Saved\. Open it/.test(out.o), out.o);
  const st = (await call('boss', 'GET', '/admin/loadtest/remote')).body; assert.equal(st.state, 'done'); assert.ok(st.reportId);
  const rep = (await call('boss', 'GET', `/admin/loadtest/report/${st.reportId}`)).body.report;
  assert.ok(rep.remote && rep.kinds.login.n >= 6 && rep.areas.length >= 2 && rep.simple.title && rep.score >= 0, 'a normal result page can be built from the laptop measurements');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM users WHERE email LIKE '%@loadtest.invalid'").get().c, 0, 'temporary accounts removed');
  const again = await fetch(`${base}/api/lt/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: mk.body.script.match(/"key": ?"([^"]+)"/)[1] }) }); assert.equal(again.status, 401, 'the key stops working once the test is over');
});

// ---- v34: daily brief ----
import { DatabaseSync } from 'node:sqlite';
import { buildDaily, dailyRunner, tipOf, TIPS } from '../lib/digest.js';
test('daily brief has a greeting, a streak line and a tip', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE attempts(id INTEGER PRIMARY KEY,user_id INT,started_at INT,status TEXT,submitted_at INT,result TEXT); CREATE TABLE assignments(id INTEGER PRIMARY KEY,batch_id INT,title TEXT,due_at INT,archived INT); CREATE TABLE batch_members(batch_id INT,user_id INT); INSERT INTO users VALUES(1,'Asha Rao');");
  const t = Date.now();
  const m = buildDaily(db, 1, t);
  assert.match(m.body, /^Good morning, Asha\./);
  assert.match(m.body, /new streak/);
  assert.ok(m.body.includes(`Tip: ${tipOf(t)}`));
  assert.ok(TIPS.length >= 30);
  db.prepare('INSERT INTO batch_members VALUES(1,1)').run(); db.prepare('INSERT INTO assignments VALUES(1,1,?,?,0)').run('Algebra set', t + 3600000);
  assert.match(buildDaily(db, 1, t).body, /Due soon: Algebra set/);
});
test('daily runner stays quiet when switched off', async () => {
  const run = dailyRunner({ db: null, notifier: null });
  assert.equal(await run({ cfg: { daily: { enabled: false } }, t: Date.now() }), null);
});

// ---- v35: feature switches ----
import { controlsOf, cleanControls, featureOnFor, featuresFor, FEATURES } from '../lib/controls.js';
test('feature switch: off, on for everyone, or only for chosen batches', () => {
  const mk = (o) => controlsOf({ get: () => o });
  assert.equal(featureOnFor(mk({}), 'practice', []), true);
  assert.equal(featureOnFor(mk({ features: { practice: false } }), 'practice', [1]), false);
  const some = mk({ featureBatches: { practice: [3, 7] } });
  assert.equal(featureOnFor(some, 'practice', [7]), true);
  assert.equal(featureOnFor(some, 'practice', [4]), false);
  assert.equal(featureOnFor(some, 'practice', []), false);
  assert.equal(featuresFor(some, [3]).practice, true); assert.equal(featuresFor(some, [3]).notebook, true);
  assert.ok('certificates' in FEATURES);
});
test('feature batches are cleaned and empty lists dropped', () => {
  const c = cleanControls({ featureBatches: { practice: ['3', 3, 'x', -1], notebook: [], bogus: [1] } });
  assert.deepEqual(c.featureBatches, { practice: [3] });
});

// ---- v36: custom roles ----
import { cleanRoles } from '../lib/perms.js';
test('custom roles: named, de-duplicated, content always on, built-in names refused', () => {
  const r = cleanRoles([{ label: ' Finance ', perms: ['data', 'bogus'] }, { label: 'Finance', perms: ['students'] }, { key: 'r_old', label: 'Old', perms: [] }].slice(0, 1).concat([{ key: 'r_old', label: 'Old', perms: [] }]));
  assert.equal(r[0].label, 'Finance'); assert.equal(r[0].key, 'r_finance'); assert.deepEqual(r[0].perms, ['content', 'data']);
  assert.equal(r[1].key, 'r_old'); assert.deepEqual(r[1].perms, ['content']);
  assert.throws(() => cleanRoles([{ label: 'Analyst', perms: [] }]), /already a role/);
  assert.throws(() => cleanRoles([{ label: 'A', perms: [] }, { label: 'a', perms: [] }]), /already a role/);
  assert.throws(() => cleanRoles([{ label: '  ' }]), /name/);
});

// ---- v37: wording and theme ----
import { say, cleanWording, WORDING } from '../lib/wording.js';
import { cleanTheme, cleanSite } from '../lib/site.js';
test('wording: built-in text by default, admin text with placeholders filled in', () => {
  const none = { get: () => ({}) };
  assert.equal(say(none, 'streak', { days: 6 }).title, 'Your 6-day practice streak ends tonight');
  const set = { get: () => ({ streak: { title: '{days} days in a row. Keep it up!' } }) };
  const m = say(set, 'streak', { days: 6 }); assert.equal(m.title, '6 days in a row. Keep it up!'); assert.equal(m.body, WORDING.streak.body);
  assert.equal(say(null, 'welcome', {}).title, WORDING.welcome.title);
});
test('wording: unknown placeholders are refused, unchanged text is not stored', () => {
  assert.throws(() => cleanWording({ streak: { title: 'Hi {nope}' } }), /not available/);
  assert.deepEqual(cleanWording({ streak: { title: WORDING.streak.title, body: WORDING.streak.body } }), {});
  assert.deepEqual(cleanWording({ welcome: { title: 'Hello {name}', body: '' } }), { welcome: { title: 'Hello {name}' } });
});
test('theme: only known choices are kept', () => {
  assert.deepEqual(cleanTheme({ radius: 'round', font: 'comic', scale: 'large', mode: 'dark' }), { radius: 'round', font: 'system', scale: 'large', mode: 'dark', examLook: 'clean' });
  assert.equal(cleanSite({ name: 'X', theme: { radius: 'sharp' } }).theme.radius, 'sharp');
});
