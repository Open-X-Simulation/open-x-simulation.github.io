/* OXS mail desk: what the team's mail page (mail.html) talks to. Sends with Resend as contact@open-x-simulation.com and
   shows what comes into its Inbox at Resend.

     GET  /status                      what is set up, and how much of the day's limit is used
     GET  /people                      who can be written to: accounts, and the contacts and authors of submissions
     GET  /mails, /mails/<id>          what was written
     POST /mails                       save a draft (with an id: replace it); answers the preview and its version
     POST /mails/<id>/test             send it to oneself
     POST /mails/<id>/send|stop        send exactly the version that was previewed (or go on after a stop); stop
     DELETE /mails/<id>                throw a draft away
     GET  /inbox, /inbox/<id>          what came in; opening a letter shows its conversation and marks it as read
     GET  /inbox/<id>/original, /inbox/<id>/file/<id>    the whole letter as it came, or an attachment: always a download
     POST /inbox/<id>/reply
     POST /stops                       { email, on }: no more group emails to this address, or again
     POST /hook                        Resend reports what became of an email, or that one came in. Signed, no session.

   Everything but /hook asks the sign-in service on every call whether the session belongs to the organising team. The
   page names neither the sender nor the key, and group emails only go to addresses the database knows. */

import { EMAIL, people, unanswerable, whom } from './whom.js';
import { fileName, oneLine, risky, wordsOf } from './text.js';

const ADDRESS = 'contact@open-x-simulation.com', FROM = 'Open X-Simulation <' + ADDRESS + '>';
const DAY_LIMIT = 100;              // Resend's free plan, sent and received together, per UTC day
const GROUP_LIMIT = 80;             // group emails leave the rest of it for what comes in and for replies
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const reading = (env) => env.RECEIVING === 'on' && !!env.RESEND_READ_KEY;
const boxOf = (env) => apiOf(env) + '/inboxes/' + encodeURIComponent(ADDRESS);
const read = (env, url) => fetch(url, { signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + env.RESEND_READ_KEY } });
const apiOf = (env) => env.RESEND || 'https://api.resend.com';           // another one only in the tests

