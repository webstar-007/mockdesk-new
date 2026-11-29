import { useState } from 'react';
import { api, setInstituteScope } from '../lib/api.js';
import { Err, Loading, PageHead, toast, useLoad } from './ui.jsx';

const blank = { name: '', slug: '', domain: '', active: true, brand: { name: '', tagline: '', accent: '', supportEmail: '' } };

function Form({ init, main, onSave, onCancel }) {
  const [f, setF] = useState({ ...blank, ...init, brand: { ...blank.brand, ...(init?.brand || {}) } }); const [busy, setBusy] = useState(false); const [bad, setBad] = useState('');
  const set = (k, v) => { setF({ ...f, [k]: v }); setBad(''); }; const brand = (k, v) => { setF({ ...f, brand: { ...f.brand, [k]: v } }); setBad(''); };
  const save = async (e) => { e.preventDefault(); setBusy(true); try { await onSave(f); } catch (x) { setBad(x.message); } finally { setBusy(false); } };
  return (
    <form className="in-form" onSubmit={save}>
      <div className="in-grid">
        <label className="ad-field">Institute name<input required maxLength={60} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Bright Academy" /></label>
        <label className="ad-field">Short name<input maxLength={30} value={f.slug} disabled={main} onChange={(e) => set('slug', e.target.value)} placeholder="bright" /><small className="muted">Used in links such as /?i=bright</small></label>
        <label className="ad-field">Web address<input maxLength={80} value={f.domain} onChange={(e) => set('domain', e.target.value)} placeholder="mock.bright.in" /><small className="muted">Optional. Point this address at the same server.</small></label>
        {!main && <label className="ad-field">Status<select value={f.active ? 'on' : 'off'} onChange={(e) => set('active', e.target.value === 'on')}><option value="on">Open for sign-ups</option><option value="off">Closed</option></select></label>}
      </div>
      <h4 style={{ margin: '14px 0 6px' }}>Its own look</h4>
      <p className="small muted" style={{ marginTop: 0 }}>Leave a box empty to use the main site's. The logo and fonts follow the main site.</p>
      <div className="in-grid">
        <label className="ad-field">Name shown to students<input maxLength={60} value={f.brand.name} onChange={(e) => brand('name', e.target.value)} placeholder={f.name || 'Same as above'} /></label>
        <label className="ad-field">Tagline<input maxLength={120} value={f.brand.tagline} onChange={(e) => brand('tagline', e.target.value)} /></label>
        <label className="ad-field">Brand colour<span className="sx-colour"><input type="color" aria-label="Pick a colour" value={f.brand.accent || '#1e3a8a'} onChange={(e) => brand('accent', e.target.value)} /><input value={f.brand.accent} maxLength={7} placeholder="#1e3a8a" onChange={(e) => brand('accent', e.target.value)} />{f.brand.accent && <button type="button" className="btn btn-ghost btn-sm" onClick={() => brand('accent', '')}>Use main</button>}</span></label>
        <label className="ad-field">Support email<input type="email" maxLength={120} value={f.brand.supportEmail} onChange={(e) => brand('supportEmail', e.target.value)} /></label>
      </div>
      {bad && <Err>{bad}</Err>}
      <p style={{ margin: '12px 0 0', display: 'flex', gap: 8 }}><button className="btn btn-primary" disabled={busy}>Save</button>{onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>}</p>
    </form>
  );
}

function People({ inst, reload }) {
  const [contact, setContact] = useState(''); const [role, setRole] = useState('admin'); const [busy, setBusy] = useState(false);
  const add = async (e) => { e.preventDefault(); setBusy(true); try { await api.post(`/admin/institutes/${inst.id}/staff`, { contact, role }); setContact(''); toast('Added'); reload(); } catch (x) { toast(x.message, 'bad'); } finally { setBusy(false); } };
  const remove = async (p) => { if (!window.confirm(`Remove ${p.name} from ${inst.name}'s staff? They become a student again.`)) return; try { await api.del(`/admin/institutes/${inst.id}/staff/${p.id}`); toast('Removed'); reload(); } catch (x) { toast(x.message, 'bad'); } };
  return (
    <div className="in-people">
      <b>People in charge</b>
      {inst.people.length === 0 ? <p className="small muted" style={{ margin: '4px 0' }}>Nobody yet. Add someone who has already signed up on this institute.</p> : <ul>{inst.people.map((p) => <li key={p.id}><span>{p.name} <span className="muted small">{p.email || p.phone} · {p.role === 'admin' ? 'Admin' : 'Staff'}</span></span><button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(p)}>Remove</button></li>)}</ul>}
      <form onSubmit={add} className="in-add"><input aria-label="Email or mobile number" required placeholder="Email or mobile of an existing account" value={contact} onChange={(e) => setContact(e.target.value)} /><select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}><option value="admin">Admin</option><option value="editor">Staff</option></select><button className="btn btn-ghost" disabled={busy}>Add</button></form>
    </div>
  );
}

