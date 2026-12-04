import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import Modal from '../components/Modal.jsx';

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
// "g" then a letter jumps to a section.
const GO = { '': 'd', students: 's', tests: 't', questions: 'q', insights: 'i', comms: 'm', server: 'v', help: 'h', settings: 'e' };
const href = (k) => `/admin${k ? `/${k}` : ''}`;

/** Admin sidebar: live status, sections that expand in place, pinned and recent pages, a filter box, a slim icon mode and keyboard shortcuts. */
export default function Sidebar({ hubs, seg, open, sup, user, editor, logout, brand, siteName }) {
  const loc = useLocation(); const nav = useNavigate(); const key = (n) => `md-ad-${user.id}-${n}`;
  const [rail, setRail] = useState(() => store.get(key('rail'), false));
  const [opened, setOpened] = useState(() => store.get(key('open'), null)); // null = only the section you are in
  const [pins, setPins] = useState(() => store.get(key('pins'), []));
  const [recent, setRecent] = useState(() => store.get(key('recent'), []));
  const [q, setQ] = useState(''); const [live, setLive] = useState(null); const [help, setHelp] = useState(false);
  const filterRef = useRef(null);

  const pages = useMemo(() => { const m = new Map(); hubs.forEach((h) => h.tabs.forEach(([k, l]) => m.set(k, { k, l, hub: h }))); return m; }, [hubs]);
  const activeHub = hubs.find((h) => h.tabs.some(([k]) => k === seg));
  const isOpen = (h) => (opened ? opened.includes(h.id) : false) || h === activeHub;
  const toggleHub = (h) => { const cur = opened || []; const next = cur.includes(h.id) ? cur.filter((x) => x !== h.id) : [...cur, h.id]; if (h === activeHub && !next.includes(h.id) && !cur.includes(h.id)) next.push(h.id); setOpened(next); store.set(key('open'), next); };
  const togglePin = (k) => { const next = pins.includes(k) ? pins.filter((x) => x !== k) : [k, ...pins].slice(0, 6); setPins(next); store.set(key('pins'), next); };
  const toggleRail = () => { const n = !rail; setRail(n); store.set(key('rail'), n); };

  // Recent pages: remember the last few sub-pages visited.
  useEffect(() => {
    if (!pages.has(seg) || seg === '') return;
    setRecent((r) => { const next = [seg, ...r.filter((x) => x !== seg)].slice(0, 5); store.set(key('recent'), next); return next; });
  }, [seg]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live numbers, refreshed every 30 seconds while the tab is visible.
  useEffect(() => {
    const f = () => { if (!document.hidden) api.get('/admin/side').then(setLive).catch(() => {}); };
    f(); const t = setInterval(f, 30000); document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, []);

  // Shortcuts: g then a letter, [ for the slim bar, / to filter, ? for the list.
  useEffect(() => {
    let armed = 0;
    const on = (e) => {
      const el = e.target; if (e.ctrlKey || e.metaKey || e.altKey) return; if (el?.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"]')) return;
      const c = e.key;
      if (armed && Date.now() - armed < 1200) { armed = 0; const h = hubs.find((x) => GO[x.id] === c.toLowerCase()); if (h) { e.preventDefault(); nav(href(h.tabs[0][0])); } return; }
      if (c === 'g') { armed = Date.now(); return; }
      if (c === '[') { e.preventDefault(); setRail((r) => { store.set(key('rail'), !r); return !r; }); }
      else if (c === '/') { e.preventDefault(); setRail(false); setTimeout(() => filterRef.current?.focus(), 0); }
      else if (c === '?') { e.preventDefault(); setHelp(true); }
    };
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on);
  }, [hubs]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { document.querySelector('.ad')?.classList.toggle('rail', rail); return () => document.querySelector('.ad')?.classList.remove('rail'); }, [rail]);

  const badge = (k) => (k === 'reports' && open > 0 ? { n: open, t: 'bad' } : k === 'support' && sup > 0 ? { n: sup, t: 'bad' } : k === 'live' && live?.inTest > 0 ? { n: live.inTest, t: 'live' } : k === 'users' && live?.newToday > 0 ? { n: `+${live.newToday}`, t: 'soft' } : null);
  const hubBadge = (h) => { const b = h.tabs.map(([k]) => badge(k)).filter(Boolean); if (!b.length) return null; const bad = b.filter((x) => x.t === 'bad').reduce((a, x) => a + x.n, 0); if (bad) return { n: bad, t: 'bad' }; return b.find((x) => x.t === 'live') || b[0]; };
  const Pill = ({ b }) => (b ? <span className={`sb-pill ${b.t}`} aria-label={`${b.n} ${b.t === 'bad' ? 'need attention' : b.t === 'live' ? 'in a test now' : 'new'}`}>{b.t === 'live' && <i aria-hidden="true" />}{b.n}</span> : null);

  const needle = q.trim().toLowerCase(); const found = needle ? [...pages.values()].filter((p) => p.l.toLowerCase().includes(needle) || p.hub.label.toLowerCase().includes(needle)) : [];
  const pinned = pins.map((k) => pages.get(k)).filter(Boolean); const recents = recent.filter((k) => !pins.includes(k) && k !== seg).map((k) => pages.get(k)).filter(Boolean).slice(0, 3);
  const Row = ({ p, star = true }) => (
    <li className="sb-row">
      <NavLink to={href(p.k)} end={p.k === ''} className={({ isActive }) => `sb-sub ${isActive ? 'on' : ''}`}>{p.l}<Pill b={badge(p.k)} /></NavLink>
      {star && <button type="button" className={`sb-pin ${pins.includes(p.k) ? 'on' : ''}`} aria-pressed={pins.includes(p.k)} aria-label={`${pins.includes(p.k) ? 'Unpin' : 'Pin'} ${p.l}`} title={pins.includes(p.k) ? 'Unpin' : 'Pin to the top'} onClick={() => togglePin(p.k)}>{pins.includes(p.k) ? '★' : '☆'}</button>}
    </li>
  );

  return (
    <aside className="ad-side sb">
      <div className="sb-top">
        <Link to="/admin" className="ad-brand">{brand}<span className="sb-name">{siteName}<small>{editor ? 'Staff' : 'Admin'}</small></span></Link>
        <button type="button" className="sb-rail" onClick={toggleRail} aria-pressed={rail} aria-label={rail ? 'Expand the sidebar' : 'Collapse the sidebar'} title={`${rail ? 'Expand' : 'Collapse'} ( [ )`}>{rail ? '»' : '«'}</button>
      </div>

      {live && (
        <Link to={href('live')} className={`sb-live ${live.inTest > 0 ? 'hot' : ''}`} title="Live tests">
          <i aria-hidden="true" /><span className="sb-live-t"><b>{live.inTest}</b> in a test now<small>{live.online} online{live.newToday ? ` · ${live.newToday} new today` : ''}</small></span>
        </Link>
      )}

      <div className="sb-find"><input ref={filterRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); } if (e.key === 'Enter' && found[0]) { nav(href(found[0].k)); setQ(''); } }} placeholder="Filter pages ( / )" aria-label="Filter pages" /></div>

      <nav className="ad-nav sb-nav" aria-label="Admin">
        {needle ? (
          <ul className="sb-list" aria-live="polite">{found.length ? found.map((p) => <Row key={p.k} p={p} />) : <li className="sb-none">No page matches “{q}”.</li>}</ul>
        ) : (<>
          {pinned.length > 0 && <div className="sb-group"><div className="sb-cap">Pinned</div><ul className="sb-list">{pinned.map((p) => <Row key={p.k} p={p} />)}</ul></div>}
          {hubs.map((h) => {
            const many = h.tabs.length > 1; const on = h === activeHub; const exp = many && isOpen(h); const hb = hubBadge(h);
            return (
              <div key={h.id} className={`sb-hub ${on ? 'active' : ''} ${exp ? 'open' : ''}`}>
                <div className="sb-hub-row">
                  <Link to={href(h.tabs[0][0])} className={on ? 'active' : ''} aria-current={on && !many ? 'page' : undefined} data-tip={h.label} title={GO[h.id] ? `${h.label}  (g then ${GO[h.id]})` : h.label}>
                    <span className="ico" aria-hidden="true">{h.icon}</span><span className="sb-lbl">{h.label}</span><Pill b={hb} />
                  </Link>
                  {many && <button type="button" className="sb-chev" aria-expanded={exp} aria-label={`${exp ? 'Hide' : 'Show'} ${h.label} pages`} onClick={() => toggleHub(h)}>▾</button>}
                </div>
                {exp && <ul className="sb-list sb-subs">{h.tabs.map(([k, l]) => <Row key={k} p={{ k, l, hub: h }} />)}</ul>}
              </div>
            );
          })}
          {recents.length > 0 && <div className="sb-group sb-recent"><div className="sb-cap">Recent</div><ul className="sb-list">{recents.map((p) => <Row key={p.k} p={p} star={false} />)}</ul></div>}
        </>)}
      </nav>

      <div className="ad-side-foot sb-foot">
        <span className="sb-who"><span className="sb-av" aria-hidden="true">{(user.name || '?').trim().charAt(0).toUpperCase()}</span><span className="sb-who-t">Signed in as <b>{user.name}</b><br /><small>{user.email}</small></span></span>
        <div className="sb-foot-btns">
          <a className="btn btn-ghost btn-sm sb-fb" href="/" target="_blank" rel="noopener" title="Open the student site in a new tab">Student site ↗</a>
          <button type="button" className="btn btn-ghost btn-sm sb-fb sb-keybtn" onClick={() => setHelp(true)} title="Keyboard shortcuts ( ? )" aria-label="Keyboard shortcuts">⌨</button>
          <button type="button" className="btn btn-ghost btn-sm sb-fb" onClick={logout}>Sign out</button>
        </div>
      </div>

      {help && (
        <Modal title="Keyboard shortcuts" onClose={() => setHelp(false)} actions={<button className="btn btn-primary" onClick={() => setHelp(false)}>Close</button>}>
          <dl className="sb-keys">
            <div><dt><kbd>Ctrl</kbd> <kbd>K</kbd></dt><dd>Search students, mocks and questions</dd></div>
            {hubs.filter((h) => GO[h.id]).map((h) => <div key={h.id}><dt><kbd>g</kbd> <kbd>{GO[h.id]}</kbd></dt><dd>Go to {h.label}</dd></div>)}
            <div><dt><kbd>/</kbd></dt><dd>Filter the sidebar pages</dd></div>
            <div><dt><kbd>[</kbd></dt><dd>Collapse or expand the sidebar</dd></div>
            <div><dt><kbd>?</kbd></dt><dd>Show this list</dd></div>
          </dl>
          <p className="small muted">Shortcuts do not run while you are typing in a box. Hover a page in the sidebar and tap the star to pin it to the top.</p>
        </Modal>
      )}
    </aside>
  );
}
