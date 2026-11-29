import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useSite } from '../lib/site.js';
import Modal from './Modal.jsx';
import { progressFacts } from '../lib/progressFacts.js';

const W = 1080; const H = 1350;
const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif';
function wrap(ctx, text, x, y, maxW, lh) {
  const words = String(text).split(' '); let line = ''; let yy = y;
  for (const w of words) { const t = line ? `${line} ${w}` : w; if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, yy); line = w; yy += lh; } else line = t; }
  ctx.fillText(line, x, yy); return yy;
}
function frame(ctx, { brand, accent, name, tag }) {
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0f2b3d'); g.addColorStop(1, accent || '#14506a'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.06)'; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(W - 80, 120 + i * 40, 260 - i * 38, 0, Math.PI * 2); ctx.fill(); }
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.roundRect(72, 72, 72, 72, 18); ctx.fill(); ctx.fillStyle = '#0f2b3d'; ctx.font = `800 48px ${FONT}`; ctx.fillText('✓', 108, 126);
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `700 46px ${FONT}`; ctx.fillText(brand, 164, 124);
  ctx.font = `500 40px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillText(name ? `${name}'s ${tag}` : `My ${tag}`, 72, 260);
}
function footer(ctx, { url, code }) {
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(72, 1120, W - 144, 150, 28); ctx.fill();
  ctx.fillStyle = '#0f2b3d'; ctx.font = `700 44px ${FONT}`; let u = url.replace(/^https?:\/\//, ''); const full = u; while (ctx.measureText(u).width > W - 220 && u.length > 8) u = u.slice(0, -2); ctx.fillText(u === full ? u : `${u}…`, 108, 1196);
  if (code) { ctx.fillStyle = '#4b6577'; ctx.font = `500 32px ${FONT}`; ctx.fillText(`Use code ${code} when you sign up`, 108, 1242); }
}
function drawWeek(canvas, f, o) {
  const ctx = canvas.getContext('2d'); canvas.width = W; canvas.height = H; frame(ctx, { ...o, tag: 'week' });
  ctx.fillStyle = '#fff'; ctx.font = `800 220px ${FONT}`; const n = String(f.count); ctx.fillText(n, 72, 480); const nw = ctx.measureText(n).width;
  ctx.font = `600 64px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(f.count === 1 ? 'test finished' : 'tests finished', 72 + nw + 24, 480);
  const max = Math.max(1, ...f.days.map((d) => d.n)); const bw = 110, gap = 20, base = 800, top = 560;
  f.days.forEach((d, i) => { const x = 72 + i * (bw + gap); const h = d.n ? 40 + ((base - top - 40) * d.n) / max : 14; ctx.fillStyle = d.n ? '#ffd166' : 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.roundRect(x, base - h, bw, h, 14); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = `600 30px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(new Date(d.t).toLocaleDateString('en-IN', { weekday: 'short' }).slice(0, 3), x + bw / 2, base + 44); ctx.textAlign = 'left'; });
  const chips = [`${f.active} ${f.active === 1 ? 'day' : 'days'} practised`, `Best ${f.bestPct}%`, `${f.accuracy}% accuracy`]; if (f.vsBefore != null && f.vsBefore > 0) chips.push(`+${f.vsBefore} pts vs before`);
  let cx = 72, cy = 900; ctx.font = `600 36px ${FONT}`;
  for (const c of chips) { const w = ctx.measureText(c).width + 56; if (cx + w > W - 72) { cx = 72; cy += 92; } ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.beginPath(); ctx.roundRect(cx, cy, w, 72, 36); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(c, cx + 28, cy + 49); cx += w + 16; }
  ctx.fillStyle = '#ffd166'; ctx.font = `700 46px ${FONT}`; wrap(ctx, 'Join me. Beat your own week.', 72, 1080, W - 144, 56); footer(ctx, o);
}
function drawGain(canvas, g, o) {
  const ctx = canvas.getContext('2d'); canvas.width = W; canvas.height = H; frame(ctx, { ...o, tag: 'progress' });
  const up = g.points >= 0; ctx.fillStyle = '#fff'; ctx.font = `800 230px ${FONT}`; const t = `${up ? '+' : '−'}${Math.abs(g.points)}`; ctx.fillText(t, 72, 500); const tw = ctx.measureText(t).width;
  ctx.font = `600 64px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText('marks', 72 + tw + 24, 500);
  ctx.font = `500 42px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.8)'; wrap(ctx, `from my first mock to my best, across ${g.count} mocks`, 72, 580, W - 144, 54);
  const bars = [['First mock', g.first.score, g.first.percentage], ['Best so far', g.best.score, g.best.percentage]]; const mx = Math.max(1, g.maxMarks || 1, g.first.score, g.best.score);
  bars.forEach(([lab, sc, pc], i) => { const y = 700 + i * 150; ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = `600 34px ${FONT}`; ctx.fillText(lab, 72, y); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.beginPath(); ctx.roundRect(72, y + 18, W - 144, 56, 28); ctx.fill();
    ctx.fillStyle = i ? '#ffd166' : 'rgba(255,255,255,.7)'; ctx.beginPath(); ctx.roundRect(72, y + 18, Math.max(56, ((W - 144) * Math.max(0, sc)) / mx), 56, 28); ctx.fill(); ctx.fillStyle = '#fff'; ctx.textAlign = 'right'; ctx.fillText(`${sc} (${pc}%)`, W - 72, y); ctx.textAlign = 'left'; });
  ctx.fillStyle = '#ffd166'; ctx.font = `700 46px ${FONT}`; wrap(ctx, up ? 'Every mock teaches something.' : 'Learning from every mock.', 72, 1040, W - 144, 56); footer(ctx, o);
}

