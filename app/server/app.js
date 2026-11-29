import { staminaOf } from './lib/stamina.js';
import { broadcastDue } from './adminExtras.js';
import { runCampaigns } from './campaigns.js';
import { limitsOf, siteOf } from './lib/site.js';
import compression from 'compression';
import { permsOf } from './lib/perms.js';
import { recordError, recentErrors } from './lib/health.js';
import { makeAbuse } from './lib/abuse.js';
import { makeInstitutes } from './lib/institutes.js';
import { makeControlsCache, makeMetrics, makeJobs, ipBlocked, emailAllowed, FEATURE_PATHS, FEATURE_NAMES, featureOnFor, featuresFor } from './lib/controls.js';
import { runBackup } from './ops.js';
import { answerDoubt } from './lib/doubts.js';
import { plainSummary } from './lib/summary.js';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import examConfig from '../config/exam.config.js';
import { validateDbMock } from './lib/bank.js';
import { seedFromFiles, loadQuestions, mockRow, parseMock, sectionsFor, segmentsFor } from './lib/catalog.js';
import { adminRouter, UPLOAD_DIR } from './admin.js';
import { makeFeatures2 } from './features2.js';
import { makeAssignments } from './assignments.js';
import { makeTips, mountTipsStudent, mountTipsTeacher } from './tips.js';
import { makeSettings } from './lib/settings.js';
import { mountShare, mountSharePublic } from './share.js';
import { makeV24 } from './v24.js';
import { makeDrafter } from './lib/drafter.js';
import { makeLiveEnv, makeCredentials, lazy } from './lib/credentials.js';
import { makeMailer, makePusher, makeWhatsApp, createNotifier } from './lib/notify.js';
import { runReminders, reminderConfig, setTimezone } from './lib/reminders.js';
import { digestRunner, dailyRunner } from './lib/digest.js';
import { liveResultsRunner, personalBest } from './lib/events.js';
import { makeFeatures } from './features.js';
import { makeExams } from './lib/exams.js';
import { sectionDef, allSections } from './lib/sections.js';
import { promoteAdmins } from './lib/admins.js';
import { mountSupportStudent } from './support.js';
import { buildResult, upgradeResult } from './lib/scoring.js';
import { makeSender, normEmail, normPhone, maskId, newCode, hashCode, codeMatches, OTP_TTL_MS, OTP_COOLDOWN_MS, OTP_MAX_PER_HOUR, OTP_MAX_WRONG } from './lib/otp.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GRACE_MS = 5000;
// Dev/testing only: MOCKDESK_TIME_SCALE=0.02 shortens every section timer (e.g. 30 min -> 36 s).
const SCALE = Number(process.env.MOCKDESK_TIME_SCALE) > 0 ? Number(process.env.MOCKDESK_TIME_SCALE) : 1;
const INSTRUCTIONS = [
  'The paper has five sections: Mathematical Abilities, Reasoning, English, General Awareness and Computer Knowledge.',
  'Each section has its own countdown. When it ends, answers are saved and submitted automatically and the next section opens.',
  'Once a section has ended you cannot return to it.',
  'Every question carries 3 marks. 1 mark is deducted for each wrong answer. There is no penalty for unanswered questions.',
  'Computer Knowledge is a qualifying section. You must score at least 27 of its 60 marks to qualify. Its marks are not added to your total score.',
  'Use the question palette to jump to any question inside the open section.',
  'Mark for Review is only a reminder for you; a marked question that has an answer is still evaluated.',
  'Your progress is saved automatically. If you lose connection or close the tab, sign in and resume. The clock keeps running.',
];

const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
// Sign-in and sign-up hash on the thread pool, so a rush of students logging in does not freeze everyone else's autosaves.
const hashPwAsync = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? no(e) : ok(k.toString('hex')))));
const iso = (ms) => new Date(ms).toISOString();

