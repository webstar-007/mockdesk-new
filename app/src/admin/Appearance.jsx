import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { refreshSite, THEME_VARS } from '../lib/site.js';
import { Err, Loading, PageHead, toast, useLoad } from './ui.jsx';

// Ready-made looks. Each sets the brand colour, corners and font in one click.
const PRESETS = [
  ['Classic blue', '#1e3a8a', 'soft', 'system'],
  ['Forest', '#166534', 'soft', 'system'],
  ['Teal and round', '#0f766e', 'round', 'rounded'],
  ['Royal purple', '#5b21b6', 'round', 'rounded'],
  ['Maroon and serif', '#9f1239', 'sharp', 'serif'],
  ['Slate and sharp', '#334155', 'sharp', 'system'],
];
const CHOICES = {
  radius: ['Corners', [['sharp', 'Sharp'], ['soft', 'Soft'], ['round', 'Round']]],
  font: ['Font', [['system', 'Clean'], ['serif', 'Serif'], ['rounded', 'Friendly'], ['mono', 'Typewriter']]],
  scale: ['Text size', [['normal', 'Normal'], ['large', 'Larger']]],
  mode: ['Starts in', [['auto', 'Device setting'], ['light', 'Light'], ['dark', 'Dark']]],
  examLook: ['Test screen', [['clean', 'Clean design'], ['hall', 'Exam hall (like the real exam)']]],
};
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const fill = (text, sample) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in sample ? sample[k] : m));

function Preview({ site }) {
  const t = site.theme; const accent = /^#[0-9a-f]{6}$/i.test(site.accent || '') ? site.accent : '#1e3a8a';
  const style = { '--brand': accent, '--brand-soft': `color-mix(in srgb, ${accent} 12%, var(--surface))`, '--pv-r': THEME_VARS.radius[t.radius] || '10px', fontFamily: THEME_VARS.font[t.font] || 'var(--font)', fontSize: `${16 * (t.scale === 'large' ? 1.125 : 1)}px` };
  return (
    <div className="ap-pv" style={style} aria-label="Preview of the student app">
      <div className="ap-pv-bar"><span className="ap-pv-logo" style={{ background: accent }}>{site.logoUrl ? <img src={site.logoUrl} alt="" /> : '✓'}</span><b>{site.name || 'MockDesk'}</b></div>
      <div className="ap-pv-body">
        <div className="ap-pv-card">
          <b>{site.heroTitle || 'Practise like the real exam'}</b>
          <span className="muted small">{site.tagline || 'Online mock tests for government exams'}</span>
          <button type="button" className="ap-pv-btn" style={{ background: accent }} tabIndex={-1}>Start a mock</button>
        </div>
        <div className="ap-pv-card">
          <span>Q4. If 12 men finish a job in 15 days, how many days do 9 men need?</span>
          <div className="ap-pv-pal" aria-hidden="true">{[1, 2, 3, 4, 5, 6].map((n) => <span key={n} style={n === 4 ? { background: accent, color: '#fff', borderColor: accent } : n < 4 ? { background: 'var(--good-soft)', color: 'var(--good)' } : undefined}>{n}</span>)}</div>
        </div>
      </div>
    </div>
  );
}

