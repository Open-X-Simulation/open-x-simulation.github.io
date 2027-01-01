/* OXS mail desk: what the team's mail page (mail.html) talks to. Sends with Resend as contact@open-x-simulation.com and
   keeps what Resend received for us.

     GET  /status                      what is set up, and how much of the day's limit is used
     GET  /people                      who can be written to: accounts, and the contacts and authors of submissions
     GET  /mails, /mails/<id>          what was written
     POST /mails                       save a draft (with an id: replace it); answers the preview and its version
     POST /mails/<id>/test             send it to oneself
     POST /mails/<id>/send|stop        send exactly the version that was previewed (or go on after a stop); stop
     DELETE /mails/<id>                throw a draft away
     GET  /inbox, /inbox/<id>          what came in; opening a letter marks it as read
     POST /inbox/<id>/reply
     POST /stops                       { email, on }: no more group emails to this address, or again
     POST /hook                        Resend reports what became of an email, or that one came in. Signed, no session.

   Everything but /hook asks the sign-in service on every call whether the session belongs to the organising team. The
   page names neither the sender nor the key, and group emails only go to addresses the database knows. */

const ADDRESS = 'contact@open-x-simulation.com', FROM = 'Open X-Simulation <' + ADDRESS + '>';
const DAY_LIMIT = 100;              // Resend's free plan, sent and received together, per UTC day
const GROUP_LIMIT = 90;             // group emails leave the rest of it for replies
const KEEP_DAYS = 180;
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const apiOf = (env) => env.RESEND || 'https://api.resend.com';           // another one only in the tests
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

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
// Every five minutes: what is unanswered, what waited for another day, letters without their text, and what is too old.
async function tend(env) {
  const now = Date.now(), db = env.DB;
  if (env.SENDING === 'on' && env.RESEND_API_KEY) {
    for (const r of await all(db.prepare("SELECT DISTINCT batch FROM recipients WHERE state = 'sending' AND claimed_at < ? AND claimed_at > ? LIMIT 5").bind(now - 2 * MINUTE, now - 20 * HOUR))) await post(env, r.batch, false);
  }
  // Resend forgets the name of a request after 24 hours; repeating it later could send twice
  await db.prepare("UPDATE recipients SET state = 'unknown' WHERE state = 'sending' AND claimed_at <= ?").bind(now - 20 * HOUR).run();
  for (const m of await all(db.prepare("SELECT id FROM mails WHERE state = 'sending' ORDER BY kind = 'group', id LIMIT 5"))) await deliver(env, m.id);
  if (env.RESEND_READ_KEY) for (const m of await all(db.prepare('SELECT id, resend_id FROM inbox WHERE text IS NULL AND tries < 20 ORDER BY id LIMIT 10'))) await fetchLetter(env, m);
  await db.prepare('DELETE FROM inbox WHERE received_at < ?').bind(now - KEEP_DAYS * DAY).run();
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
async function fetchLetter(env, m) {
  await env.DB.prepare('UPDATE inbox SET tries = tries + 1 WHERE id = ?').bind(m.id).run();
  try {
    const r = await fetch(apiOf(env) + '/emails/receiving/' + encodeURIComponent(m.resend_id) + '?html_format=cid', { signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + env.RESEND_READ_KEY } });
    if (!r.ok) { console.error('letter ' + m.id + ' not fetched: ' + r.status); return; }
    const j = await r.json(), h = j.headers || {}, from = clean(h.from, 400), named = /^"?([^"<]*?)"?\s*<[^>]+>$/.exec(from);
    const answer = (Array.isArray(j.reply_to) ? j.reply_to : []).map((a) => (/<([^>]+)>/.exec(a) || [0, a])[1].trim()).find((a) => EMAIL.test(a));
    const text = (j.text || plain(j.html || '')).slice(0, 100000);
    await env.DB.prepare('UPDATE inbox SET text = ?, name = ?, answer_to = COALESCE(?, answer_to), files = ?, refs = ?, message_id = COALESCE(?, message_id), doubtful = ? WHERE id = ?')
      .bind(text, clean(named && named[1], 120), answer || null, JSON.stringify((j.attachments || []).map((a) => clean(a.filename, 200)).filter(Boolean)),
        clean(h.references, 4000) || null, clean(j.message_id, 500) || null, j.authentication && j.authentication.dmarc === 'fail' ? 1 : 0, m.id).run();
  } catch (e) { console.error('letter ' + m.id + ' not fetched: ' + (e && e.name)); }
}
// The words of a letter that came as HTML only. It is shown as text, so nothing in it can run or load.
function plain(html) {
  return html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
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
  if (ev.type === 'email.received') {
    const sender = clean((/<([^>]+)>/.exec(d.from) || [0, d.from])[1], 254);
    const row = await db.prepare("INSERT INTO inbox (resend_id, sender, answer_to, subject, message_id, received_at) VALUES (?1, ?2, ?2, ?3, ?4, ?5) ON CONFLICT (resend_id) DO NOTHING RETURNING id, resend_id")
      .bind(String(d.email_id), sender, clean(d.subject, 500), clean(d.message_id, 500) || null, now).first();
    if (row && env.RESEND_READ_KEY) await fetchLetter(env, row);
    return { ok: true };
  }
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
    return { sending: env.SENDING === 'on' && !!env.RESEND_API_KEY, receiving: !!(env.RESEND_HOOK_SECRET && env.RESEND_READ_KEY), used: await used(env, Date.now()), limit: DAY_LIMIT, group_limit: GROUP_LIMIT,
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
  if (method === 'GET' && path === '/inbox') return { inbox: await all(db.prepare("SELECT id, sender, name, subject, substr(text, 1, 140) AS start, received_at, read_at, EXISTS (SELECT 1 FROM mails WHERE reply_to = inbox.id) AS answered FROM inbox ORDER BY received_at DESC LIMIT 300")) };
  if ((m = /^\/inbox\/(\d{1,12})(\/reply)?$/.exec(path))) {
    const row = await db.prepare('SELECT i.*, (SELECT why FROM stops WHERE email = i.sender) AS stopped FROM inbox i WHERE i.id = ?').bind(+m[1]).first();
    if (!row) throw new Refuse(404, 'not_found');
    if (method === 'GET' && !m[2]) {
      await db.prepare('UPDATE inbox SET read_at = ? WHERE id = ? AND read_at IS NULL').bind(Date.now(), row.id).run();
      const { id, sender, name, answer_to, subject, text, doubtful, received_at, stopped } = row;
      return { letter: { id, sender, name, answer_to, subject, text, doubtful: !!doubtful, received_at, stopped, files: JSON.parse(row.files) },
        replies: await all(db.prepare('SELECT m.id, m.body, m.by_name, m.sent_at, r.state, COALESCE(r.error, m.error) AS error FROM mails m JOIN recipients r ON r.mail_id = m.id WHERE m.reply_to = ? ORDER BY m.id').bind(id)) };
    }
    if (method === 'POST' && m[2]) {
      const b = await readBody(request), body = (typeof b.body === 'string' ? b.body : '').replace(/\r\n?/g, '\n').trim();
      if (!body || body.length > 20000 || !/^[\w-]{16,64}$/.test(b.key || '')) throw new Refuse(400, 'invalid');
      if (!EMAIL.test(row.answer_to)) throw new Refuse(400, 'no_email');
      return single(env, user, { kind: 'reply', subject: /^\s*(re|回复|答复)\s*[:：]/i.test(row.subject) ? row.subject : 'Re: ' + row.subject, body, key: b.key, to: row.answer_to, name: row.name, reply_to: row.id });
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
      return reply(request, env, await route(request, env, request.method, path));
    } catch (e) {
      if (e instanceof Refuse) return reply(request, env, e.body, e.status);
      console.error(request.method + ' ' + path + ' failed: ' + (e && e.message));
      return reply(request, env, { error: 'server' }, 500);
    }
  },
  async scheduled(event, env) { await tend(env); },
};
