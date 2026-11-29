// Admin side of institutes: create and edit them, put staff in charge of one, and choose which institutes can see each mock.
// Everything here is for the people who run the whole platform (admins with no institute of their own).
import { MAIN, cleanBrand, cleanHost, cleanSlug } from './lib/institutes.js';
import { cleanPerms } from './lib/perms.js';
import { normEmail, normPhone } from './lib/otp.js';

export function mountInstitutes({ r, db, now, audit, bad, institutes }) {
  const row = (i, counts) => ({ ...i, name: i.id === MAIN ? institutes.nameOf(MAIN) : i.name, students: counts[i.id]?.students || 0, staff: counts[i.id]?.staff || 0, main: i.id === MAIN });
  const staffOf = (id) => db.prepare("SELECT id, name, email, phone, role FROM users WHERE scope_institute=? ORDER BY name").all(id);

  // What the admin app needs on every page: who you are scoped to, and (for platform admins) the institutes you can switch between.
  r.get('/context', (req, res) => {
    const all = institutes.list();
    res.json({ scoped: !!req.scoped, institute: req.scoped ? all.find((i) => i.id === req.user.scope_institute) || null : null, viewing: req.iid ?? null, institutes: req.scoped ? [] : all.filter((i) => i.active || i.id === MAIN).map((i) => ({ id: i.id, slug: i.slug, name: i.id === MAIN ? (i.brand?.name || institutes.nameOf(MAIN)) : i.brand?.name || i.name })) });
  });

  r.get('/institutes', (req, res) => {
    const counts = institutes.counts();
    res.json({ institutes: institutes.list().map((i) => ({ ...row(i, counts), people: staffOf(i.id) })), mocks: db.prepare("SELECT id, name, status, institutes FROM mocks WHERE id NOT IN ('pool','practice') ORDER BY number, created_at").all().map((m) => ({ id: m.id, name: m.name, status: m.status, institutes: (() => { try { return JSON.parse(m.institutes || '[]'); } catch { return []; } })() })) });
  });

  const read = (b, existing) => {
    const name = String(b.name ?? existing?.name ?? '').trim().slice(0, 60); if (!name) throw new Error('Give the institute a name.');
    const slug = existing?.id === MAIN ? 'main' : cleanSlug(b.slug || existing?.slug || name); if (slug.length < 2) throw new Error('The short name needs at least 2 letters or numbers.');
    const domain = existing?.id === MAIN ? (b.domain !== undefined ? cleanHost(b.domain) : existing.domain) : cleanHost(b.domain ?? existing?.domain ?? '');
    if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$|^localhost$/.test(domain)) throw new Error('The web address should look like mock.example.com.');
    if (db.prepare('SELECT 1 FROM institutes WHERE slug=? AND id!=?').get(slug, existing?.id ?? -1)) throw new Error('Another institute already uses that short name.');
    if (domain && db.prepare('SELECT 1 FROM institutes WHERE domain=? AND id!=?').get(domain, existing?.id ?? -1)) throw new Error('Another institute already uses that web address.');
    return { name, slug, domain, brand: cleanBrand(b.brand ?? existing?.brand ?? {}), active: b.active === undefined ? existing?.active !== false : !!b.active };
  };
  r.post('/institutes', (req, res) => {
    let v; try { v = read(req.body || {}); } catch (e) { return bad(res, e.message); }
    const id = Number(db.prepare('INSERT INTO institutes(slug,name,domain,brand,active,created_at) VALUES (?,?,?,?,?,?)').run(v.slug, v.name, v.domain, JSON.stringify(v.brand), v.active ? 1 : 0, now()).lastInsertRowid);
    audit(req, 'institute_create', v.name, v.domain || v.slug); res.status(201).json({ ok: true, id });
  });
  r.put('/institutes/:id', (req, res) => {
    const cur = institutes.byId(req.params.id); if (!cur) return bad(res, 'Institute not found', 404);
    let v; try { v = read(req.body || {}, cur); } catch (e) { return bad(res, e.message); }
    if (cur.id === MAIN) v.active = true;
    db.prepare('UPDATE institutes SET slug=?, name=?, domain=?, brand=?, active=? WHERE id=?').run(v.slug, v.name, v.domain, JSON.stringify(v.brand), v.active ? 1 : 0, cur.id);
    audit(req, 'institute_edit', v.name); res.json({ ok: true });
  });
  r.delete('/institutes/:id', (req, res) => {
    const cur = institutes.byId(req.params.id); if (!cur) return bad(res, 'Institute not found', 404); if (cur.id === MAIN) return bad(res, 'The main institute cannot be removed.');
    const n = db.prepare('SELECT COUNT(*) c FROM users WHERE institute_id=?').get(cur.id).c; if (n) return bad(res, `${n} people still belong to ${cur.name}. Move or remove them first.`);
    db.prepare('DELETE FROM batches WHERE institute_id=?').run(cur.id); db.prepare('DELETE FROM announcements WHERE institute_id=?').run(cur.id); db.prepare('DELETE FROM institutes WHERE id=?').run(cur.id);
    audit(req, 'institute_delete', cur.name); res.json({ ok: true });
  });

  // Put someone in charge of one institute. They must already have an account (they sign up on the institute's web address first).
  r.post('/institutes/:id/staff', (req, res) => {
    const inst = institutes.byId(req.params.id); if (!inst) return bad(res, 'Institute not found', 404);
    const raw = String(req.body?.contact || '').trim(); const em = normEmail(raw), ph = em ? null : normPhone(raw); if (!em && !ph) return bad(res, 'Enter the email or mobile number of an existing account.');
    const u = db.prepare(`SELECT * FROM users WHERE ${em ? 'email' : 'phone'}=?`).get(em || ph); if (!u) return bad(res, 'No account has that email or mobile number yet. Ask them to sign up on the institute’s address first.');
    if (u.scope_institute == null && (u.role === 'admin' || u.role === 'editor')) return bad(res, `${u.name} already runs the whole platform. Use a separate account for ${inst.name}.`);
    if (u.id === req.user.id) return bad(res, 'That is your own account.');
    const role = req.body?.role === 'admin' ? 'admin' : 'editor';
    db.prepare('UPDATE users SET role=?, perms=?, scope_institute=?, institute_id=?, staff_role=NULL WHERE id=?').run(role, role === 'editor' ? JSON.stringify(cleanPerms(req.body?.perms)) : null, inst.id, inst.id, u.id);
    audit(req, 'institute_staff_add', `${inst.name}: ${u.email || u.phone}`, role); res.status(201).json({ ok: true, people: staffOf(inst.id) });
  });
  r.delete('/institutes/:id/staff/:uid', (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id=? AND scope_institute=?').get(Number(req.params.uid), Number(req.params.id)); if (!u) return bad(res, 'Not found', 404);
    db.prepare("UPDATE users SET role='student', perms=NULL, scope_institute=NULL, staff_role=NULL WHERE id=?").run(u.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    audit(req, 'institute_staff_remove', u.email || u.phone); res.json({ ok: true, people: staffOf(Number(req.params.id)) });
  });

  // Which institutes can see a mock. An empty list means all of them.
  r.put('/institutes/mocks/:mockId', (req, res) => {
    const m = db.prepare("SELECT id, name FROM mocks WHERE id=? AND id NOT IN ('pool','practice')").get(req.params.mockId); if (!m) return bad(res, 'Mock not found', 404);
    const known = new Set(institutes.list().map((i) => i.id)); const list = [...new Set((Array.isArray(req.body?.institutes) ? req.body.institutes : []).map(Number).filter((n) => known.has(n)))];
    db.prepare('UPDATE mocks SET institutes=? WHERE id=?').run(JSON.stringify(list.length === known.size ? [] : list), m.id);
    audit(req, 'mock_institutes', m.name, list.length ? list.join(',') : 'all'); res.json({ ok: true });
  });
}