function Look() {
  const { data: d, err, loading } = useLoad('/admin/site');
  const [site, setSite] = useState(null); const [busy, setBusy] = useState(false); const [bad, setBad] = useState('');
  const key = (x) => JSON.stringify({ a: x.accent || '', t: x.theme }); const base = useRef('');
  useEffect(() => { if (d && !site) { setSite({ ...d.site, theme: { radius: 'soft', font: 'system', scale: 'normal', mode: 'auto', examLook: 'clean', ...(d.site.theme || {}) } }); base.current = key({ accent: d.site.accent, theme: { radius: 'soft', font: 'system', scale: 'normal', mode: 'auto', examLook: 'clean', ...(d.site.theme || {}) } }); } }, [d, site]);
  if (loading && !site) return <Loading />; if (err) return <Err>{err}</Err>; if (!site) return null;
  const dirty = key(site) !== base.current;
  const th = (k, v) => { setSite({ ...site, theme: { ...site.theme, [k]: v } }); setBad(''); };
  const tooLight = site.accent && /^#[0-9a-f]{6}$/i.test(site.accent) && lum(site.accent) > 0.4;
  const save = async () => { setBusy(true); setBad(''); try { const r = await api.put('/admin/site', { site: { ...d.site, accent: site.accent, theme: site.theme }, limits: d.limits }); setSite({ ...r.site }); base.current = key(r.site); refreshSite(); toast('Look saved. Students see it within a minute.'); } catch (e) { setBad(e.message); } finally { setBusy(false); } };
  return (
    <div className="ap-wrap">
      <section className="card">
        <h3 style={{ marginTop: 0 }}>Look</h3>
        <p className="small muted">Pick a starting point, then change anything. The preview updates as you go. Logo, name and home page text are under Site configuration.</p>
        <div className="ap-themes" role="group" aria-label="Ready-made looks">{PRESETS.map(([name, accent, radius, font]) => (
          <button key={name} type="button" className="ap-theme" aria-pressed={site.accent === accent && site.theme.radius === radius && site.theme.font === font} onClick={() => { setSite({ ...site, accent, theme: { ...site.theme, radius, font } }); setBad(''); }}>
            <span className="ap-sw"><i style={{ background: accent }} /><i style={{ background: `color-mix(in srgb, ${accent} 30%, #fff)` }} /></span><b>{name}</b>
          </button>))}</div>
        <label className="ad-field" style={{ display: 'block', margin: '14px 0 10px' }}>Brand colour
          <span className="sx-colour"><input type="color" aria-label="Pick a colour" value={site.accent || '#1e3a8a'} onChange={(e) => { setSite({ ...site, accent: e.target.value }); setBad(''); }} /><input value={site.accent || ''} placeholder="#1e3a8a" maxLength={7} onChange={(e) => setSite({ ...site, accent: e.target.value })} />{site.accent && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSite({ ...site, accent: '' })}>Use default</button>}</span>
          {tooLight && <small className="sx-bad" style={{ display: 'block' }}>Too light for white text on buttons. Pick a darker colour.</small>}
        </label>
        {Object.entries(CHOICES).map(([k, [label, opts]]) => (
          <div key={k} style={{ marginBottom: 10 }}><div className="small" style={{ fontWeight: 600, marginBottom: 4 }}>{label}</div>
            <div className="ap-opt" role="radiogroup" aria-label={label}>{opts.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={site.theme[k] === v} className={`chip ${site.theme[k] === v ? 'on' : ''}`} onClick={() => th(k, v)}>{l}</button>)}</div>
            {k === 'mode' && <small className="muted">Only for people who have not picked light or dark themselves.</small>}
            {k === 'examLook' && <small className="muted">The starting view of the test screen. Each student can switch it from the test header.</small>}
          </div>))}
        {bad && <Err>{bad}</Err>}
        <p style={{ marginBottom: 0 }}><button className="btn btn-primary" disabled={!dirty || busy || tooLight} onClick={save}>Save look</button></p>
      </section>
      <aside className="ap-side"><h3 style={{ margin: '0 0 8px' }}>Preview</h3><Preview site={site} /></aside>
    </div>
  );
}

function Wording() {
  const { data: d, err, loading, reload } = useLoad('/admin/wording');
  const [rows, setRows] = useState(null); const [busy, setBusy] = useState(false); const [bad, setBad] = useState('');
  useEffect(() => { if (d) setRows(Object.fromEntries(d.items.map((x) => [x.key, { title: x.title, body: x.body }]))); }, [d]);
  if (loading && !rows) return <Loading />; if (err) return <Err>{err}</Err>; if (!rows) return null;
  const dirty = d.items.some((x) => rows[x.key].title !== x.title || rows[x.key].body !== x.body);
  const set = (k, f, v) => { setRows({ ...rows, [k]: { ...rows[k], [f]: v } }); setBad(''); };
  const save = async () => { setBusy(true); setBad(''); try { await api.put('/admin/wording', { wording: rows }); toast('Wording saved'); setRows(null); reload(); } catch (e) { setBad(e.message); } finally { setBusy(false); } };
  return (
    <section className="card" style={{ marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>Message wording</h3>
      <p className="small muted">The text of reminders students get by app, push, email and WhatsApp. Tap a placeholder to add it; it is replaced with the real value when the message is sent.</p>
      <div style={{ display: 'grid', gap: 10 }}>{d.items.map((x) => {
        const r = rows[x.key]; const sample = Object.fromEntries(x.vars.map((v) => [v.k, v.sample])); const custom = r.title !== x.defTitle || r.body !== x.defBody;
        return (
          <div key={x.key} className="ap-msg">
            <div><b>{x.label}</b> <span className="small muted">{x.when}</span></div>
            <label className="ad-field">Title<input maxLength={160} value={r.title} onChange={(e) => set(x.key, 'title', e.target.value)} /></label>
            <label className="ad-field">Message<textarea rows={2} maxLength={600} value={r.body} onChange={(e) => set(x.key, 'body', e.target.value)} /></label>
            {x.vars.length > 0 && <div className="ap-vars" role="group" aria-label="Placeholders">{x.vars.map((v) => <button key={v.k} type="button" title={`${v.desc}, for example ${v.sample}`} onClick={() => set(x.key, 'body', `${r.body}{${v.k}}`)}>{`{${v.k}}`} <span className="muted">{v.desc}</span></button>)}</div>}
            <div className="ap-msg-pv" aria-label="How it will look"><b>{fill(r.title, sample)}</b><br />{fill(r.body, sample)}</div>
            {custom && <button type="button" className="btn btn-ghost btn-sm" style={{ width: 'fit-content' }} onClick={() => setRows({ ...rows, [x.key]: { title: x.defTitle, body: x.defBody } })}>Use the built-in text</button>}
          </div>);
      })}</div>
      {bad && <Err>{bad}</Err>}
      <p style={{ marginBottom: 0 }}><button className="btn btn-primary" disabled={!dirty || busy} onClick={save}>Save wording</button></p>
    </section>
  );
}

export default function Appearance() {
  return (
    <>
      <PageHead title="Look and wording" sub="Change how the student app looks and what your reminders say. Both apply without a deploy." />
      <Look />
      <Wording />
    </>
  );
}
