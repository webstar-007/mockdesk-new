import { useEffect, useState } from 'react';
import { api } from './api.js';

// The site name, tagline and contact come from Admin > Settings. These values show until they arrive.
export const SITE_FALLBACK = { theme: { radius: 'soft', font: 'system', scale: 'normal', mode: 'auto', examLook: 'clean' }, name: 'MockDesk', tagline: 'Online mock tests for government exams', heroTitle: '', heroText: '', supportEmail: '', supportPhone: '', disclaimer: '', faq: [], logoUrl: '', accent: '', footerText: '' };
let cache = null; let pending = null; const listeners = new Set();
function load() {
  if (!pending) pending = api.get('/public/site').then((s) => { cache = { ...SITE_FALLBACK, ...s }; listeners.forEach((f) => f(cache)); }).catch(() => { pending = null; });
  return pending;
}
if (typeof window !== 'undefined') window.addEventListener('md-maint', (e) => { cache = { ...(cache || SITE_FALLBACK), maintenance: 'hard', maintenanceMessage: e.detail || '' }; listeners.forEach((f) => f(cache)); });
export const refreshSite = () => { cache = null; pending = null; return load(); };
export const THEME_VARS = {
  radius: { sharp: '4px', soft: '', round: '18px' },
  font: { system: '', serif: 'Georgia,"Times New Roman","Noto Serif",serif', rounded: 'ui-rounded,"SF Pro Rounded","Nunito","Segoe UI",system-ui,sans-serif', mono: 'ui-monospace,"SF Mono","Cascadia Mono",Menlo,Consolas,monospace' },
  scale: { normal: '', large: '1.125' },
};
/** Apply the admin's look (corners, font, text size, and the starting light/dark choice for people who have not picked one). */
export function applyTheme(t = {}) {
  const el = document.documentElement; const set = (k, v) => (v ? el.style.setProperty(k, v) : el.style.removeProperty(k));
  set('--radius', THEME_VARS.radius[t.radius || 'soft']); set('--font', THEME_VARS.font[t.font || 'system']); set('--tscale', THEME_VARS.scale[t.scale || 'normal']);
  let saved = null; try { saved = localStorage.getItem('mockdesk-theme'); } catch { /* storage blocked */ }
  if (!saved && (t.mode === 'light' || t.mode === 'dark')) el.dataset.theme = t.mode;
}
export function useSite() {
  const [s, set] = useState(cache || SITE_FALLBACK);
  useEffect(() => { listeners.add(set); if (!cache) load(); else set(cache); return () => listeners.delete(set); }, []);
  useEffect(() => { document.title = `${s.name}${s.tagline ? ` · ${s.tagline}` : ''}`; }, [s.name, s.tagline]);
  useEffect(() => { applyTheme(s.theme); }, [s.theme]);
  useEffect(() => {
    const r = document.documentElement.style;
    if (s.accent) { r.setProperty('--brand', s.accent); r.setProperty('--brand-2', `color-mix(in srgb, ${s.accent} 82%, #fff)`); r.setProperty('--brand-soft', `color-mix(in srgb, ${s.accent} 12%, var(--surface))`); r.setProperty('--hero-a', s.accent); r.setProperty('--hero-b', `color-mix(in srgb, ${s.accent} 78%, #000)`); r.setProperty('--hero-c', `color-mix(in srgb, ${s.accent} 55%, #000)`); r.setProperty('--hero-glow', `color-mix(in srgb, ${s.accent} 65%, #fff)`); } else ['--brand', '--brand-2', '--brand-soft', '--hero-a', '--hero-b', '--hero-c', '--hero-glow'].forEach((k) => r.removeProperty(k));
    const link = document.querySelector('link[rel="icon"]');
    if (link) { if (!link.dataset.orig) link.dataset.orig = link.href; link.href = s.logoUrl || link.dataset.orig; }
  }, [s.accent, s.logoUrl]);
  return s;
}

/** Is a student feature on for the signed-in student? Admin switches, including "some batches only", are applied by the server. */
export const featureOn = (site, user, key) => site?.features?.[key] !== false && user?.features?.[key] !== false;
