import { say, wordingOverrides } from './wording.js';
// Weekly digest: one summary per student instead of many small nudges. Sent once, on the day and hour the admin chooses.
import { prefsOf } from './notify.js';
import { dayKey, dateLabel, localHour, localWeekday, streakOf } from './reminders.js';
const DAY = 86400000;
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const pctOf = (x) => { const v = Number(x?.summary?.percentage); return Number.isFinite(v) ? v : null; };
const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);

/** The numbers and the message for one student, or null when they did nothing this week. */
export function buildDigest(db, uid, t, brand = 'MockDesk') {
  const rows = db.prepare("SELECT mock_id, result, submitted_at FROM attempts WHERE user_id=? AND status='submitted' AND submitted_at>? AND result IS NOT NULL").all(uid, t - 14 * DAY);
  const mine = rows.filter((r) => r.submitted_at > t - 7 * DAY); if (!mine.length) return null;
  const tests = mine.filter((r) => r.mock_id !== 'practice'); const practice = mine.length - tests.length;
  const cur = avg(tests.map((r) => pctOf(parse(r.result))).filter((v) => v != null));
  const prev = avg(rows.filter((r) => r.submitted_at <= t - 7 * DAY && r.mock_id !== 'practice').map((r) => pctOf(parse(r.result))).filter((v) => v != null));
  const topics = new Map();
  for (const r of mine) for (const x of parse(r.result)?.topics || []) { if (x.qualifying) continue; const k = `${x.section}:${x.topic}`; const o = topics.get(k) || { topic: x.topic, total: 0, correct: 0 }; o.total += x.total || 0; o.correct += x.correct || 0; topics.set(k, o); }
  const ranked = [...topics.values()].filter((x) => x.total >= 3).map((x) => ({ ...x, pct: Math.round((x.correct / x.total) * 100) })).sort((a, b) => a.pct - b.pct);
  const weak = ranked.length > 1 ? ranked[0] : null; const strong = ranked.length > 1 ? ranked.at(-1) : null;
  const done = new Set(db.prepare("SELECT DISTINCT mock_id FROM attempts WHERE user_id=? AND status='submitted'").all(uid).map((x) => x.mock_id));
  const next = db.prepare("SELECT id, name FROM mocks WHERE status='published' AND id NOT IN ('pool','practice') AND COALESCE(ref_locked,0)=0 AND (available_from IS NULL OR available_from<=?) AND (live_until IS NULL OR live_until>?) ORDER BY number").all(t, t).find((m) => !done.has(m.id));
  const days = new Set(db.prepare('SELECT started_at s FROM attempts WHERE user_id=? AND started_at>?').all(uid, t - 45 * DAY).map((x) => dayKey(x.s))); const streak = streakOf(days, t);
  const lines = [];
  lines.push(`Finished this week: ${tests.length} mock${tests.length === 1 ? '' : 's'}${practice ? ` and ${practice} practice set${practice === 1 ? '' : 's'}` : ''}.`);
  if (cur != null) lines.push(`Average score: ${cur}%${prev != null ? (cur > prev ? ` (up ${cur - prev} points on the week before)` : cur < prev ? ` (down ${prev - cur} points on the week before)` : ' (same as the week before)') : ''}.`);
  if (strong) lines.push(`Strongest topic: ${strong.topic} (${strong.pct}%).`);
  if (weak) lines.push(`Needs work: ${weak.topic} (${weak.pct}%).`);
  if (streak >= 2) lines.push(`Practice streak: ${streak} days.`);
  if (next) lines.push(`Next up: ${next.name}.`);
  return { title: `Your week on ${brand}${cur != null ? `: ${cur}% average` : ''}`, body: lines.join('\n'), stats: { tests: tests.length, practice, avg: cur, prevAvg: prev, weak: weak?.topic || null, strong: strong?.topic || null, streak } };
}