export function createApp(db, { allowIncomplete = process.env.MOCKDESK_ALLOW_INCOMPLETE === '1', now = () => Date.now(), serveClient = true, otpSender, mailer, whatsapp, drafter, credKeyFile, exitFn } = {}) {
  const app = express();
  app.use(compression()); // results are about 250 KB of JSON; gzip makes that about 30 KB and cuts the data-transfer bill
  app.use(express.json({ limit: '1mb' }));

  // ---------- mock catalogue (cached; validated banks only unless allowIncomplete) ----------
  seedFromFiles(db);
  const promote = () => promoteAdmins(db);
  promote();
  db.prepare("INSERT OR IGNORE INTO mocks(id,number,name,difficulty,description,status,tags,source,created_at,updated_at) VALUES ('practice',0,'Practice set','moderate','Personalised practice (hidden)','archived','[]','practice',?,?)").run(now(), now());
  const exams = makeExams(db);
  const settings = makeSettings(db);
  // Keys typed into Admin > Integrations are applied as an overlay on the server settings, so no restart is needed.
  const live = makeLiveEnv(); const dbFile = db.prepare('PRAGMA database_list').get()?.file || '';
  const creds = makeCredentials({ settings, live, keyFile: credKeyFile ?? (dbFile ? path.join(path.dirname(dbFile), '.mockdesk-key') : null) });
  if (otpSender === undefined) otpSender = makeSender(live.env);
  if (mailer === undefined) mailer = lazy(makeMailer, live.env, ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM']);
  if (whatsapp === undefined) whatsapp = lazy(makeWhatsApp, live.env, ['WHATSAPP_PROVIDER', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_TEMPLATE', 'WHATSAPP_LANG', 'WHATSAPP_FROM', 'WHATSAPP_CONTENT_SID', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN']);
  if (drafter === undefined) drafter = lazy(makeDrafter, live.env, ['AI_PROVIDER', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'MOCKDESK_AI_MODEL'], ['ask']);
  const controls = makeControlsCache(settings, now); const metrics = makeMetrics(now); const jobs = makeJobs(now);
  app.jobs = jobs; app.metrics = metrics; const ltKey = { token: '', remote: '', remoteExp: 0 }; // set only while a load test runs; lets its virtual students past the per-IP limits
  const abuse = makeAbuse({ now, settings, db, skip: (req) => !!ltKey.remote && req.headers['x-loadtest'] === ltKey.remote && now() < ltKey.remoteExp }); app.abuse = abuse;
  app.use('/api', metrics.middleware);
  app.use('/api', (req, res, next) => (ipBlocked(req.ip, controls().blockedIps) ? res.status(403).json({ error: 'Access from this network is blocked.', code: 'BLOCKED' }) : next()));
  app.use('/api', abuse.middleware);
  const notifier = createNotifier({ db, now, settings, mailer, pusher: makePusher(settings, live.env), whatsapp });
  const cache = new Map();
  const invalidate = () => { cache.clear(); snaps.clear(); };
  const hydrate = ({ meta, questions, segments, sectionsCfg, complete }) => ({ meta, questions, segments, sectionsCfg, complete, byId: new Map(questions.map((q) => [q.id, q])) });
  /** Build a runnable mock from the database. Returns null when it does not exist or (unless allowIncomplete) does not validate. */
  function getMock(id) {
    if (cache.has(id)) return cache.get(id);
    const row = parseMock(mockRow(db, id));
    if (!row) return null;
    const pattern = exams.patternFor(row.exam_id);
    const questions = loadQuestions(db, id, pattern);
    const v = validateDbMock(row, questions, pattern);
    const complete = v.errors.length === 0;
    if (!complete && !allowIncomplete) { cache.set(id, null); return null; }
    const m = hydrate({ meta: { ui: pattern.interface || { style: 'ssc', calculator: false }, id: row.id, number: row.number, name: row.name, difficulty: row.difficulty, description: row.description, status: row.status, tags: row.tags, source: row.source, examId: row.exam_id || examConfig.exam.id, kind: row.kind || 'mock', paperYear: row.paper_year || null, paperLabel: row.paper_label || '', liveUntil: row.live_until || null, availableFrom: row.available_from || null }, questions, segments: segmentsFor(questions, row.source, pattern), sectionsCfg: sectionsFor(questions, row.source, pattern), complete });
    cache.set(id, m);
    return m;
  }
  /** An attempt runs against the questions it started with, so later edits never change a test in progress. */
  const snaps = new Map();
  function mockOf(a) {
    if (!a.snapshot) return getMock(a.mock_id);
    let m = snaps.get(a.id);
    if (!m) { m = hydrate(JSON.parse(a.snapshot)); if (snaps.size > 200) snaps.clear(); snaps.set(a.id, m); }
    return m;
  }
  const mockName = (id) => db.prepare('SELECT name FROM mocks WHERE id=?').get(id)?.name || id;
  const segQuestions = (m, segIdx) => m.questions.filter((q) => m.segments[segIdx].sections.includes(q.section));
  const isQual = (k, m) => !!(m?.sectionsCfg?.[k] || sectionDef(k))?.qualifying;
  // Totals count only scored sections; qualifying sections (Computer) are listed separately.
  const totals = (m) => ({
    q: m.questions.filter((q) => !isQual(q.section, m)).length,
    marks: m.questions.filter((q) => !isQual(q.section, m)).reduce((a, q) => a + q.marks, 0),
    min: m.segments.reduce((a, s) => a + s.minutes, 0),
  });
  const readResult = (r) => upgradeResult(JSON.parse(r.result), allSections());
  const features = makeFeatures({ db, now, settings, notifier, getMock, readResult, iso, exams });
  const assign = makeAssignments({ db, now, notifier, readResult });
  const tips = makeTips({ db, now, settings, readResult, notifier, controls, getMock });
  const features2 = makeFeatures2({ db, now, iso, notifier, readResult, dropCaches: () => { snaps.clear(); features.clearBoards(); cache.clear(); } });
  const v24 = makeV24({ db, now, notifier, settings, readResult });
  app.exams = exams;
  const extras = [digestRunner({ db, notifier }), dailyRunner({ db, notifier, settings }), liveResultsRunner({ db, notifier, board: features.board }), v24.mockRunner];
  const runRem = (opts = {}) => runReminders({ db, notifier, settings, now, extras, ...opts });
  app.runReminders = runRem;
  app.notifier = notifier; app.db = db; app.settingsStore = settings;

  // ---------- auth ----------
  const cookieOf = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
  const publicUser = (u) => ({ perms: u.role === 'editor' ? permsOf(u) : undefined, scopeInstitute: u.scope_institute ?? null, instituteId: u.institute_id ?? 1, instituteSlug: institutes.byId(u.institute_id ?? 1)?.slug || 'main', role: u.role || 'student', id: u.id, name: u.name, email: u.email, phone: u.phone || null, targetScore: u.target_score, examDate: u.exam_date, createdAt: u.created_at });
  const logLogin = (req, userId, ok, who, note = '') => { try {
    const m = /otp/.test(req?.path || '') ? 'code' : /register/.test(req?.path || '') ? 'sign-up' : 'password';
    db.prepare('INSERT INTO login_log(at,user_id,who,ok,method,ip,ua,note) VALUES (?,?,?,?,?,?,?,?)').run(now(), userId || null, String(who || '').slice(0, 120), ok ? 1 : 0, m, req?.ip || null, String(req?.headers?.['user-agent'] || '').slice(0, 160), note.slice(0, 120));
    if (Math.random() < 0.02) db.prepare('DELETE FROM login_log WHERE at<?').run(now() - 90 * 86400000);
  } catch { /* logging must never block a sign-in */ } };
  function startSession(res, userId, remember = true) {
    if (res.req) logLogin(res.req, userId, true, db.prepare('SELECT COALESCE(email,phone) w FROM users WHERE id=?').get(userId)?.w);
    const sid = crypto.randomBytes(32).toString('hex'); const L = limitsOf(settings); const ms = remember ? L.sessionDays * 24 * 3600 * 1000 : L.sessionHours * 3600 * 1000;
    db.prepare('INSERT INTO sessions(id,user_id,expires_at,ip,ua,created_at) VALUES (?,?,?,?,?,?)').run(sid, userId, now() + ms, res.req?.ip || null, String(res.req?.headers?.['user-agent'] || '').slice(0, 160), now());
    res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; SameSite=Lax; Path=/${remember ? `; Max-Age=${ms / 1000}` : ''}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }
  function auth(req, res, next) {
    const sid = cookieOf(req).sid;
    const row = sid && db.prepare('SELECT u.* , s.expires_at, s.view_by FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?').get(sid);
    if (!row || row.expires_at < now()) return res.status(401).json({ error: 'Please sign in' });
    if (row.status === 'suspended') return res.status(403).json({ error: 'This account has been suspended. Contact the administrator.', code: 'SUSPENDED' });
    if (row.view_by) { // an admin looking at the student's screen: read-only, and it does not count as the student being active
      req.viewAs = { by: row.view_by }; req.user = row; req.sid = sid;
      if (!['GET', 'HEAD'].includes(req.method) && !['/view-as/exit', '/auth/logout'].includes(req.path)) return res.status(403).json({ error: 'You are viewing this account as an admin. Changes are switched off. Use Exit to go back.', code: 'VIEW_ONLY' });
      return next();
    }
    if (!row.last_seen || now() - row.last_seen > 60000 || row.last_ip !== req.ip) db.prepare('UPDATE users SET last_seen=?, last_ip=? WHERE id=?').run(now(), req.ip || null, row.id);
    req.user = row; req.sid = sid; next();
  }
  if (process.env.MOCKDESK_TRUST_PROXY) app.set('trust proxy', 1); // set when a proxy such as Caddy or Nginx sits in front
  const institutes = makeInstitutes({ db, settings });
  const api = express.Router(); api.use((req, res, next) => { req.institute = institutes.resolve(req); next(); }); const ltRouter = express.Router(); app.use('/api/lt', ltRouter); // key-protected routes for load tests run from an admin's laptop
  const signupBlock = (email) => { const c = controls(); if (c.maintenance.mode === 'hard') return 'The site is under maintenance. Please try again later.'; if (!c.signups.open) return c.signups.message || 'New sign-ups are closed right now.'; if (email && !emailAllowed(email, c)) return c.signups.message || `Sign-ups are limited to ${c.signups.domains.map((d) => '@' + d).join(', ')} email addresses.`; return ''; };
  const attempts = new Map(); // simple in-memory rate limit for auth
  const limited = (req, res) => {
    if (ltKey.token && req.headers['x-loadtest'] === ltKey.token) return false;
    if (ltKey.remote && req.headers['x-loadtest'] === ltKey.remote && now() < ltKey.remoteExp) return false;
    const k = req.ip; const t = now(); const a = (attempts.get(k) || []).filter((x) => t - x < 60000);
    a.push(t); attempts.set(k, a);
    if (a.length > 30) { res.status(429).json({ error: 'Too many attempts, try again in a minute' }); return true; }
    return false;
  };

  api.post('/auth/register', async (req, res) => {
    if (limited(req, res)) return;
    const { name, email, password } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Name is required' });
    if (!/^\S+@\S+\.\S+$/.test(email || '')) return res.status(400).json({ error: 'Enter a valid email' });
    if (typeof password !== 'string' || password.length < limitsOf(settings).minPassword) return res.status(400).json({ error: `Password must be at least ${limitsOf(settings).minPassword} characters` });
    const mail = email.trim().toLowerCase();
    { const e = signupBlock(mail); if (e) return res.status(403).json({ error: e, code: 'SIGNUPS_CLOSED' }); }
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(mail)) return res.status(409).json({ error: 'An account with this email already exists' });
    const salt = crypto.randomBytes(16).toString('hex'); const hashed = await hashPwAsync(password, salt);
    let r; try { r = db.prepare('INSERT INTO users(name,email,salt,hash,created_at,institute_id) VALUES (?,?,?,?,?,?)').run(String(name).trim().slice(0, 80), mail, salt, hashed, iso(now()), req.institute.id); } catch { return res.status(409).json({ error: 'An account with this email already exists' }); }
    features.applyReferral(Number(r.lastInsertRowid), req.body?.ref);
    promote(); startSession(res, Number(r.lastInsertRowid), req.body?.remember !== false);
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid)) });
  });
  api.post('/auth/login', async (req, res) => {
    if (limited(req, res)) return;
    const { email, password } = req.body || {};
    promote();
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').trim().toLowerCase());
    if (!u) { logLogin(req, null, false, email, 'no account'); return res.status(404).json({ error: 'No account found with this email. Create an account first.', code: 'NO_ACCOUNT' }); }
    const ok = u && u.hash && crypto.timingSafeEqual(Buffer.from(await hashPwAsync(String(password || ''), u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
    if (!ok) { logLogin(req, u.id, false, u.email, 'wrong password'); return res.status(401).json({ error: 'Incorrect email or password' }); }
    if (u.status === 'suspended') return res.status(403).json({ error: 'This account has been suspended. Contact the administrator.', code: 'SUSPENDED' });
    startSession(res, u.id, req.body?.remember !== false);
    res.json({ user: publicUser(u) });
  });
  // ---- one-time-password sign-in (email or mobile). Signing in with a new email/number creates the account. ----
  api.post('/auth/otp/request', async (req, res) => {
    if (limited(req, res)) return;
    const channel = req.body?.channel === 'sms' ? 'sms' : req.body?.channel === 'email' ? 'email' : null;
    if (!channel) return res.status(400).json({ error: 'Choose email or mobile' });
    const id = channel === 'email' ? normEmail(req.body.identifier) : normPhone(req.body.identifier);
    if (!id) return res.status(400).json({ error: channel === 'email' ? 'Enter a valid email' : 'Enter a valid mobile number' });
    const key = `${channel}:${id}`, t = now(); const row = db.prepare('SELECT * FROM otps WHERE key=?').get(key);
    if (row && t - row.sent_at < OTP_COOLDOWN_MS) return res.status(429).json({ error: `Please wait ${Math.ceil((OTP_COOLDOWN_MS - (t - row.sent_at)) / 1000)} s before asking for another code`, code: 'COOLDOWN', retryIn: Math.ceil((OTP_COOLDOWN_MS - (t - row.sent_at)) / 1000) });
    const fresh = !row || t - row.window_start > 3600000; const count = fresh ? 0 : row.sent_count;
    if (count >= limitsOf(settings).otpPerHour) return res.status(429).json({ error: 'Too many codes requested. Try again in an hour.', code: 'HOURLY' });
    const code = newCode(), salt = crypto.randomBytes(16).toString('hex');
    try { await otpSender({ channel, to: id, code, brand: req.institute?.id > 1 ? (req.institute.brand?.name || req.institute.name) : notifier.siteName() }); }
    catch (e) { console.error('OTP delivery failed:', e.message); recordError('otp', e.message); return res.status(e.code === 'OTP_NOT_CONFIGURED' ? 503 : 502).json({ error: e.code === 'OTP_NOT_CONFIGURED' ? 'Code delivery is not set up on this server' : 'Could not send the code. Try again shortly.' }); }
    db.prepare('INSERT OR REPLACE INTO otps(key,salt,code_hash,expires_at,wrong,sent_at,window_start,sent_count) VALUES (?,?,?,?,0,?,?,?)').run(key, salt, hashCode(code, salt), t + limitsOf(settings).otpMinutes * 60000, t, fresh ? t : row.window_start, count + 1);
    const exists = !!db.prepare(`SELECT 1 FROM users WHERE ${channel === 'email' ? 'email' : 'phone'}=?`).get(id);
    res.json({ ok: true, exists, channel, to: maskId(channel, id), resendIn: OTP_COOLDOWN_MS / 1000, expiresIn: limitsOf(settings).otpMinutes * 60 });
  });
  api.post('/auth/otp/verify', (req, res) => {
    if (limited(req, res)) return;
    const channel = req.body?.channel === 'sms' ? 'sms' : req.body?.channel === 'email' ? 'email' : null;
    const id = channel === 'email' ? normEmail(req.body?.identifier) : channel ? normPhone(req.body?.identifier) : null;
    const code = String(req.body?.code || '').trim();
    if (!id || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit code' });
    const key = `${channel}:${id}`, row = db.prepare('SELECT * FROM otps WHERE key=?').get(key);
    if (!row || row.expires_at < now()) { if (row) db.prepare('DELETE FROM otps WHERE key=?').run(key); return res.status(400).json({ error: 'This code has expired. Ask for a new one.', code: 'EXPIRED' }); }
    if (!codeMatches(code, row.salt, row.code_hash)) {
      if (row.wrong + 1 >= limitsOf(settings).otpMaxWrong) { db.prepare('DELETE FROM otps WHERE key=?').run(key); return res.status(429).json({ error: 'Too many wrong codes. Ask for a new one.', code: 'LOCKED' }); }
      db.prepare('UPDATE otps SET wrong=wrong+1 WHERE key=?').run(key); logLogin(req, null, false, id, 'wrong code');
      return res.status(401).json({ error: `Incorrect code. ${limitsOf(settings).otpMaxWrong - row.wrong - 1} tries left.` });
    }
    const col = channel === 'email' ? 'email' : 'phone';
    let u = db.prepare(`SELECT * FROM users WHERE ${col}=?`).get(id), isNew = false;
    const given = String(req.body?.name || '').trim().slice(0, 80);
    if (!u) { const e = signupBlock(channel === 'email' ? id : ''); if (e) return res.status(403).json({ error: e, code: 'SIGNUPS_CLOSED' }); }
    if (!u && !given) return res.status(400).json({ error: 'No account exists for this yet. Enter your name to create one, or go to Sign up.', code: 'NAME_REQUIRED' });
    db.prepare('UPDATE otps SET code_hash=?, expires_at=0 WHERE key=?').run('', key); // single use
    if (!u) {
      const name = given;
      const r = db.prepare(`INSERT INTO users(name,${col},created_at,institute_id) VALUES (?,?,?,?)`).run(name || 'Student', id, iso(now()), req.institute.id);
      u = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid); isNew = true; features.applyReferral(u.id, req.body?.ref);
    }
    if (u.status === 'suspended') return res.status(403).json({ error: 'This account has been suspended. Contact the administrator.', code: 'SUSPENDED' });
    promote(); u = db.prepare('SELECT * FROM users WHERE id=?').get(u.id);
    startSession(res, u.id, req.body?.remember !== false);
    res.json({ user: publicUser(u), isNew });
  });
  api.post('/auth/logout', (req, res) => {
    const sid = cookieOf(req).sid; if (sid) db.prepare('DELETE FROM sessions WHERE id=?').run(sid);
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0'); res.json({ ok: true });
  });
  api.get('/config', (req, res) => res.json({
    exam: examConfig.exam,
    sections: allSections(),
    exams: exams.list().filter((d) => d.active !== 0).map((d) => ({ id: d.id, name: d.name, short: d.short || d.name, description: d.description || '', interface: d.interface || { style: 'ssc', calculator: false } })),
    patterns: Object.fromEntries(exams.list().map((d) => { const p = exams.patternFor(d.id); return [d.id, { sections: p.sections, segments: p.segments, scoredMarks: Object.values(p.sections).filter((x) => !x.qualifying).reduce((a, x) => a + x.questions * x.marksPerQuestion, 0) }]; })),
    scoredMarks: Object.values(examConfig.sections).filter((x) => !x.qualifying).reduce((a, x) => a + x.questions * x.marksPerQuestion, 0),
    segments: examConfig.segments,
    instructions: INSTRUCTIONS,
    lowTimeWarningSeconds: examConfig.lowTimeWarningSeconds,
    autosaveMs: examConfig.autosaveMs,
    statuses: examConfig.statuses,
  }));

  api.get('/health', (req, res) => res.json({ ok: true, exam: examConfig.exam.id, mocks: db.prepare("SELECT id FROM mocks WHERE status='published'").all().filter((r) => getMock(r.id)).length }));

  // Public: what the landing page shows to visitors who have not signed in. Nothing personal; cached for a minute.
  let pubCache = { at: 0, body: null };
  mountSharePublic(api, { db, now }); v24.mountPublic(api);
  setTimezone(limitsOf(settings).timezone);
  api.get('/public/site', (req, res) => { const s = institutes.siteFor(req.institute); res.setHeader('Vary', 'Host, X-Institute'); res.setHeader('Cache-Control', 'public, max-age=60'); res.json({ name: s.name, tagline: s.tagline, heroTitle: s.heroTitle, heroText: s.heroText, supportEmail: s.supportEmail, supportPhone: s.supportPhone, disclaimer: s.disclaimer, faq: s.faq, logoUrl: s.logoUrl, accent: s.accent, theme: s.theme, footerText: s.footerText, institute: s.institute, minPassword: limitsOf(settings).minPassword, maintenance: controls().maintenance.mode, maintenanceMessage: controls().maintenance.message, signupsOpen: controls().signups.open, signupDomains: controls().signups.domains, features: controls().features }); });
  api.get('/public/overview', (req, res) => {
    if (!pubCache.body || Date.now() - pubCache.at > 60000) {
      const mocks = [];
      for (const row of db.prepare("SELECT id FROM mocks WHERE status='published' AND (available_from IS NULL OR available_from<=?) ORDER BY number, created_at").all(now())) {
        const m = getMock(row.id); if (!m) continue;
        const t = totals(m);
        mocks.push({ id: m.meta.id, number: m.meta.number, name: m.meta.name, difficulty: m.meta.difficulty, description: m.meta.description, questions: t.q, marks: t.marks, minutes: t.min });
      }
      const sections = Object.entries(examConfig.sections).map(([key, s]) => ({ key, name: s.name, short: s.short, questions: s.questions, qualifying: !!s.qualifying, qualifyingMarks: s.qualifyingMarks || null, marks: s.marksPerQuestion, negative: s.negativeMarks }));
      const segments = examConfig.segments.map((s) => ({ sections: s.sections, minutes: s.minutes }));
      pubCache = { at: Date.now(), body: { exam: examConfig.exam.name, mocks, sections, segments, totals: { mocks: mocks.length, questions: mocks.reduce((a, x) => a + x.questions, 0) } } };
    }
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(pubCache.body);
  });

  // Tracked links: a push, email or WhatsApp link opens through here so we can count clicks, then goes on to the real page.
  api.get('/r/:id/:sig', (req, res) => {
    const id = Number(req.params.id); const n = id && notifier.sigOk(id, req.params.sig) ? db.prepare('SELECT id, link FROM notifications WHERE id=?').get(id) : null;
    if (!n) return res.redirect(302, '/');
    const t = now(); db.prepare('UPDATE notifications SET clicked_at=COALESCE(clicked_at,?), opened_at=COALESCE(opened_at,?), read_at=COALESCE(read_at,?) WHERE id=?').run(t, t, t, id);
    res.redirect(302, /^(\/(?!\/)|https?:\/\/)/.test(n.link || '') ? n.link : '/');
  });
  api.get('/o/:id/:sig.gif', (req, res) => {
    const id = Number(req.params.id);
    if (id && notifier.sigOk(id, req.params.sig)) db.prepare('UPDATE notifications SET opened_at=COALESCE(opened_at,?) WHERE id=?').run(now(), id);
    res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' }).end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
  });
  api.get('/unsubscribe', (req, res) => {
    const uid = Number(req.query.u);
    if (!uid || !notifier.tokenOk(uid, req.query.t)) return res.status(400).type('html').send('<p>This link is not valid.</p>');
    const u = db.prepare('SELECT notify_prefs FROM users WHERE id=?').get(uid); let p = {}; try { p = JSON.parse(u?.notify_prefs || '{}'); } catch { /* defaults */ }
    p.email = false; db.prepare('UPDATE users SET notify_prefs=? WHERE id=?').run(JSON.stringify(p), uid);
    res.type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>You are unsubscribed</h1><p>We will not email you reminders any more. You can switch them back on in your profile.</p><p><a href="/">Back to MockDesk</a></p>');
  });
  api.use(auth);
  api.use((req, res, next) => { // maintenance mode and feature switches apply to students and teachers; staff always get through
    if (['admin', 'editor'].includes(req.user.role)) return next();
    const c = controls(); const m = c.maintenance;
    const msg = m.message || 'MockDesk is down for maintenance. Please come back soon.';
    if (m.mode === 'hard' && !['/me', '/auth/logout', '/config'].includes(req.path)) return res.status(503).json({ error: msg, code: 'MAINTENANCE' });
    if (m.mode === 'soft' && req.method === 'POST' && /^\/(mocks\/[^/]+\/start|practice)/.test(req.path)) return res.status(503).json({ error: msg, code: 'MAINTENANCE' });
    const off = (k, label) => res.status(403).json({ error: `${label} is switched off right now.`, code: 'FEATURE_OFF' });
    let mine = null; const batches = () => (mine ||= db.prepare('SELECT batch_id FROM batch_members WHERE user_id=?').all(req.user.id).map((x) => x.batch_id));
    for (const [k, re] of Object.entries(FEATURE_PATHS)) if (re.test(req.path) && !featureOnFor(c, k, c.featureBatches?.[k]?.length ? batches() : [])) return off(k, FEATURE_NAMES[k]);
    return next();
  });
  api.get('/me', (req, res) => res.json({ user: { ...publicUser(req.user), features: featuresFor(controls(), db.prepare('SELECT batch_id FROM batch_members WHERE user_id=?').all(req.user.id).map((x) => x.batch_id)) }, viewAs: req.viewAs ? { by: db.prepare('SELECT name FROM users WHERE id=?').get(req.viewAs.by)?.name || 'Admin' } : undefined }));
  // View as student: a separate, read-only, one-hour session for the student's account. The admin's own session is kept in a second cookie.
  api.post('/admin/users/:id/view-as', (req, res) => {
    if (req.viewAs || req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access only' });
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id)); if (!u) return res.status(404).json({ error: 'User not found' });
    if ((u.role || 'student') !== 'student') return res.status(400).json({ error: 'You can view student accounts only.' });
    const sid = crypto.randomBytes(32).toString('hex'); db.prepare('INSERT INTO sessions(id,user_id,expires_at,ip,ua,created_at,view_by) VALUES (?,?,?,?,?,?,?)').run(sid, u.id, now() + 3600000, req.ip || null, 'view-as', now(), req.user.id);
    const sec = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', [`adm_sid=${req.sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${sec}`, `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${sec}`]);
    db.prepare('INSERT INTO audit(at,admin_id,admin_name,action,target,detail) VALUES (?,?,?,?,?,?)').run(now(), req.user.id, req.user.name, 'view_as_start', u.email || u.phone || String(u.id), '');
    res.json({ ok: true, name: u.name });
  });
  api.post('/view-as/exit', (req, res) => {
    if (!req.viewAs) return res.status(400).json({ error: 'You are not viewing as anyone.' });
    const back = cookieOf(req).adm_sid; const adm = back && db.prepare("SELECT s.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND u.id=? AND u.role='admin' AND s.expires_at>?").get(back, req.viewAs.by, now());
    db.prepare('DELETE FROM sessions WHERE id=?').run(req.sid); const sec = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', [adm ? `sid=${adm.id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${sec}` : 'sid=; Path=/; Max-Age=0', 'adm_sid=; Path=/; Max-Age=0']);
    res.json({ ok: true, signedIn: !!adm });
  });
  api.patch('/me', (req, res) => {
    const { name, targetScore, examDate } = req.body || {};
    const u = req.user;
    const n = name !== undefined ? String(name).trim().slice(0, 80) : u.name;
    if (!n) return res.status(400).json({ error: 'Name cannot be empty' });
    const t = targetScore === undefined ? u.target_score : targetScore === null || targetScore === '' ? null : Number(targetScore);
    if (t !== null && (!Number.isFinite(t) || t < 0 || t > 1000)) return res.status(400).json({ error: 'Invalid target score' });
    const d = examDate === undefined ? u.exam_date : examDate || null;
    if (d && Number.isNaN(Date.parse(d))) return res.status(400).json({ error: 'Invalid exam date' });
    db.prepare('UPDATE users SET name=?, target_score=?, exam_date=? WHERE id=?').run(n, t, d, u.id);
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) });
  });

  // ---------- attempts: lifecycle ----------
  const loadAttempt = (id, userId) => {
    const a = db.prepare('SELECT * FROM attempts WHERE id=? AND user_id=?').get(id, userId);
    return a || null;
  };
  /** Advance segments whose time is over; finalise when the last one lapses. Mutates DB. */
  function expire(a) {
    if (a.status !== 'in_progress') return a;
    const m = mockOf(a);
    let changed = false;
    while (a.status === 'in_progress') {
      const end = a.segment_started_at + m.segments[a.segment_index].minutes * 60000 * SCALE;
      if (now() <= end + GRACE_MS) break;
      changed = true;
      if (a.segment_index + 1 >= m.segments.length) { finalise(a, m, end, true); break; }
      a.segment_index += 1; a.segment_started_at = end;
    }
    if (changed && a.status === 'in_progress') db.prepare('UPDATE attempts SET segment_index=?, segment_started_at=? WHERE id=?').run(a.segment_index, a.segment_started_at, a.id);
    return a;
  }
  function finalise(a, m, atMs, auto) {
    const submittedAt = Math.min(atMs ?? now(), now());
    const responses = JSON.parse(a.responses || '{}');
    const result = buildResult({
      attempt: { id: a.id, mockId: a.mock_id, mockName: m.meta.name, difficulty: m.meta.difficulty, startedAt: iso(a.started_at), submittedAt: iso(submittedAt), autoSubmitted: auto },
      questions: m.questions, responses, sectionsCfg: m.sectionsCfg || examConfig.sections,
    });
    db.prepare("UPDATE attempts SET status='submitted', submitted_at=?, auto_submitted=?, result=?, score=?, accuracy=? WHERE id=?").run(submittedAt, auto ? 1 : 0, JSON.stringify(result), result.summary.score, result.summary.accuracy, a.id);
    a.status = 'submitted'; a.submitted_at = submittedAt;
    try { features.onSubmitted(a, result); } catch (e) { recordError('referral', e.message); }
    personalBest({ db, notifier, cfg: reminderConfig(settings), attempt: a, result }).catch((e) => recordError('event', e.message));
  }
  const cleanResp = (r) => ({
    selected: Number.isInteger(r?.selected) && r.selected >= 0 && r.selected < examConfig.optionsPerQuestion ? r.selected : null,
    marked: !!r?.marked, visited: !!r?.visited, timeMs: Math.max(0, Math.min(Number(r?.timeMs) || 0, 4 * 3600 * 1000)),
  });
  /** merge client responses for the open segment only */
  function mergeResponses(a, m, incoming, lastQid) {
    if (!incoming || typeof incoming !== 'object') return;
    const open = new Set(segQuestions(m, a.segment_index).map((q) => q.id));
    const cur = JSON.parse(a.responses || '{}');
    for (const [qid, r] of Object.entries(incoming)) {
      if (!open.has(qid)) continue;
      const c = cleanResp(r);
      // never let a lower time overwrite a higher one (out-of-order saves)
      c.timeMs = Math.max(c.timeMs, cur[qid]?.timeMs || 0);
      cur[qid] = c;
    }
    a.responses = JSON.stringify(cur);
    if (lastQid && open.has(lastQid)) a.last_qid = lastQid;
    db.prepare('UPDATE attempts SET responses=?, last_qid=? WHERE id=?').run(a.responses, a.last_qid || null, a.id);
  }
  const cfgOut = (m) => Object.fromEntries(Object.entries(m.sectionsCfg || {}).map(([k, c]) => [k, { name: c.name, short: c.short, questions: c.questions, marksPerQuestion: c.marksPerQuestion, negativeMarks: c.negativeMarks, qualifying: !!c.qualifying, qualifyingMarks: c.qualifyingMarks ?? null }]));
  const publicQ = (q) => ({ id: q.id, section: q.section, index: q.index, text: q.text, options: q.options, passage: q.passage, passageId: q.passageId, table: q.table || null, figure: q.figure || null, optionFigures: q.optionFigures || null, image: q.image || null, optionImages: q.optionImages || null, marks: q.marks, negativeMarks: q.negativeMarks });
  function stateOf(a) {
    const m = mockOf(a);
    const end = a.segment_started_at + m.segments[a.segment_index].minutes * 60000 * SCALE;
    const responses = JSON.parse(a.responses || '{}');
    const open = segQuestions(m, a.segment_index);
    return {
      id: a.id, mockId: a.mock_id, mockName: m.meta.name, difficulty: m.meta.difficulty, segmentIndex: a.segment_index, ui: m.meta.ui || { style: 'ssc', calculator: false }, examId: m.meta.examId || null, sectionsCfg: cfgOut(m),
      segments: m.segments.map((s, i) => ({ id: s.id, sections: s.sections, minutes: s.minutes, state: i < a.segment_index ? 'locked' : i === a.segment_index ? 'open' : 'upcoming' })),
      segmentEndsAt: iso(end), serverNow: iso(now()),
      questions: open.map(publicQ),
      responses: Object.fromEntries(open.map((q) => [q.id, responses[q.id] || { selected: null, marked: false, visited: false, timeMs: 0 }])),
      lastQid: a.last_qid && open.some((q) => q.id === a.last_qid) ? a.last_qid : open[0]?.id,
    };
  }

  // Admin accounts are separate from student accounts: they only use /api/admin.
  api.use(['/mocks', '/attempts', '/stats', '/questions', '/practice', '/notebook', '/bookmarks', '/referral', '/batches', '/my', '/inbox', '/push', '/announcements', '/notifications', '/errors', '/fixes', '/share-links', '/support'], (req, res, next) => (['admin', 'editor', 'teacher'].includes(req.user?.role) ? res.status(403).json({ error: 'This account uses its own console, not the student area', code: 'ADMIN_ONLY' }) : next()));
  features.mount(api); mountSupportStudent({ api, db, now, notifier }); mountShare(api, { db, now }); features.mountTeacher(api); assign.mountTeacher(api); assign.mountStudent(api); mountTipsStudent(api, tips, { db, now, notifier }); mountTipsTeacher(api, tips, { db, getMock, publishedMocks: () => db.prepare("SELECT id, name FROM mocks WHERE status='published' AND id NOT IN ('practice','pool') ORDER BY number, created_at").all() }); features2.mount(api); features2.mountTeacher(api); v24.mountStudent(api); v24.mountTeacher(api);
  api.get('/mocks', (req, res) => {
    const rows = db.prepare('SELECT * FROM attempts WHERE user_id=? ORDER BY started_at DESC').all(req.user.id);
    for (const r of rows) if (r.status === 'in_progress' && mockOf(r)) expire(r);
    const out = [];
    const now_ = now();
    for (const row of db.prepare("SELECT * FROM mocks WHERE id!='practice' AND ((status='published' AND (available_from IS NULL OR available_from<=? OR ref_locked=1 OR live_until IS NOT NULL)) OR id IN (SELECT mock_id FROM attempts WHERE user_id=? AND status='in_progress')) ORDER BY number, created_at").all(now_, req.user.id)) {
      const m = getMock(row.id); if (!m) continue; const meta = m.meta;
      const access = features.accessOf(row, req.user.id, now_);
      const hasProg = rows.some((r) => r.mock_id === row.id && r.status === 'in_progress');
      if (access === 'hidden' && !hasProg) continue;
      const live = features.liveSummary(row, req.user.id, now_);
      const mine = rows.filter((r) => r.mock_id === meta.id);
      const prog = mine.find((r) => r.status === 'in_progress');
      const done = mine.filter((r) => r.status === 'submitted').map((r) => ({ r, res: readResult(r).summary }));
      const best = done.reduce((b, d) => (!b || d.res.score > b.score ? { score: d.res.score, percentage: d.res.percentage } : b), null);
      const lastD = done[0];
      const t = totals(m);
      out.push({
        id: meta.id, number: meta.number, name: meta.name, difficulty: meta.difficulty, description: meta.description, tags: meta.tags || [],
        totalQuestions: t.q, totalMarks: t.marks, totalMinutes: t.min,
        qualifying: m.segments.flatMap((x) => x.sections).filter((k) => isQual(k, m)).map((k) => ({ key: k, questions: m.questions.filter((q) => q.section === k).length, maxMarks: m.questions.filter((q) => q.section === k).reduce((a, q) => a + q.marks, 0), qualifyingMarks: m.sectionsCfg[k].qualifyingMarks })),
        sections: m.segments.flatMap((s) => s.sections).map((k) => ({ key: k, questions: m.questions.filter((q) => q.section === k).length })),
        status: prog ? 'in_progress' : done.length ? 'completed' : 'not_attempted',
        inProgressAttemptId: prog?.id || null, attempts: done.length, best,
        last: lastD ? { attemptId: lastD.r.id, score: lastD.res.score, percentage: lastD.res.percentage, submittedAt: iso(lastD.r.submitted_at) } : null,
        complete: m.complete, locked: access === 'locked' && !hasProg, upcoming: access === 'upcoming' && !hasProg,
        segments: m.segments.map((x) => ({ id: x.id, sections: x.sections, minutes: x.minutes })), cfg: cfgOut(m),
        examId: meta.examId, kind: meta.kind || 'mock', paperYear: meta.paperYear, paperLabel: meta.paperLabel, live,
      });
    }
    res.json({ mocks: out });
  });

  api.post('/mocks/:mockId/start', (req, res) => {
    const m = getMock(req.params.mockId);
    const row = db.prepare('SELECT * FROM mocks WHERE id=?').get(req.params.mockId);
    const avail = m && row && row.id !== 'practice' && (m.meta.status === 'published');
    if (!m || !avail) return res.status(404).json({ error: 'Mock not found or not available yet' });
    const acc = features.accessOf(row, req.user.id, now());
    const resuming = db.prepare("SELECT 1 FROM attempts WHERE user_id=? AND mock_id=? AND status='in_progress'").get(req.user.id, row.id);
    if (acc === 'hidden' && !resuming) return res.status(404).json({ error: 'Mock not found or not available yet' });
    if (acc === 'upcoming' && !resuming) return res.status(403).json({ error: 'This live mock has not opened yet.', code: 'NOT_OPEN' });
    if (acc === 'locked' && !resuming) return res.status(403).json({ error: 'Invite a friend to unlock this mock early, or wait for its release date.', code: 'LOCKED' });
    let a = db.prepare("SELECT * FROM attempts WHERE user_id=? AND mock_id=? AND status='in_progress'").get(req.user.id, m.meta.id);
    if (a) { expire(a); if (a.status === 'in_progress') return res.json({ attemptId: a.id, resumed: true }); }
    const id = crypto.randomUUID(); const t = now();
    const snapshot = JSON.stringify({ meta: m.meta, questions: m.questions, segments: m.segments, sectionsCfg: m.sectionsCfg, complete: m.complete });
    db.prepare("INSERT INTO attempts(id,user_id,mock_id,status,segment_index,segment_started_at,started_at,snapshot,ip,device) VALUES (?,?,?,'in_progress',0,?,?,?,?,?)").run(id, req.user.id, m.meta.id, t, t, snapshot, req.ip || null, /^[\w-]{8,64}$/.test(String(req.headers['x-device-id'] || '')) ? String(req.headers['x-device-id']) : null);
    res.json({ attemptId: id, resumed: false });
  });

  api.get('/attempts/:id', (req, res) => {
    const a = loadAttempt(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    expire(a);
    if (a.status !== 'in_progress') return res.json({ status: 'submitted' });
    res.json({ status: 'in_progress', attempt: stateOf(a) });
  });

  api.put('/attempts/:id/responses', (req, res) => {
    const a = loadAttempt(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    if (a.status !== 'in_progress') return res.status(409).json({ error: 'Attempt already submitted', code: 'SUBMITTED' });
    const m = mockOf(a);
    // late saves inside the grace window still count
    const end = a.segment_started_at + m.segments[a.segment_index].minutes * 60000 * SCALE;
    if (now() > end + GRACE_MS) { expire(a); return res.status(409).json({ error: 'This section has ended', code: 'SEGMENT_EXPIRED' }); }
    mergeResponses(a, m, req.body?.responses, req.body?.lastQid);
    res.json({ ok: true, serverNow: iso(now()) });
  });

  // The exam page reports how often the student left the test (counts only go up). Shown to admins under Integrity.
  api.post('/attempts/:id/integrity', (req, res) => {
    const a = db.prepare("SELECT id, integrity FROM attempts WHERE id=? AND user_id=? AND status='in_progress'").get(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    let cur = {}; try { cur = JSON.parse(a.integrity || '{}'); } catch { /* start fresh */ }
    const n = (v) => Math.max(0, Math.min(999, Math.floor(Number(v) || 0)));
    const next = { leaves: Math.max(n(cur.leaves), n(req.body?.leaves)), fsExits: Math.max(n(cur.fsExits), n(req.body?.fsExits)), lastAt: now() };
    db.prepare('UPDATE attempts SET integrity=? WHERE id=?').run(JSON.stringify(next), a.id);
    res.json({ ok: true });
  });
  api.post('/attempts/:id/segment/submit', (req, res) => {
    const a = loadAttempt(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    if (a.status !== 'in_progress') return res.json({ status: 'submitted' });
    const m = mockOf(a);
    const end = a.segment_started_at + m.segments[a.segment_index].minutes * 60000 * SCALE;
    if (now() <= end + GRACE_MS) mergeResponses(a, m, req.body?.responses, req.body?.lastQid);
    if (a.segment_index + 1 >= m.segments.length) { finalise(a, m, now(), now() > end + GRACE_MS); return res.json({ status: 'submitted' }); }
    a.segment_index += 1; a.segment_started_at = now();
    db.prepare('UPDATE attempts SET segment_index=?, segment_started_at=? WHERE id=?').run(a.segment_index, a.segment_started_at, a.id);
    expire(a);
    if (a.status !== 'in_progress') return res.json({ status: 'submitted' });
    res.json({ status: 'in_progress', attempt: stateOf(a) });
  });

  api.post('/attempts/:id/submit', (req, res) => {
    const a = loadAttempt(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    if (a.status === 'in_progress') {
      const m = mockOf(a);
      const end = a.segment_started_at + m.segments[a.segment_index].minutes * 60000 * SCALE;
      if (now() <= end + GRACE_MS) mergeResponses(a, m, req.body?.responses, req.body?.lastQid);
      finalise(a, m, now(), false);
    }
    res.json({ status: 'submitted' });
  });

  // ---------- results & history ----------
  const isPracticeStamina = (r) => { try { return staminaOf(r); } catch { return { available: false }; } };
  api.get('/attempts/:id/result', (req, res) => {
    const a = loadAttempt(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    expire(a);
    if (a.status !== 'submitted') return res.status(409).json({ error: 'Attempt not submitted yet' });
    const result = readResult(a);
    // How this attempt compares with the user's earlier work and with other MockDesk users (aggregate only, no names).
    const mine = db.prepare("SELECT id, mock_id, submitted_at, result FROM attempts WHERE user_id=? AND status='submitted' AND mock_id!='practice' AND submitted_at<? ORDER BY submitted_at DESC").all(req.user.id, a.submitted_at ?? Infinity);
    const brief = (r) => { const x = readResult(r).summary; return { attemptId: r.id, score: x.score, percentage: x.percentage, accuracy: x.accuracy, timeTakenSec: x.timeTakenSec }; };
    const isPractice = a.mock_id === 'practice';
    const prev = !isPractice && mine[0] ? { ...brief(mine[0]), mockName: mockName(mine[0].mock_id) } : null;
    const prevSame = isPractice ? null : mine.find((r) => r.mock_id === a.mock_id);
    const best = new Map();
    for (const r of db.prepare("SELECT user_id, result FROM attempts WHERE mock_id=? AND status='submitted'").all(a.mock_id)) { const sc = readResult(r).summary.score; if (!(best.get(r.user_id) >= sc)) best.set(r.user_id, sc); }
    const MIN_USERS = 10, scores = isPractice ? [] : [...best.values()], my = best.get(req.user.id) ?? result.summary.score;
    const community = isPractice ? { unlocked: false, practice: true, users: 0, needed: MIN_USERS } : scores.length >= MIN_USERS ? {
      unlocked: true, users: scores.length, rank: 1 + scores.filter((x) => x > my).length,
      percentile: Math.round((scores.filter((x) => x < my).length / scores.length) * 1000) / 10,
      avgScore: Math.round((scores.reduce((p, c) => p + c, 0) / scores.length) * 10) / 10, topScore: Math.max(...scores), yourBest: my,
    } : { unlocked: false, users: scores.length, needed: MIN_USERS };
    const plain = plainSummary(result, { prevSame: prevSame ? brief(prevSame) : null, prev, community, target: req.user.target_score });
    const mk = mockOf(a);
    const expected = {}; if (mk) for (const sg of mk.segments) { const n = mk.questions.filter((q) => sg.sections.includes(q.section)).length; for (const k of sg.sections) expected[k] = n ? Math.round((sg.minutes * 60) / n) : null; }
    res.json({ ...result, stamina: isPracticeStamina(result), segments: mk ? mk.segments.map((x) => ({ id: x.id, sections: x.sections, minutes: x.minutes })) : null, expected, teacherNotes: features2.notesFor(a.id), compare: { previous: prev, previousSameMock: prevSame ? brief(prevSame) : null }, community, plain, live: isPractice ? null : features.liveInfo(a), kind: isPractice ? 'practice' : 'mock', doubt: doubtGate(req.user.id, a.mock_id) });
  });
  // ---------- free doubt helper (one question at a time) ----------
  const lim = () => limitsOf(settings); // doubt and practice limits are set in Admin > Settings
  /** Whether this student may use the helper right now, and why not. */
  function doubtGate(userId, mockId) {
    if (!lim().doubtChat) return { available: false, reason: 'Doubt help is switched off.' };
    const m = db.prepare('SELECT doubt_chat FROM mocks WHERE id=?').get(mockId);
    if (m && m.doubt_chat === 0) return { available: false, reason: 'Doubt help is switched off for this mock while it is live.' };
    if (db.prepare("SELECT 1 FROM attempts WHERE user_id=? AND status='in_progress' AND started_at>?").get(userId, now() - 6 * 3600000)) return { available: false, reason: 'Doubt help is off while a test is running. Finish your test first.' };
    const t = now(); const h = db.prepare('SELECT COUNT(*) c, MIN(at) o FROM doubts WHERE user_id=? AND at>?').get(userId, t - 3600000); const d = db.prepare('SELECT COUNT(*) c FROM doubts WHERE user_id=? AND at>?').get(userId, t - 86400000).c;
    if (h.c >= lim().doubtPerHour) return { available: false, limited: true, reason: `You have used your ${lim().doubtPerHour} questions for this hour. Try again in ${Math.max(1, Math.ceil((h.o + 3600000 - t) / 60000))} minutes.` };
    if (d >= lim().doubtPerDay) return { available: false, limited: true, reason: `You have reached today's limit of ${lim().doubtPerDay} questions. Come back tomorrow.` };
    return { available: true, left: Math.min(lim().doubtPerHour - h.c, lim().doubtPerDay - d) };
  }
  api.post('/attempts/:id/doubt', (req, res) => {
    const a = loadAttempt(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    expire(a);
    if (a.status !== 'submitted') return res.status(409).json({ error: 'Doubt help opens after you submit this test.', code: 'CHAT_LOCKED' });
    const gate = doubtGate(req.user.id, a.mock_id);
    if (!gate.available) return res.status(gate.limited ? 429 : 423).json({ error: gate.reason, code: gate.limited ? 'CHAT_LIMIT' : 'CHAT_LOCKED' });
    const message = String(req.body?.message || '').trim().slice(0, 300);
    if (!message) return res.status(400).json({ error: 'Type a question first' });
    const q = readResult(a).questions.find((x) => x.id === req.body?.questionId);
    if (!q) return res.status(404).json({ error: 'Question not found in this attempt' });
    const out = answerDoubt(q, message);
    db.prepare('INSERT INTO doubts(user_id, attempt_id, question_id, intent, at) VALUES (?,?,?,?,?)').run(req.user.id, a.id, q.id, out.intent, now());
    res.json({ ...out, left: Math.max(0, (gate.left || 1) - 1) });
  });
  // Downloadable PDF of the result, analysis and solutions. ?scope=all includes every question (default: mistakes only).
  api.get('/attempts/:id/report.pdf', async (req, res) => {
    const a = loadAttempt(req.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: 'Attempt not found' });
    expire(a);
    if (a.status !== 'submitted') return res.status(409).json({ error: 'Attempt not submitted yet' });
    try {
      const { buildReportPdf } = await import('./lib/pdf.js');
      const result = readResult(a);
      const prevSame = db.prepare("SELECT id, result FROM attempts WHERE user_id=? AND mock_id=? AND status='submitted' AND submitted_at<? ORDER BY submitted_at DESC").get(req.user.id, a.mock_id, a.submitted_at ?? Infinity);
      const brief = (r) => { const x = readResult(r).summary; return { score: x.score, accuracy: x.accuracy, timeTakenSec: x.timeTakenSec }; };
      const doc = buildReportPdf({ brand: notifier.siteName(req.user.id), user: req.user, result, config: { sections: examConfig.sections, segments: examConfig.segments }, compare: { previousSameMock: prevSame ? brief(prevSame) : null }, community: null, scope: req.query.scope === 'all' ? 'all' : 'mistakes' });
      const safe = String(result.attempt.mockName).replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${notifier.siteName().replace(/[^\w]+/g, '-')}-${safe}-${req.query.scope === 'all' ? 'full-solutions' : 'report'}.pdf"`);
      doc.pipe(res); doc.end();
    } catch (e) { console.error('PDF failed', e); recordError('pdf', e.message); if (!res.headersSent) res.status(500).json({ error: 'Could not create the PDF' }); }
  });
  api.get('/attempts', (req, res) => {
    const rows = db.prepare('SELECT * FROM attempts WHERE user_id=? ORDER BY started_at DESC').all(req.user.id);
    res.json({
      attempts: rows.map((r) => {
        if (r.status === 'in_progress' && mockOf(r)) expire(r);
        const meta = r.mock_id === 'practice' ? { name: (() => { try { return JSON.parse(r.snapshot).meta.name; } catch { return 'Practice set'; } })(), difficulty: 'moderate' } : db.prepare('SELECT name, difficulty FROM mocks WHERE id=?').get(r.mock_id);
        const base = { kind: r.mock_id === 'practice' ? 'practice' : 'mock', id: r.id, mockId: r.mock_id, mockName: meta?.name || r.mock_id, difficulty: meta?.difficulty, status: r.status, startedAt: iso(r.started_at), submittedAt: r.submitted_at ? iso(r.submitted_at) : null };
        if (r.status !== 'submitted') return { ...base, score: null, maxMarks: null, percentage: null, accuracy: null, timeTakenSec: null, sections: [] };
        const s = readResult(r);
        return { ...base, score: s.summary.score, maxMarks: s.summary.maxMarks, percentage: s.summary.percentage, accuracy: s.summary.accuracy, qualified: s.summary.qualified, timeTakenSec: s.summary.timeTakenSec, sections: s.sections.map((x) => ({ key: x.key, score: x.score, maxMarks: x.maxMarks, accuracy: x.accuracy, attempted: x.attempted })) };
      }),
    });
  });
  api.get('/stats', (req, res) => {
    const rows = db.prepare("SELECT * FROM attempts WHERE user_id=? AND status='submitted' AND mock_id!='practice' ORDER BY submitted_at ASC").all(req.user.id);
    const results = rows.map((r) => ({ r, res: readResult(r) }));
    const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : 0);
    const secAgg = {}; const topicAgg = {};
    for (const { res: x } of results) {
      for (const s of x.sections) { const a = (secAgg[s.key] ||= { p: [], acc: [] }); a.p.push(s.maxMarks ? (s.score / s.maxMarks) * 100 : 0); if (s.attempted) a.acc.push(s.accuracy); }
      for (const t of x.topics) { const a = (topicAgg[t.topic + '|' + t.section] ||= { topic: t.topic, section: t.section, total: 0, correct: 0 }); a.total += t.total; a.correct += t.correct; }
    }
    const qualAgg = results.flatMap(({ res: x }) => x.qualifying || []);
    const qualifying = qualAgg.length ? {
      attempts: qualAgg.length, passed: qualAgg.filter((x) => x.qualified).length,
      avgMarks: avg(qualAgg.map((x) => x.score)), bestMarks: Math.max(...qualAgg.map((x) => x.score)),
      maxMarks: qualAgg[0].maxMarks, qualifyingMarks: qualAgg[0].qualifyingMarks,
      trend: results.filter(({ res: x }) => x.qualifying?.length).map(({ res: x }) => ({ mockName: x.attempt.mockName, score: x.qualifying[0].score, qualified: x.qualifying[0].qualified })),
    } : null;
    const sections = Object.keys(secAgg).map((k) => ({ key: k, name: sectionDef(k)?.name || k, short: sectionDef(k)?.short || k, avgPercentage: avg(secAgg[k].p), avgAccuracy: avg(secAgg[k].acc), attempts: secAgg[k].p.length }));
    const ranked = [...sections].sort((a, b) => b.avgPercentage - a.avgPercentage);
    const weakTopics = Object.values(topicAgg).filter((t) => t.total >= 2).map((t) => ({ ...t, accuracy: Math.round((t.correct / t.total) * 1000) / 10 })).sort((a, b) => a.accuracy - b.accuracy).slice(0, 8);
    res.json({
      attempted: db.prepare("SELECT COUNT(*) c FROM attempts WHERE user_id=? AND mock_id!='practice'").get(req.user.id).c, completed: results.length,
      bestScore: results.length ? Math.max(...results.map((x) => x.res.summary.score)) : null,
      avgPercentage: avg(results.map((x) => x.res.summary.percentage)), avgAccuracy: avg(results.map((x) => x.res.summary.accuracy)),
      trend: results.map(({ r, res: x }) => ({ attemptId: r.id, mockName: x.attempt.mockName, submittedAt: x.attempt.submittedAt, score: x.summary.score, maxMarks: x.summary.maxMarks, percentage: x.summary.percentage, accuracy: x.summary.accuracy })),
      activity: db.prepare('SELECT started_at FROM attempts WHERE user_id=? AND started_at>=?').all(req.user.id, now() - 100 * 86400000).map((x) => x.started_at),
      sections, qualifying, strongest: ranked.length > 1 ? ranked[0].key : null, weakest: ranked.length > 1 ? ranked.at(-1).key : null, weakTopics,
    });
  });

  // ---------- student-facing extras: announcements and "report a question" ----------
  api.post('/questions/:id/report', (req, res) => {
    const q = db.prepare('SELECT id, mock_id FROM questions WHERE id=?').get(req.params.id);
    const own = db.prepare('SELECT 1 FROM attempts WHERE user_id=? AND status=? AND mock_id=?').get(req.user.id, 'submitted', q?.mock_id);
    if (!q || !own) return res.status(404).json({ error: 'Question not found' });
    const reason = ['wrong_answer', 'unclear', 'typo', 'other'].includes(req.body?.reason) ? req.body.reason : 'other';
    const note = String(req.body?.note || '').trim().slice(0, 600);
    if (db.prepare("SELECT 1 FROM reports WHERE question_id=? AND user_id=? AND status='open'").get(q.id, req.user.id)) return res.json({ ok: true, already: true });
    db.prepare('INSERT INTO reports(question_id,mock_id,user_id,reason,note,created_at) VALUES (?,?,?,?,?,?)').run(q.id, q.mock_id, req.user.id, reason, note, now());
    res.status(201).json({ ok: true });
  });

  // ---------- admin ----------
  jobs.reg('reminders', 'Reminders, digests and event alerts', 'every 10 min', () => runRem());
  jobs.reg('broadcasts', 'Scheduled broadcasts', 'every 10 min', () => broadcastDue({ db, notifier, now }));
  jobs.reg('campaigns', 'Message campaigns', 'every 10 min', () => runCampaigns({ db, notifier, now }));
  jobs.reg('backup', 'Database backup', 'every 10 min (runs when due)', () => { const b = runBackup({ db, now, settings }); return b ? `Saved ${b.name}` : 'Not due yet'; });
  jobs.reg('assignments', 'Assignment reminders', 'every 10 min', async () => `Sent ${await assign.run()} reminder(s)`);
  jobs.reg('cleanup', 'Tidy expired sign-ins and codes', 'every 10 min', () => { const t = now(); db.prepare('DELETE FROM sessions WHERE expires_at<?').run(t); db.prepare("DELETE FROM otps WHERE expires_at<? AND expires_at>0").run(t - 86400000); db.prepare('DELETE FROM login_log WHERE at<?').run(t - 90 * 86400000); });
  api.use('/admin', (req, res, next) => (['admin', 'editor'].includes(req.user.role) ? next() : res.status(403).json({ error: 'Admin access only' })), adminRouter({ institutes, ltKey, ltRouter, abuse, v24, tips, assign, exitFn, drafter, db, now, invalidate, getMock, readResult, hashPw, iso, settings, notifier, features, features2, exams, runReminders: runRem, mailer, jobs, metrics, controls, creds, live, otpSender, whatsapp }));

  api.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', api);
  app.use('/api', (err, req, res, next) => { console.error(err); recordError('server', `${req.method} ${req.path}: ${err?.message || err}`); res.status(500).json({ error: 'Server error' }); }); // eslint-disable-line

  app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', setHeaders: (r) => { r.setHeader('X-Content-Type-Options', 'nosniff'); r.setHeader('Content-Security-Policy', "default-src 'none'"); } }));
  const dist = path.join(ROOT, 'dist');
  if (serveClient && fs.existsSync(dist)) {
    // Files in /assets have a hash in their name, so browsers may keep them for a year. index.html and the service worker must stay fresh.
    app.use(express.static(dist, { setHeaders: (r, f) => { if (/[\\/]assets[\\/]/.test(f)) r.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); else if (/(index\.html|sw\.js)$/.test(f)) r.setHeader('Cache-Control', 'no-cache'); } }));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  return app;
}