function Card({ inst, reload }) {
  const [edit, setEdit] = useState(false); const link = inst.main ? `${location.origin}/` : `${location.origin}/?i=${inst.slug}`;
  const viewAs = () => { setInstituteScope(inst.main ? null : inst.id); location.assign('/admin'); };
  const remove = async () => { if (!window.confirm(`Remove ${inst.name}? Its batches and announcements are deleted. This cannot be undone.`)) return; try { await api.del(`/admin/institutes/${inst.id}`); toast('Removed'); reload(); } catch (x) { toast(x.message, 'bad'); } };
  const copy = () => navigator.clipboard?.writeText(link).then(() => toast('Link copied'), () => toast(link));
  return (
    <section className="card in-card">
      <div className="in-head">
        <div><h3 style={{ margin: 0 }}>{inst.brand?.name || inst.name} {inst.main && <span className="chip on">Main</span>} {!inst.active && <span className="chip">Closed</span>}</h3>
          <p className="small muted" style={{ margin: '2px 0 0' }}>{inst.students} {inst.students === 1 ? 'student' : 'students'} · {inst.staff} staff{inst.domain ? ` · ${inst.domain}` : ''}</p></div>
        <div className="in-actions"><button className="btn btn-ghost btn-sm" onClick={viewAs}>View as this institute</button><button className="btn btn-ghost btn-sm" onClick={() => setEdit(!edit)}>{edit ? 'Close' : 'Edit'}</button>{!inst.main && <button className="btn btn-ghost btn-sm" onClick={remove}>Remove</button>}</div>
      </div>
      <p className="small" style={{ margin: '8px 0 0' }}>{inst.main ? 'Sign-up address:' : 'Sign-up link:'} <code>{link}</code> <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>Copy</button></p>
      {edit && <Form init={inst} main={inst.main} onCancel={() => setEdit(false)} onSave={async (f) => { await api.put(`/admin/institutes/${inst.id}`, f); toast('Saved'); setEdit(false); reload(); }} />}
      {!inst.main && <People inst={inst} reload={reload} />}
    </section>
  );
}

function Mocks({ d, reload }) {
  const all = d.institutes.map((i) => i.id);
  const toggle = async (m, id) => {
    const on = m.institutes.length ? m.institutes : all; const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
    if (!next.length) { toast('A mock needs at least one institute', 'bad'); return; }
    try { await api.put(`/admin/institutes/mocks/${m.id}`, { institutes: next }); reload(); } catch (x) { toast(x.message, 'bad'); }
  };
  return (
    <section className="card">
      <h3 style={{ marginTop: 0 }}>Who can take each mock</h3>
      <p className="small muted">All mocks and questions are shared. Switch an institute off for a mock to hide it from that institute's students.</p>
      <div className="in-mocks">{d.mocks.map((m) => { const on = m.institutes.length ? m.institutes : all; return (
        <div key={m.id} className="in-mock"><span>{m.name} {m.status !== 'published' && <span className="muted small">({m.status})</span>}</span>
          <span className="ap-opt" role="group" aria-label={`Institutes for ${m.name}`}>{d.institutes.map((i) => <button key={i.id} type="button" className={`chip ${on.includes(i.id) ? 'on' : ''}`} aria-pressed={on.includes(i.id)} onClick={() => toggle(m, i.id)}>{i.brand?.name || i.name}</button>)}</span></div>); })}</div>
    </section>
  );
}

export default function Institutes() {
  const { data: d, err, loading, reload } = useLoad('/admin/institutes'); const [adding, setAdding] = useState(false);
  if (loading && !d) return <Loading />; if (err) return <Err>{err}</Err>; if (!d) return null;
  return (
    <>
      <PageHead title="Institutes" sub="Run several coaching brands from one install. Each has its own students, staff, batches, announcements, name and colours. Mocks and questions are shared." />
      <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
        {d.institutes.map((i) => <Card key={i.id} inst={i} reload={reload} />)}
        <section className="card">
          {adding ? <><h3 style={{ marginTop: 0 }}>New institute</h3><Form onCancel={() => setAdding(false)} onSave={async (f) => { await api.post('/admin/institutes', f); toast('Institute created'); setAdding(false); reload(); }} /></>
            : <button className="btn btn-primary" onClick={() => setAdding(true)}>Add an institute</button>}
        </section>
        {d.institutes.length > 1 && <Mocks d={d} reload={reload} />}
      </div>
    </>
  );
}