class Refuse extends Error {
  constructor(status, error, more) { super(error); this.status = status; this.body = Object.assign({ error }, more); }
}
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const clean = (v, max) => (typeof v === 'string' ? v : '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
const all = async (st) => (await st.all()).results || [];
const today = (now) => now - now % DAY;

async function readBody(request, max = 200000) {
  const raw = await request.text();
  if (raw.length > max) throw new Refuse(413, 'too_large');
  let body = null;
  try { body = JSON.parse(raw); } catch (e) {}
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refuse(400, 'invalid');
  return body;
}
function reply(request, env, body, status = 200) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
  if (request.headers.get('Origin') === env.SITE_ORIGIN) {
    headers['Access-Control-Allow-Origin'] = env.SITE_ORIGIN;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Max-Age'] = '7200';
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

// ── who is asking: the sign-in service decides, with the session of the person themself ──
async function askAuth(request, env, path) {
  const auth = request.headers.get('Authorization') || '';
  if (!/^Bearer [\w-]{20,200}$/.test(auth)) throw new Refuse(401, 'signed_out');
  const r = await env.AUTH.fetch(new Request('https://auth.open-x-simulation.com' + path, { headers: { Authorization: auth } }));
  if (r.status === 401) throw new Refuse(401, 'signed_out');
  if (r.status === 403) throw new Refuse(403, 'forbidden');
  if (!r.ok) throw new Error('sign-in service: ' + r.status);
  return r.json();
}
async function team(request, env) {
  const { user } = await askAuth(request, env, '/me');
  if (!user) throw new Refuse(401, 'signed_out');
  if ((user.role !== 'owner' && user.role !== 'admin') || user.status === 'blocked') throw new Refuse(403, 'forbidden');
  return user;
}

// ── who can be written to ──
// One entry per address: { email, name, groups: registered | contact | author, stopped }
async function directory(request, env) {
  const [{ users }, { eois }] = await Promise.all([askAuth(request, env, '/admin/users'), askAuth(request, env, '/admin/eois')]);
  const stops = new Map((await all(env.DB.prepare('SELECT email, why FROM stops'))).map((s) => [s.email.toLowerCase(), s.why]));
  const list = new Map();
  const add = (email, name, group) => {
    email = clean(email, 254);
    if (!EMAIL.test(email)) return;
    const key = email.toLowerCase(), old = list.get(key) || { email, name: '', groups: [], stopped: stops.get(key) || null };
    if (!old.name) old.name = clean(name, 120);
    if (!old.groups.includes(group)) old.groups.push(group);
    list.set(key, old);
  };
  const named = new Map(users.map((u) => [u.id, (u.profile && u.profile.name) || u.name || u.login]));
  for (const u of users) if (u.status !== 'blocked') add((u.profile && u.profile.email) || u.email, named.get(u.id), 'registered');
  for (const e of eois) {
    const authors = Array.isArray(e.authors) ? e.authors : [], at = String(e.contact || '').toLowerCase();
    const who = authors.find((p) => p && String(p.email || '').toLowerCase() === at);
    add(e.contact, who ? who.name : named.get(e.account && e.account.id), 'contact');
    for (const p of authors) if (p) add(p.email, p.name, 'author');
  }
  return [...list.values()].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
}

// ── the letter ──
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const WHY = 'You receive this because you registered at open-x-simulation.com or are named in a dataset submission there. If you want no more of these emails, just reply and say so.';
function letter(kind, body, name) {
  const text = body.replace(/\{name\}/g, () => name);
  const linked = text.split(/(https?:\/\/[^\s<>"，。；）]+[^\s<>"，。；）.,;:!?)])/).map((part, i) => i % 2 ? '<a href="' + esc(part) + '">' + esc(part) + '</a>' : esc(part)).join('');
  const foot = kind === 'reply' ? '' : WHY;
  const html = '<!doctype html><html><body style="margin:0;padding:24px;background:#ffffff;color:#1b2333;font:16px/1.65 Arial,\'PingFang SC\',\'Microsoft YaHei\',sans-serif"><div style="max-width:620px">' +
    linked.split(/\n{2,}/).map((p) => '<p style="margin:0 0 16px">' + p.replace(/\n/g, '<br>') + '</p>').join('') +
    (foot ? '<p style="margin:28px 0 0;padding-top:14px;border-top:1px solid #dde2ec;color:#6a7488;font-size:13px">' + esc(foot) + '</p>' : '') + '</div></body></html>';
  return { html, text: text + (foot ? '\n\n--\n' + foot : '') };
}

// ── sending ──
async function used(env, now) {
  const r = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM recipients WHERE claimed_at >= ?1) + (SELECT COUNT(*) FROM inbox WHERE received_at >= ?1) AS n').bind(today(now)).first();
  return r.n;
}
// Takes the next people of a mail, as many as the day still allows, in one statement so that two calls never take the same.
async function deliver(env, id) {
  if (env.SENDING !== 'on' || !env.RESEND_API_KEY) return;
  const now = Date.now(), batch = 'oxs-' + id + '-' + crypto.randomUUID();
  const taken = await all(env.DB.prepare(
    "UPDATE recipients SET state = 'sending', claimed_at = ?1, batch = ?2 WHERE id IN (SELECT r.id FROM recipients r JOIN mails m ON m.id = r.mail_id " +
    "WHERE m.id = ?3 AND m.state = 'sending' AND r.state = 'waiting' ORDER BY r.id LIMIT (SELECT MAX(0, MIN(100, (SELECT CASE kind WHEN 'group' THEN ?5 ELSE ?6 END FROM mails WHERE id = ?3) " +
    '- (SELECT COUNT(*) FROM recipients WHERE claimed_at >= ?4) - (SELECT COUNT(*) FROM inbox WHERE received_at >= ?4))))) RETURNING id'
  ).bind(now, batch, id, today(now), GROUP_LIMIT, DAY_LIMIT));
  if (taken.length) await post(env, batch, true);
  await finish(env, id);
}
const finish = (env, id) => env.DB.prepare(
  "UPDATE mails SET state = 'done' WHERE id = ? AND state IN ('sending', 'stopped') AND NOT EXISTS (SELECT 1 FROM recipients WHERE mail_id = mails.id AND state IN ('waiting', 'sending'))").bind(id).run();