const students = "COALESCE(u.role,'student')='student' AND COALESCE(u.status,'active')='active'";
export function digestRunner({ db, notifier }) {
  return async ({ cfg, t, dryRun, channels }) => {
    const d = cfg.digest; if (!d?.enabled || localWeekday(t) !== d.weekday || localHour(t) < d.hour) return null;
    const ref = `digest:${dayKey(t)}`; const have = new Set(db.prepare('SELECT user_id FROM notifications WHERE ref=?').all(ref).map((x) => x.user_id));
    const ids = db.prepare(`SELECT u.id, u.notify_prefs FROM users u WHERE ${students} AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id=u.id AND a.submitted_at>?) LIMIT 20000`).all(t - 7 * DAY).filter((u) => !have.has(u.id) && prefsOf(u).digest !== false);
    const rule = { eligible: ids.length, sent: 0 }; if (dryRun) return { digest: rule };
    await notifier.pool(ids, 8, async (u) => { const m = buildDigest(db, u.id, t, notifier.siteName(u.id)); if (!m) { rule.eligible--; return; } const r = await notifier.notify(u.id, { kind: 'digest', ref, title: m.title, body: m.body, link: '/', channels }); if (!r.duplicate && !r.skipped) rule.sent++; });
    return { digest: rule };
  };
}

// ---- Daily brief: one short morning message with the streak, one weak topic, what is due and one exam tip ----
export const TIPS = [
  'In Tier-II, do the sections you are strongest in first and come back to the rest. Do not get stuck on one question.',
  'Maths: check the options before you solve. Many answers can be reached by estimating.',
  'Read the last line of a reasoning question first. It tells you what to look for.',
  'Learn squares up to 30 and cubes up to 15. You will save a minute on many questions.',
  'In English, read the full sentence before you pick an option. The error is often in the last part.',
  'Negative marks are real. If you can remove two options, guessing is worth it. If you cannot, skip.',
  'After every mock, spend as long on the review as on the test itself. That is where the marks come from.',
  'Write your wrong answers in one notebook with the reason: concept, speed, or silly mistake.',
  'Percentages: learn the fraction table (1/7 = 14.28%, 1/9 = 11.11%). It makes many questions mental.',
  'Time and work: think in units of work per day, not in fractions. It is faster.',
  'Do one timed section every day. Speed is built by short, regular practice.',
  'For vocabulary, learn ten words a day and use each in your own sentence.',
  'In data interpretation, do not calculate every number. Compare the options first.',
  'Sleep matters more than a late-night extra hour. A rested mind works faster in the exam.',
  'Read the question twice when numbers are close. Many errors come from misreading.',
  'Geometry: draw the figure even when one is given. It helps you see the missing angle.',
  'Cloze test: read the whole passage once, then fill the easy blanks first.',
  'Statistics: know mean, median and mode shortcuts. They are quick marks.',
  'Do not change an answer unless you are sure. Your first instinct is right more often than not.',
  'Revise formulas in the morning when your mind is fresh, and practise in the evening.',
  'Para-jumbles: find the opening sentence first. It usually does not depend on any other.',
  'Keep a running count of time per question. About 40 seconds is the target in most sections.',
  'Compound interest: the difference from simple interest for two years is P × (r/100)². Remember it.',
  'Use elimination in vocabulary questions. Remove clearly wrong words before you think about meaning.',
  'Take a full mock on the same day and time as your exam. Your body gets used to it.',
  'Trigonometry: learn the standard values once, then practise the identities in short sets.',
  'Do not leave comprehension for the end. It is the safest scoring section if you read calmly.',
  'Mistakes you repeat are worth more than new topics. Fix them first.',
  'Keep one day a week for revision only. No new topics.',
  'Before the exam, check your admit card, ID and centre route a day early.',
];
export const tipOf = (t) => TIPS[Math.floor(t / DAY) % TIPS.length];

