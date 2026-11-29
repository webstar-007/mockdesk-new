// The wording of the messages students get. Admins can change the text; {placeholders} are filled in when a message is sent.
// A message with no change keeps the built-in text, so nothing needs setting up.
export const WORDING = {
  inactive: { label: 'Practice reminder', when: 'A student has not practised for a few days', vars: { days: ['How many days', '5'] }, title: 'It has been {days} days since you practised', body: 'A short practice set on your weak topics keeps you in rhythm. It takes about 20 minutes.' },
  welcome: { label: 'First mock nudge', when: 'A new student has not taken a mock yet', vars: { name: ['First name', 'Asha'] }, title: 'Ready for your first mock?', body: 'One full paper shows you exactly which topics to fix. Pick one when you have a quiet stretch of time.' },
  streak: { label: 'Streak about to end', when: 'Evening of a day the student has not practised yet', vars: { days: ['Streak length', '6'] }, title: 'Your {days}-day practice streak ends tonight', body: 'A short practice set keeps it going. Ten questions take about five minutes.' },
  mockSoon: { label: 'Mock opens soon', when: 'Before a scheduled mock opens', vars: { mock: ['Mock name', 'Mock 3'], date: ['Day', 'tomorrow'], time: ['Time', '10:00 AM'] }, title: '{mock} opens {date} at {time}', body: 'Be ready ten minutes early with a charged phone and a steady connection.' },
  liveClosing: { label: 'Live mock closing', when: 'Before a live mock window closes', vars: { mock: ['Mock name', 'Mock 3'], date: ['Day', 'today'], time: ['Time', '9:00 PM'] }, title: '{mock} closes {date} at {time}', body: 'Take it any time before then. Ranks come out when the window closes.' },
  unfinished: { label: 'Unfinished test', when: 'A test is still running with time left', vars: { mock: ['Mock name', 'Mock 3'], minutes: ['Minutes left', '12'] }, title: '{mock}: about {minutes} min left in this section', body: 'Your timer is still running. Open the test to carry on from where you stopped.' },
  daily: { label: 'Daily brief (title and greeting)', when: 'Every morning, if the daily brief is on', vars: { site: ['Site name', 'MockDesk'], name: ['First name', 'Asha'] }, title: 'Your {site} brief for today', body: 'Good morning, {name}.' },
};
const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
export const wordingOverrides = (settings) => { const w = settings?.get?.('wording', {}) || {}; return w && typeof w === 'object' ? w : {}; };
/** The title and body for a message, with the admin's wording if there is any. */
export function say(settings, key, vars = {}) {
  const d = WORDING[key]; const o = wordingOverrides(settings)[key] || {};
  return { title: fill(o.title || d.title, vars), body: fill(o.body || d.body, vars) };
}
/** Clean what the admin sent. Only known messages and known placeholders are accepted. */
export function cleanWording(b = {}) {
  const out = {};
  for (const [k, d] of Object.entries(WORDING)) {
    const v = b[k]; if (!v) continue; const title = String(v.title ?? '').trim().slice(0, 160); const body = String(v.body ?? '').trim().slice(0, 600);
    for (const t of [title, body]) for (const m of t.matchAll(/\{(\w+)\}/g)) if (!(m[1] in d.vars)) throw new Error(`"{${m[1]}}" is not available in "${d.label}". You can use: ${Object.keys(d.vars).map((x) => `{${x}}`).join(', ') || 'no placeholders'}.`);
    const o = {}; if (title && title !== d.title) o.title = title; if (body && body !== d.body) o.body = body; if (o.title || o.body) out[k] = o;
  }
  return out;
}
export const samples = (key) => Object.fromEntries(Object.entries(WORDING[key].vars).map(([k, [, s]]) => [k, s]));