// One request to Resend. Without a clear answer its people stay 'sending', and tend() repeats it under the same name.
async function post(env, batch, first) {
  const rows = await all(env.DB.prepare(
    "SELECT r.id, r.email, r.name, m.id AS mail_id, m.kind, m.subject, m.body, i.message_id, i.refs FROM recipients r JOIN mails m ON m.id = r.mail_id LEFT JOIN inbox i ON i.id = m.reply_to WHERE r.batch = ? ORDER BY r.id").bind(batch));
  if (!rows.length) return;
  const mail = rows.map((r) => {
    const headers = {};
    if (r.kind === 'group') headers['List-Unsubscribe'] = '<mailto:' + ADDRESS + '?subject=unsubscribe>';
    if (r.message_id) { headers['In-Reply-To'] = r.message_id; headers.References = ((r.refs || '') + ' ' + r.message_id).trim(); }
    return { from: FROM, to: [r.email], reply_to: ADDRESS, subject: r.subject, ...letter(r.kind, r.body, r.name), headers, tags: [{ name: 'oxs_to', value: String(r.id) }] };
  });
  let status = 0, said = null;
  try {
    const r = await fetch(apiOf(env) + '/emails/batch', { method: 'POST', signal: AbortSignal.timeout(20000), body: JSON.stringify(mail),
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': batch } });
    status = r.status; said = await r.json().catch(() => null);
  } catch (e) {}
  const why = clean(said && (said.message || said.name), 300) || 'HTTP ' + status;
  const set = (sql, ...args) => env.DB.prepare("UPDATE recipients SET " + sql + " WHERE batch = ? AND state = 'sending'").bind(...args, batch).run();
  if (status >= 200 && status < 300) return set("state = 'sent'");
  console.error('batch of ' + rows.length + ' not accepted: ' + status + ' ' + clean(said && said.name, 60));
  if (status === 400 || status === 422) return set("state = 'failed', error = ?", why);
  // turned away before anything was sent: back in the queue. Not on a repeat: the first try may have gone through.
  if (first && (status === 401 || status === 403 || status === 429)) {
    await set("state = 'waiting', batch = NULL, claimed_at = NULL");
    if (status !== 429) await env.DB.prepare("UPDATE mails SET state = 'stopped', error = ? WHERE id = ? AND state = 'sending'").bind(why, rows[0].mail_id).run();
  }
}
// Every five minutes: what is unanswered, what waited for another day, and what came in. Nothing is ever deleted here.
async function tend(env) {
  const now = Date.now(), db = env.DB;
  if (env.SENDING === 'on' && env.RESEND_API_KEY) {
    for (const r of await all(db.prepare("SELECT DISTINCT batch FROM recipients WHERE state = 'sending' AND claimed_at < ? AND claimed_at > ? LIMIT 5").bind(now - 2 * MINUTE, now - 20 * HOUR))) await post(env, r.batch, false);
  }
  // Resend forgets the name of a request after 24 hours; repeating it later could send twice
  await db.prepare("UPDATE recipients SET state = 'unknown' WHERE state = 'sending' AND claimed_at <= ?").bind(now - 20 * HOUR).run();
  for (const m of await all(db.prepare("SELECT id FROM mails WHERE state = 'sending' ORDER BY kind = 'group', id LIMIT 5"))) await deliver(env, m.id);
  if (reading(env)) {
    await collect(env);
    // what Resend did not hand out yet: again after 5, 20, 45 ... minutes, for two days
    for (const m of await all(db.prepare('SELECT i.id, i.resend_id, h.thread FROM inbox i JOIN heads h ON h.inbox_id = i.id WHERE h.full = 0 AND i.tries < 24 AND i.received_at + i.tries * i.tries * 300000 <= ? ORDER BY i.tries, i.id LIMIT 5').bind(now))) await again(env, m);
  }
}

// ── what was written ──
const COUNTS = "(SELECT json_group_object(state, n) FROM (SELECT state, COUNT(*) AS n FROM recipients WHERE mail_id = m.id GROUP BY state)) AS counts";
const mailOut = (m) => m && Object.assign({}, m, { counts: JSON.parse(m.counts || '{}') });
const one = async (env, id) => mailOut(await env.DB.prepare('SELECT m.*, ' + COUNTS + ' FROM mails m WHERE m.id = ?').bind(id).first());

async function save(request, env, user) {
  const b = await readBody(request), db = env.DB, now = Date.now();
  const subject = clean(b.subject, 200), body = (typeof b.body === 'string' ? b.body : '').replace(/\r\n?/g, '\n').trim();
  if (!subject || !body || body.length > 20000 || !Array.isArray(b.to)) throw new Refuse(400, 'invalid');
  const known = new Map((await directory(request, env)).map((p) => [p.email.toLowerCase(), p]));
  const asked = [...new Set(b.to.map((e) => String(e).toLowerCase()))], to = asked.map((e) => known.get(e)).filter((p) => p && !p.stopped);
  if (asked.some((e) => !known.has(e))) throw new Refuse(400, 'not_known');
  if (!to.length) throw new Refuse(400, 'nobody');
  const version = await sha256(JSON.stringify([subject, body, to.map((p) => [p.email, p.name])]));
  let id = Number.isInteger(b.id) ? b.id : 0;
  const row = id ? await db.prepare("UPDATE mails SET subject = ?, body = ?, version = ?, by_user = ?, by_name = ? WHERE id = ? AND kind = 'group' AND state = 'draft' RETURNING id").bind(subject, body, version, user.id, user.name || user.login, id).first()
    : await db.prepare("INSERT INTO mails (kind, subject, body, version, by_user, by_name, created_at) VALUES ('group', ?, ?, ?, ?, ?, ?) RETURNING id").bind(subject, body, version, user.id, user.name || user.login, now).first();
  if (!row) throw new Refuse(409, 'sent_already');
  id = row.id;
  const draft = "(SELECT id FROM mails WHERE id = ?1 AND state = 'draft' AND version = ?2)";
  await db.batch([
    db.prepare('DELETE FROM recipients WHERE mail_id = ' + draft).bind(id, version),
    db.prepare("INSERT INTO recipients (mail_id, email, name) SELECT m.id, json_extract(j.value, '$.email'), json_extract(j.value, '$.name') FROM json_each(?3) j, mails m WHERE m.id = " + draft).bind(id, version, JSON.stringify(to.map(({ email, name }) => ({ email, name })))),
  ]);
  return { id, version, count: to.length, left_out: asked.length - to.length, subject, html: letter('group', body, to[0].name).html, first: to[0].email };
}
async function send(request, env, user, id) {
  const b = await readBody(request);
  if (env.SENDING !== 'on' || !env.RESEND_API_KEY) throw new Refuse(503, 'not_set_up');
  const row = await env.DB.prepare(
    "UPDATE mails SET state = 'sending', error = NULL, sent_at = COALESCE(sent_at, ?1), by_user = ?2, by_name = ?3 WHERE id = ?4 AND kind = 'group' AND state IN ('draft', 'stopped') AND version = ?5 " +
    'AND (SELECT COUNT(*) FROM recipients WHERE mail_id = mails.id) = ?6 RETURNING id').bind(Date.now(), user.id, user.name || user.login, id, String(b.version), Number(b.count) || 0).first();
  if (!row) throw new Refuse(409, 'changed');
  await deliver(env, id);
  return { mail: await one(env, id) };
}
// a test or a reply: one person, at once
async function single(env, user, m) {
  if (env.SENDING !== 'on' || !env.RESEND_API_KEY) throw new Refuse(503, 'not_set_up');
  if (await used(env, Date.now()) >= DAY_LIMIT) throw new Refuse(429, 'day_full');
  const now = Date.now(), db = env.DB;
  // the same key twice is a second click on the same button
  const row = await db.prepare("INSERT INTO mails (kind, subject, body, version, state, reply_to, by_user, by_name, created_at, sent_at) SELECT ?1, ?2, ?3, ?4, 'sending', ?5, ?6, ?7, ?8, ?8 WHERE NOT EXISTS (SELECT 1 FROM mails WHERE version = ?4) RETURNING id")
    .bind(m.kind, m.subject, m.body, m.key, m.reply_to || null, user.id, user.name || user.login, now).first();
  if (!row) throw new Refuse(409, 'sent_already');
  await db.prepare('INSERT INTO recipients (mail_id, email, name) VALUES (?, ?, ?)').bind(row.id, m.to, m.name || '').run();
  await deliver(env, row.id);
  const r = await db.prepare('SELECT r.state, r.error, m.error AS why FROM recipients r JOIN mails m ON m.id = r.mail_id WHERE m.id = ?').bind(row.id).first();
  return { to: m.to, state: r.state, error: r.error || r.why };
}
async function test(request, env, user, id) {
  const m = await one(env, id);
  if (!m || m.kind !== 'group') throw new Refuse(404, 'not_found');
  const { profile } = await askAuth(request, env, '/profile'), to = (profile && profile.email) || user.email || '';
  if (!EMAIL.test(to)) throw new Refuse(400, 'no_email');
  return single(env, user, { kind: 'test', subject: '[Test] ' + m.subject, body: m.body, key: crypto.randomUUID(), to, name: (profile && profile.name) || user.name || user.login });
}

// ── what came in ──
// The Inbox at Resend keeps every conversation until somebody deletes it. Here: the list, the words, and whom to answer. This goes through the
// conversations that moved since everything was last read, ten per run. What is left over, or failed, comes next time. One that fails five
// times no longer holds up the others; the page says so.
async function collect(env) {
  const now = Date.now(), db = env.DB, last = await db.prepare("SELECT ok_at FROM health WHERE what = 'inbox'").first(), since = last && last.ok_at ? last.ok_at - HOUR : 0;
  let after = '', wrong = null, failed = 0, left = 10;
  try {
    for (let page = 0, more = true; more && !wrong; page++) {
      if (page >= 20) { wrong = 'more'; break; }
      const r = await read(env, boxOf(env) + '/threads?folders=inbox,archive,spam&limit=100' + (after ? '&after=' + encodeURIComponent(after) : ''));
      if (!r.ok) { wrong = 'HTTP ' + r.status; break; }
      const j = await r.json(), data = Array.isArray(j.data) ? j.data : [], list = data.filter((t) => Date.parse(t.received_at) >= since);
      const seen = new Map((await all(db.prepare("SELECT what, ok_at, error, tries FROM health WHERE what IN (SELECT 'thread:' || value FROM json_each(?))").bind(JSON.stringify(list.map((t) => t.id))))).map((x) => [x.what.slice(7), x]));
      for (const t of list) {
        const at = Date.parse(t.received_at), old = seen.get(t.id) || {}, tries = old.error === String(at) ? old.tries : 0;
        if (old.ok_at === at) continue;
        if (tries >= 5) { failed++; continue; }
        if (!left--) { wrong = 'more'; break; }
        // noted before the try, so that one which breaks this service off is counted too
        await db.prepare('INSERT INTO health (what, error, tries) VALUES (?1, ?2, ?3) ON CONFLICT (what) DO UPDATE SET error = ?2, tries = ?3').bind('thread:' + t.id, String(at), tries + 1).run();
        let ok = false; try { ok = await conversation(env, t.id); } catch (e) { console.error('a conversation was not read: ' + (e && e.name)); }
        if (ok) await db.prepare('UPDATE health SET ok_at = ?, error = NULL, tries = 0 WHERE what = ?').bind(at, 'thread:' + t.id).run(); else failed++;
      }
      more = !!j.has_more && data.length > 0 && list.length === data.length; after = data.length ? String(data[data.length - 1].id) : '';
    }
  } catch (e) { wrong = 'network'; }
  if (!wrong && failed) wrong = 'stuck';
  if (wrong) console.error('inbox not read to the end: ' + wrong);
  await db.prepare("INSERT INTO health (what, ok_at, error) VALUES ('inbox', ?1, ?2) ON CONFLICT (what) DO UPDATE SET ok_at = COALESCE(?1, ok_at), error = ?2").bind(wrong ? null : now, wrong).run();
}
async function conversation(env, thread) {
  for (let after = '', page = 0; page < 10; page++) {
    const r = await read(env, boxOf(env) + '/threads/' + encodeURIComponent(thread) + '/emails?limit=20' + (after ? '&after=' + encodeURIComponent(after) : ''));
    if (!r.ok) return false;
    const j = await r.json(), have = new Set((await all(env.DB.prepare('SELECT resend_id FROM inbox WHERE resend_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(j.data.map((m) => m.id))))).map((m) => m.resend_id));
    for (const m of j.data) if (m.direction === 'inbound' && !have.has(m.id)) await letterIn(env, thread, m);
    if (!j.has_more || !j.data.length) return true;
    after = j.data[j.data.length - 1].id;
  }
  return false;
}
async function again(env, m) {
  await env.DB.prepare('UPDATE inbox SET tries = tries + 1 WHERE id = ?').bind(m.id).run();
  try { const r = await read(env, boxOf(env) + '/threads/' + encodeURIComponent(m.thread) + '/emails/' + encodeURIComponent(m.resend_id)); if (r.ok) await letterIn(env, m.thread, await r.json()); } catch (e) { console.error('letter ' + m.id + ' not read again: ' + (e && e.name)); }
}
// m: as the conversation has it. All address lines and the check of the sender are only in the received email itself; without them a person decides.
async function letterIn(env, thread, m) {
  const db = env.DB; let full = null, over = false;
  try { const r = await read(env, apiOf(env) + '/emails/receiving/' + encodeURIComponent(m.id) + '?html_format=cid'); if (r.ok) full = await r.json(); else over = await aboveQuota(r); } catch (e) {}
  const w = whom(full || { from: m.from, headers: { from: m.from }, reply_to: m.reply_to, to: m.to, cc: m.cc, subject: m.subject }), h = new Map(Object.entries((full && full.headers) || {}).map(([k, v]) => [k.toLowerCase(), v]));
  if (!full) { w.ask.push('pending'); w.answer = null; }
  const files = ((full && full.attachments) || m.attachments || []).slice(0, 200).map((a) => { const name = fileName(a.filename), type = oneLine(a.content_type, 100); return { id: String(a.id), name, type, size: Number(a.size) || 0, inline: a.content_disposition === 'inline', risky: risky(name, type) }; });
  const said = wordsOf(m.text || (full && full.text), m.html || (full && full.html)), refs = clean([].concat(h.get('references') || [])[0], 4000) || null, id = clean(m.message_id, 500) || null;
  // one conversation: what Resend put together, and what answers a letter we have
  const names = (refs || '') + ' ' + clean([].concat(h.get('in-reply-to') || [])[0], 1000), before = await db.prepare('SELECT h.conv FROM heads h WHERE h.thread = ?1 UNION ALL SELECT h.conv FROM inbox i JOIN heads h ON h.inbox_id = i.id WHERE i.message_id IN (SELECT value FROM json_each(?2)) LIMIT 1')
    .bind(thread, JSON.stringify((names.match(/<[^<>\s]{1,500}>/g) || []).slice(0, 50))).first();
  const row = await db.prepare("INSERT INTO inbox (resend_id, sender, answer_to, subject, message_id, received_at) VALUES (?1, '', '', ?2, ?3, ?4) ON CONFLICT (resend_id) DO UPDATE SET subject = ?2 RETURNING id").bind(String(m.id), oneLine(m.subject, 500), id, Math.min(Date.now(), Date.parse(m.received_at) || Date.now())).first();
  await db.batch([
    db.prepare('INSERT INTO heads (inbox_id, thread, conv, full, data) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (inbox_id) DO UPDATE SET full = ?4, data = ?5').bind(row.id, thread, before ? before.conv : row.id, full ? 1 : 0, JSON.stringify({ ask: w.ask, options: w.options, to: w.to, cc: w.cc, via: w.via, over, cut: said.cut })),
    db.prepare('UPDATE inbox SET text = ?, sender = ?, name = ?, answer_to = ?, files = ?, refs = ?, doubtful = ? WHERE id = ?')
      .bind(over && !said.text ? null : said.text, (w.from && w.from.email) || (people(m.from)[0] || { email: '' }).email, w.from ? w.from.name : '', w.answer || '', JSON.stringify(files), refs, w.ask.includes('unproven') ? 1 : 0, row.id),
  ]);
}
const aboveQuota = async (r) => r.status === 403 && ((await r.json().catch(() => null)) || {}).name === 'email_above_quota';
/* Where an answer may go without a question: only if nothing about the letter is odd, and only once somebody has seen with real letters that the
   forwarding leaves the sender and the Reply-To alone (FORWARDING_CHECKED). Until then a person chooses every time. */
function target(env, row) {
  const head = row.head ? JSON.parse(row.head) : { ask: ['pending'], options: [], to: [], cc: [], via: [] };
  if (env.FORWARDING_CHECKED !== 'on') head.ask.push('untested');
  return Object.assign(head, { answer: head.ask.length ? null : row.answer_to || null });
}
// An attachment, or the whole letter as it came, by way of Resend's short-lived link. Nothing of it is kept here.
async function download(request, env, row, file) {
  if (!reading(env)) throw new Refuse(503, 'not_receiving');
  const f = file && JSON.parse(row.files).find((x) => x.id === file), email = apiOf(env) + '/emails/receiving/' + encodeURIComponent(row.resend_id);
  if (file && !f) throw new Refuse(404, 'not_found');
  let r; try { r = await read(env, f ? email + '/attachments/' + encodeURIComponent(f.id) : email + '?html_format=cid'); } catch (e) { throw new Refuse(502, 'file_later'); }
  if (!r.ok) throw r.status === 404 || r.status === 410 ? new Refuse(410, 'file_gone') : new Refuse(502, await aboveQuota(r) ? 'file_quota' : 'file_later');
  const j = await r.json(), link = f ? j.download_url : j.raw && j.raw.download_url; let at = null; try { at = new URL(link); } catch (e) {}
  if (!at) throw new Refuse(410, 'file_gone');
  if (at.protocol !== 'https:' || !/(^|\.)resend\.(com|app)$/.test(at.hostname)) { console.error('link to another place not followed'); throw new Refuse(502, 'file_later'); }
  let got; try { got = await fetch(at.href, { redirect: 'manual' }); } catch (e) { throw new Refuse(502, 'file_later'); }
  if (got.status !== 200) throw got.status === 404 || got.status === 410 ? new Refuse(410, 'file_gone') : new Refuse(502, 'file_later');
  const out = reply(request, env, null), name = (f ? f.name : 'oxs-' + row.id + '.eml') || 'attachment';
  out.headers.set('Content-Type', 'application/octet-stream'); out.headers.set('Content-Security-Policy', "sandbox; default-src 'none'");
  out.headers.set('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(name.toWellFormed ? name.toWellFormed() : name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16)));
  return new Response(got.body, { headers: out.headers });
}
// Resend signs "<id>.<time>.<body>" (Svix).
async function signed(request, env, raw) {
  const id = request.headers.get('svix-id') || '', at = request.headers.get('svix-timestamp') || '', sent = (request.headers.get('svix-signature') || '').split(' ');
  if (!id || !/^\d{1,12}$/.test(at) || Math.abs(Date.now() / 1000 - at) > 300) return false;
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(env.RESEND_HOOK_SECRET.replace(/^whsec_/, '')), (c) => c.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const s of sent) {
    if (!s.startsWith('v1,')) continue;
    let mac; try { mac = Uint8Array.from(atob(s.slice(3)), (c) => c.charCodeAt(0)); } catch (e) { continue; }
    if (await crypto.subtle.verify('HMAC', key, mac, new TextEncoder().encode(id + '.' + at + '.' + raw))) return true;
  }
  return false;
}
async function hook(request, env) {
  if (!env.RESEND_HOOK_SECRET) throw new Refuse(503, 'not_set_up');
  const raw = await request.text();
  if (raw.length > 1000000 || !await signed(request, env, raw)) throw new Refuse(401, 'signature');
  const ev = JSON.parse(raw), d = ev.data || {}, db = env.DB, now = Date.now();
  if (ev.type === 'inbox.email.received') { if (reading(env)) await collect(env); return { ok: true }; }        // only makes it quicker
  const to = Number(d.tags && d.tags.oxs_to), state = { 'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.complained': 'complained', 'email.failed': 'failed', 'email.suppressed': 'bounced' }[ev.type];
  if (!to || !state) return { ok: true };
  // reports may come twice and out of order: a complaint stands, and "delivered" does not undo a bounce
  const row = await db.prepare("UPDATE recipients SET state = ?1, error = COALESCE(?2, error) WHERE id = ?3 AND state != 'complained' AND NOT (?1 = 'delivered' AND state IN ('bounced', 'failed')) RETURNING email, mail_id")
    .bind(state, clean((d.bounce && d.bounce.message) || (d.failed && d.failed.reason), 300) || null, to).first();
  if (row && (state === 'bounced' || state === 'complained')) await db.prepare('INSERT INTO stops (email, why, created_at) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING').bind(row.email, state, now).run();
  if (row) await finish(env, row.mail_id);
  return { ok: true };
}

async function route(request, env, method, path) {
  let m;
  if (method === 'GET' && path === '/') return { service: 'oxs-mail' };
  if (method === 'POST' && path === '/hook') return hook(request, env);
  const user = await team(request, env), db = env.DB;
  if (method === 'GET' && path === '/status') {
    return { sending: env.SENDING === 'on' && !!env.RESEND_API_KEY, receiving: reading(env), checked: env.FORWARDING_CHECKED === 'on', reports: !!env.RESEND_HOOK_SECRET, inbox: reading(env) ? await db.prepare("SELECT ok_at, error FROM health WHERE what = 'inbox'").first() : null, used: await used(env, Date.now()), limit: DAY_LIMIT, group_limit: GROUP_LIMIT,
      over: (await db.prepare("SELECT COUNT(*) AS n FROM heads h JOIN inbox i ON i.id = h.inbox_id WHERE h.full = 0 AND json_extract(h.data, '$.over')").first()).n,
      unread: (await db.prepare('SELECT COUNT(*) AS n FROM inbox WHERE read_at IS NULL').first()).n };
  }
  if (method === 'GET' && path === '/people') return { people: await directory(request, env) };
  if (method === 'GET' && path === '/mails') return { mails: (await all(db.prepare('SELECT m.id, m.kind, m.subject, m.state, m.error, m.by_name, m.created_at, m.sent_at, m.reply_to, ' + COUNTS + ", (SELECT email FROM recipients WHERE mail_id = m.id LIMIT 1) AS first FROM mails m WHERE m.kind != 'test' ORDER BY COALESCE(m.sent_at, m.created_at) DESC LIMIT 200"))).map(mailOut) };
  if (method === 'POST' && path === '/mails') return save(request, env, user);
  if ((m = /^\/mails\/(\d{1,12})(?:\/(test|send|stop))?$/.exec(path))) {
    const id = +m[1];
    if (method === 'GET' && !m[2]) {
      const mail = await one(env, id);
      if (!mail) throw new Refuse(404, 'not_found');
      return { mail, to: await all(db.prepare('SELECT email, name, state, error FROM recipients WHERE mail_id = ? ORDER BY id').bind(id)) };
    }
    if (method === 'DELETE' && !m[2]) {
      if (!await db.prepare("DELETE FROM mails WHERE id = ? AND state = 'draft' RETURNING id").bind(id).first()) throw new Refuse(409, 'sent_already');
      await db.prepare('DELETE FROM recipients WHERE mail_id = ?').bind(id).run();
      return { ok: true };
    }
    if (method === 'POST' && m[2] === 'test') return test(request, env, user, id);
    if (method === 'POST' && m[2] === 'send') return send(request, env, user, id);
    if (method === 'POST' && m[2] === 'stop') {
      await db.prepare("UPDATE mails SET state = 'stopped' WHERE id = ? AND state = 'sending'").bind(id).run();
      await finish(env, id);
      return { mail: await one(env, id) };
    }
  }
  if (method === 'GET' && path === '/inbox') return { inbox: await all(db.prepare("SELECT i.id, h.conv, i.sender, i.name, i.subject, substr(i.text, 1, 140) AS start, i.received_at, i.read_at, i.files != '[]' AS files, json_extract(h.data, '$.over') AS over, EXISTS (SELECT 1 FROM mails WHERE reply_to = i.id) AS answered FROM inbox i LEFT JOIN heads h ON h.inbox_id = i.id ORDER BY i.received_at DESC, i.id DESC LIMIT 300")) };
  if ((m = /^\/inbox\/(\d{1,12})(\/reply|\/original|\/file\/([\w-]{1,80}))?$/.exec(path))) {
    const find = () => db.prepare('SELECT i.*, h.data AS head, h.conv, h.thread, h.full, (SELECT why FROM stops WHERE email = i.sender) AS stopped FROM inbox i LEFT JOIN heads h ON h.inbox_id = i.id WHERE i.id = ?').bind(+m[1]).first();
    let row = await find();
    if (!row) throw new Refuse(404, 'not_found');
    if (method === 'GET' && m[2] && m[2] !== '/reply') return download(request, env, row, m[3]);
    if (method === 'GET' && !m[2]) {
      if (row.full === 0 && reading(env)) { await again(env, row); row = await find(); }
      const conv = row.conv || row.id, near = await all(db.prepare('SELECT i.*, h.data AS head FROM inbox i JOIN heads h ON h.inbox_id = i.id WHERE h.conv = ? ORDER BY i.received_at DESC, i.id DESC LIMIT 50').bind(conv));
      await db.prepare('UPDATE inbox SET read_at = ?1 WHERE read_at IS NULL AND (id = ?2 OR id IN (SELECT inbox_id FROM heads WHERE conv = ?3))').bind(Date.now(), row.id, conv).run();
      const show = (x) => { const t = target(env, x), whole = x.id === row.id; return { id: x.id, sender: x.sender, name: x.name, subject: x.subject, text: x.text === null || whole ? x.text : x.text.slice(0, 8000), short: !whole && !!x.text && x.text.length > 8000, cut: !!t.cut, over: !!t.over, received_at: x.received_at, files: JSON.parse(x.files), ask: t.ask, answer_to: t.answer, options: t.options, to: t.to, cc: t.cc }; };
      return { letter: { ...show(row), stopped: row.stopped }, conversation: near.reverse().map(show),
        replies: await all(db.prepare('SELECT m.id, m.reply_to, m.body, m.by_name, m.sent_at, r.email AS "to", r.state, COALESCE(r.error, m.error) AS error FROM mails m JOIN recipients r ON r.mail_id = m.id WHERE m.reply_to = ?1 OR m.reply_to IN (SELECT inbox_id FROM heads WHERE conv = ?2) ORDER BY m.id').bind(row.id, conv)) };
    }
    if (method === 'POST' && m[2] === '/reply') {
      const b = await readBody(request), body = (typeof b.body === 'string' ? b.body : '').replace(/\r\n?/g, '\n').trim();
      if (!body || body.length > 20000 || !/^[\w-]{16,64}$/.test(b.key || '')) throw new Refuse(400, 'invalid');
      // the page names the address it showed: the one that is certain, or one a person has chosen
      const to = clean(b.to, 254), t = target(env, row);
      if (!EMAIL.test(to)) throw new Refuse(400, 'no_email');
      if (unanswerable(to) || t.via.includes(to.toLowerCase())) throw new Refuse(400, 'goes_round');
      if (t.answer ? to !== t.answer : b.confirmed !== true) throw new Refuse(409, 'confirm');
      return single(env, user, { kind: 'reply', subject: /^\s*(re|回复|答复)\s*[:：]/i.test(row.subject) ? row.subject : 'Re: ' + row.subject, body, key: b.key, to, name: to === row.sender ? row.name : '', reply_to: row.id });
    }
  }
  if (method === 'POST' && path === '/stops') {
    const b = await readBody(request), email = clean(b.email, 254);
    if (!EMAIL.test(email) || typeof b.on !== 'boolean') throw new Refuse(400, 'invalid');
    if (b.on) await db.prepare("INSERT INTO stops (email, why, created_at) VALUES (?, 'asked', ?) ON CONFLICT (email) DO NOTHING").bind(email, Date.now()).run();
    else await db.prepare('DELETE FROM stops WHERE email = ?').bind(email).run();
    return { ok: true };
  }
  throw new Refuse(404, 'not_found');
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === 'OPTIONS') return reply(request, env, null, 204);
    try {
      const out = await route(request, env, request.method, path);
      return out instanceof Response ? out : reply(request, env, out);
    } catch (e) {
      if (e instanceof Refuse) return reply(request, env, e.body, e.status);
      console.error(request.method + ' ' + path + ' failed: ' + (e && e.message));
      return reply(request, env, { error: 'server' }, 500);
    }
  },
  async scheduled(event, env) { await tend(env); },
};