/** One student's morning brief. */
export function buildDaily(db, uid, t, brand = 'MockDesk', settings = null) {
  const first = String(db.prepare('SELECT name FROM users WHERE id=?').get(uid)?.name || '').trim().split(/\s+/)[0];
  const days = new Set(db.prepare('SELECT started_at s FROM attempts WHERE user_id=? AND started_at>?').all(uid, t - 45 * DAY).map((x) => dayKey(x.s)));
  const streak = streakOf(days, t); const today = days.has(dayKey(t));
  const rows = db.prepare("SELECT result FROM attempts WHERE user_id=? AND status='submitted' AND submitted_at>? AND result IS NOT NULL").all(uid, t - 14 * DAY);
  const topics = new Map();
  for (const r of rows) for (const x of parse(r.result)?.topics || []) { if (x.qualifying) continue; const k = `${x.section}:${x.topic}`; const o = topics.get(k) || { topic: x.topic, total: 0, correct: 0 }; o.total += x.total || 0; o.correct += x.correct || 0; topics.set(k, o); }
  const ranked = [...topics.values()].filter((x) => x.total >= 3).map((x) => ({ ...x, pct: Math.round((x.correct / x.total) * 100) })).sort((a, b) => a.pct - b.pct);
  const weak = ranked.length > 1 && ranked[0].pct < 70 ? ranked[0] : null;
  let due = null;
  try { due = db.prepare("SELECT a.title, a.due_at FROM assignments a JOIN batch_members bm ON bm.batch_id=a.batch_id WHERE bm.user_id=? AND COALESCE(a.archived,0)=0 AND a.due_at>? AND a.due_at<=? ORDER BY a.due_at LIMIT 1").get(uid, t, t + 2 * DAY) || null; } catch { due = null; }
  const w = say(settings, 'daily', { site: brand, name: first || 'there' }); const custom = !!wordingOverrides(settings).daily?.body;
  const lines = [first || custom ? w.body : 'Good morning.'];
  if (streak >= 2) lines.push(today ? `Your ${streak}-day streak is safe today.` : `You are on a ${streak}-day streak. Practise today to make it ${streak + 1}.`);
  else lines.push('A short practice set today starts a new streak.');
  if (weak) lines.push(`Today's focus: ${weak.topic}. You got ${weak.pct}% in the last two weeks.`);
  if (due) lines.push(`Due soon: ${due.title}, ${dateLabel(due.due_at, t)}.`);
  lines.push(`Tip: ${tipOf(t)}`);
  return { title: w.title, body: lines.join('\n'), stats: { streak, weak: weak?.topic || null, due: due?.title || null } };
}

export function dailyRunner({ db, notifier, settings = null }) {
  return async ({ cfg, t, dryRun, channels }) => {
    const d = cfg.daily; if (!d?.enabled) return null;
    const h = localHour(t); if (h < d.hour || h >= d.hour + 4) return null;
    const ref = `daily:${dayKey(t)}`; const have = new Set(db.prepare('SELECT user_id FROM notifications WHERE ref=?').all(ref).map((x) => x.user_id));
    const ids = db.prepare(`SELECT u.id, u.notify_prefs FROM users u WHERE ${students} AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id=u.id AND a.started_at>?) LIMIT 20000`).all(t - 30 * DAY).filter((u) => !have.has(u.id) && prefsOf(u).digest !== false);
    const rule = { eligible: ids.length, sent: 0 }; if (dryRun) return { daily: rule };
    const ch = { ...channels, whatsapp: !!(channels?.whatsapp && d.whatsapp), email: !!(channels?.email && d.email) };
    await notifier.pool(ids, 8, async (u) => { const m = buildDaily(db, u.id, t, notifier.siteName(u.id), settings); const r = await notifier.notify(u.id, { kind: 'daily', ref, title: m.title, body: m.body, link: '/', channels: ch, capped: false }); if (!r.duplicate && !r.skipped) rule.sent++; });
    return { daily: rule };
  };
}