export default function ProgressCard({ hist, firstName, onClose }) {
  const site = useSite(); const facts = useMemo(() => progressFacts(hist), [hist]);
  const kinds = [facts.week.count ? 'week' : null, facts.gain && facts.gain.points > 0 ? 'gain' : null].filter(Boolean);
  const [kind, setKind] = useState(kinds[0] || 'week'); const [ref, setRef] = useState(null); const [showName, setShowName] = useState(false); const [img, setImg] = useState(''); const [note, setNote] = useState(''); const canvas = useRef(null);
  useEffect(() => { api.get('/referral').then(setRef).catch(() => setRef({})); }, []);
  const url = useMemo(() => ref?.link || window.location.origin, [ref]);
  const text = kind === 'week' ? `My week on ${site.name}: ${facts.week.count} ${facts.week.count === 1 ? 'test' : 'tests'}, best ${facts.week.bestPct}%. ${url}` : facts.gain ? `${facts.gain.points >= 0 ? '+' : ''}${facts.gain.points} marks from my first mock to my best on ${site.name}. ${url}` : '';
  useEffect(() => {
    if (!ref || !kinds.length) return; const c = canvas.current || document.createElement('canvas'); const o = { brand: site.name, accent: /^#[0-9a-f]{6}$/i.test(site.accent || '') ? site.accent : '', name: showName ? firstName : '', url, code: ref.code };
    (kind === 'week' ? drawWeek : drawGain)(c, kind === 'week' ? facts.week : facts.gain, o); setImg(c.toDataURL('image/png'));
  }, [ref, kind, showName, facts]); // eslint-disable-line
  const blob = () => new Promise((res) => canvas.current.toBlob(res, 'image/png'));
  const share = async () => {
    setNote('');
    try {
      const b = await blob(); const file = new File([b], 'my-progress.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
      if (navigator.share) { await navigator.share({ text }); setNote('Your browser cannot attach the picture. Download it and add it to your story or chat.'); return; }
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); setNote('Opened WhatsApp with your message. Download the picture to attach it.');
    } catch (e) { if (e?.name !== 'AbortError') setNote('Could not open sharing. Use Download instead.'); }
  };
  const download = async () => { const b = await blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `my-${kind === 'week' ? 'week' : 'progress'}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  return (
    <Modal title="Share your progress" onClose={onClose} actions={<button className="btn btn-ghost" onClick={onClose}>Close</button>}>
      <div className="sc-wrap">
        {!kinds.length ? <p className="muted">Finish a test this week, or two mocks in total, and you can share a card here.</p> : <>
          {kinds.length > 1 && <div className="ap-opt" role="radiogroup" aria-label="Which card">{kinds.map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{k === 'week' ? 'My week' : 'My score gain'}</button>)}</div>}
          <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
          {img ? <img className="sc-img" src={img} alt={kind === 'week' ? `Your week: ${facts.week.count} tests finished` : `Score gain of ${facts.gain.points} marks`} /> : <p className="muted" role="status">Drawing your card…</p>}
          <label className="check"><input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} /><span>Show my first name ({firstName})</span></label>
          <div className="sc-actions"><button className="btn btn-primary" onClick={share} disabled={!img}>Share</button><button className="btn btn-ghost" onClick={download} disabled={!img}>Download picture</button></div>
          {note && <p className="small muted" role="status">{note}</p>}
          <p className="small muted">The picture is made on your phone. It shows your numbers only, never your email or phone number. For Instagram, download it and add it to a story.</p>
        </>}
      </div>
    </Modal>
  );
}
