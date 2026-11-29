// Institutes: several coaching brands on one install. Each has its own students, staff, batches, announcements, branding and web address.
// The question bank and mocks are shared; a mock can be limited to chosen institutes.
import { siteOf, cleanTheme } from './site.js';

export const MAIN = 1;
const BRAND_KEYS = ['name', 'tagline', 'heroTitle', 'heroText', 'supportEmail', 'supportPhone', 'footerText', 'accent', 'logoUrl'];
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const cleanSlug = (s) => String(s ?? '').toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
export const cleanHost = (s) => String(s ?? '').toLowerCase().trim().replace(/^https?:\/\//, '').replace(/[\/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '');

/** The parts of the look an institute changes. Anything left empty follows the main site. */
export function cleanBrand(b = {}) {
  const o = {}; for (const k of BRAND_KEYS) { const v = str(b[k], k === 'heroText' ? 300 : k === 'heroTitle' ? 160 : 200); if (v) o[k] = v; }
  if (o.accent && (!/^#[0-9a-f]{6}$/i.test(o.accent) || lum(o.accent) > 0.4)) throw new Error('The brand colour must be a dark colour like #1e3a8a');
  if (o.accent) o.accent = o.accent.toLowerCase();
  if (o.logoUrl && !/^\/uploads\/[\w.-]+\.(png|jpe?g|webp|gif)$/i.test(o.logoUrl)) throw new Error('The logo must be an image uploaded here');
  if (o.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.supportEmail)) throw new Error('The support email looks wrong');
  if (b.theme && typeof b.theme === 'object') o.theme = cleanTheme(b.theme);
  return o;
}

export function makeInstitutes({ db, settings }) {
  const parse = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const out = (r) => (r ? { id: r.id, slug: r.slug, name: r.name, domain: r.domain || '', brand: parse(r.brand), active: r.active !== 0, createdAt: r.created_at } : null);
  const list = () => db.prepare('SELECT * FROM institutes ORDER BY id').all().map(out);
  const byId = (id) => out(db.prepare('SELECT * FROM institutes WHERE id=?').get(Number(id)));
  const bySlug = (s) => out(db.prepare('SELECT * FROM institutes WHERE slug=?').get(cleanSlug(s)));
  const byHost = (h) => { const host = cleanHost(h); return host ? out(db.prepare("SELECT * FROM institutes WHERE domain=? AND domain!=''").get(host)) : null; };
  /** Which institute a request is for: its web address first, then a slug the app sends, then the main one. */
  const resolve = (req) => { const hit = byHost(req.headers?.['x-forwarded-host'] || req.headers?.host) || (req.headers?.['x-institute'] ? bySlug(String(req.headers['x-institute'])) : null) || (req.query?.i ? bySlug(String(req.query.i)) : null); return hit && hit.active ? hit : byId(MAIN); };
  /** The public site settings for an institute: the main site with the institute's own name, colours, logo and text on top. */
  const siteFor = (inst, env) => { const base = siteOf(settings, env); if (!inst || inst.id === MAIN) return { ...base, institute: inst ? { id: inst.id, slug: inst.slug } : null }; const b = inst.brand || {}; const o = {}; for (const k of BRAND_KEYS) if (b[k]) o[k] = b[k]; return { ...base, ...o, name: b.name || inst.name || base.name, theme: b.theme || base.theme, institute: { id: inst.id, slug: inst.slug } }; };
  const nameOf = (id) => { const i = byId(id ?? MAIN); return i && i.id !== MAIN ? (i.brand?.name || i.name) : siteOf(settings).name; };
  const counts = () => Object.fromEntries(db.prepare("SELECT COALESCE(institute_id,1) i, SUM(CASE WHEN COALESCE(role,'student')='student' THEN 1 ELSE 0 END) students, SUM(CASE WHEN role IN ('admin','editor','teacher') THEN 1 ELSE 0 END) staff FROM users GROUP BY 1").all().map((x) => [x.i, { students: x.students || 0, staff: x.staff || 0 }]));
  return { list, byId, bySlug, byHost, resolve, siteFor, nameOf, counts, out };
}
