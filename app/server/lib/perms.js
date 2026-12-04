// Fine-grained staff access. Admins can do everything. A staff member (role "editor") always has the content tools and can be given more.
export const PERMS = {
  content: 'Mocks, questions, imports and reported questions',
  students: 'See students, attempts, integrity, cohorts, analytics and leaderboards',
  messages: 'Send messages, announcements and notification settings',
  accounts: 'Add students in bulk and manage batches',
  data: 'Download CSV exports',
  support: 'Answer student questions in the support inbox',
  contacts: 'See full email addresses and mobile numbers',
};
export const PRESETS = [
  { key: 'content', label: 'Content editor', perms: ['content'] },
  { key: 'analyst', label: 'Analyst', perms: ['content', 'students', 'data'] },
  { key: 'support', label: 'Support', perms: ['content', 'students', 'contacts', 'accounts', 'messages', 'support'] },
];
export const cleanPerms = (list) => ['content', ...new Set((Array.isArray(list) ? list : []).filter((p) => p in PERMS && p !== 'content'))];
export function permsOf(user) {
  if (!user) return [];
  if (user.role === 'admin') return Object.keys(PERMS);
  if (user.role !== 'editor') return [];
  let p = []; try { p = JSON.parse(user.perms || '[]'); } catch { /* default */ }
  return cleanPerms(p);
}
const CONTENT = /^\/(meta|upload|search|coverage|import\/parse)$|^\/(mocks|questions|reports|alerts|drafts|duplicates|quality|tips|help)(\/|$)/;
/** Which permission a request needs: one of PERMS, or 'admin' (admins only). */
export function needFor(method, path) {
  const get = method === 'GET' || method === 'HEAD';
  if (/^\/mocks\/[^/]+\/leaderboard$/.test(path)) return 'students';
  if (path === '/context' || path === '/side') return 'content';
  if (CONTENT.test(path)) return 'content';
  if (/^\/(users\.csv|attempts\.csv|export)(\/|$)/.test(path)) return 'data';
  if (/^\/(announcements|messages|notifications)(\/|$)/.test(path) || (method === 'POST' && path === '/cohorts/nudge')) return 'messages';
  if (/^\/tickets(\/|$)/.test(path)) return 'support';
  if (/^\/students\/import(\/|$)/.test(path)) return 'accounts';
  if (get && /^\/calendar$/.test(path)) return 'content';
  if (/^\/batch-health(\/|$)/.test(path)) return get ? 'students' : 'messages';
  if (/^\/desk(\/|$)/.test(path)) return 'support';
  if (/^\/certificates(\/|$)/.test(path)) return get ? 'students' : 'admin';
  if (/^\/mock-reminders(\/|$)/.test(path)) return get ? 'content' : 'messages';
  if (/^\/batches(\/|$)/.test(path)) return get ? 'students' : 'accounts';
  if (/^\/integrity\/[^/]+$/.test(path) && method === 'PATCH') return 'students';
  if (get && /^\/(overview|users|attempts|live|integrity|cohorts|analytics|referrals)(\/[^/]+)?$/.test(path)) return 'students';
  return 'admin';
}
export const maskEmail = (v) => { const s = String(v ?? ''); const i = s.indexOf('@'); return i < 1 ? s : `${s[0]}***${s.slice(i)}`; };
export const maskPhone = (v) => { const s = String(v ?? ''); return s.length > 4 ? `${'*'.repeat(s.length - 4)}${s.slice(-4)}` : s; };
export const maskContact = (v) => (String(v ?? '').includes('@') ? maskEmail(v) : maskPhone(v));
/** Replace email, phone and contact values anywhere in a JSON payload. */
export function maskDeep(x) {
  if (Array.isArray(x)) return x.map(maskDeep);
  if (x && typeof x === 'object') { const o = {}; for (const [k, v] of Object.entries(x)) o[k] = typeof v === 'string' && v ? (k === 'email' ? maskEmail(v) : k === 'phone' ? maskPhone(v) : k === 'contact' ? maskContact(v) : v) : maskDeep(v); return o; }
  return x;
}

// Custom roles: named sets of permissions an admin builds (for example "Finance" or "Content reviewer") and gives to staff.
export const MAX_ROLES = 20;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'role';
/** Clean a list of roles from the admin screen. Keys of existing roles are kept so staff stay attached to them. */
export function cleanRoles(list, builtIn = PRESETS.map((p) => p.label)) {
  const out = []; const used = new Set(); const names = new Set(builtIn.map((n) => n.toLowerCase()));
  for (const r of (Array.isArray(list) ? list : []).slice(0, MAX_ROLES)) {
    const label = String(r?.label ?? '').trim().slice(0, 40); if (!label) throw new Error('Give every role a name.');
    if (names.has(label.toLowerCase())) throw new Error(`There is already a role called "${label}". Choose another name.`);
    names.add(label.toLowerCase());
    let key = /^r_[a-z0-9-]{1,30}$/.test(r?.key || '') ? r.key : `r_${slug(label)}`; let n = 2; const base = key; while (used.has(key)) key = `${base}-${n++}`; used.add(key);
    out.push({ key, label, note: String(r?.note ?? '').trim().slice(0, 140), perms: cleanPerms(r?.perms), custom: true });
  }
  return out;
}
