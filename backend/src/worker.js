/* OXS sign-in service: a Cloudflare Worker with a D1 database behind it.

   The site itself is static, so this is the one place that can hold the OAuth client secrets. It does four things:

     GET  /login/<provider>     send the browser to GitHub or ModelScope
     GET  /callback/<provider>  the provider sends the browser back here; we look up who it is and record them
     POST /session              the site trades the one-time code it was handed for a session token
     GET  /me, POST /logout     who a session token belongs to; end the session
     GET  /providers            which providers are set up (the login page asks before it enables its buttons)
     GET  /stages               the five stages of contributing and which of them are open
     GET/POST /eois, PUT/DELETE /eois/<id>   a signed-in contributor's submissions (stage 1: the expression of interest);
                                GET also returns the messages the team left them (notices)
     POST /notices/<id>/read    the contributor has seen a message
     DELETE /admin/eois/<id>    the team removes a submission; its owner gets a message, with the reason if one is given
     GET|PUT /profile                        what the signed-in person says about themself (all optional)
     GET  /admin/eois, /admin/users          everything that was filed and everybody who registered: organising team only
     POST /admin/roles                       an owner lets a registered person into the admin pages, or takes that away

   Who is on the organising team is the `roles` table: 'owner' (set by hand in the database, see README.md) or 'admin'
   (given by an owner). It is checked here on every call; the admin page itself holds no data.

   How a sign-in is tied to the browser that started it: the site makes a random verifier, keeps it, and sends only its
   SHA-256 (the challenge) along to /login. The challenge travels inside the signed state, and the one-time code we hand
   back can only be traded in together with the verifier. A link prepared by somebody else therefore cannot sign a
   visitor in to somebody else's account, and the session token never appears in an address.

   Settings (wrangler.toml [vars] and `wrangler secret put`):
     SITE_ORIGIN                the site, e.g. https://open-x-simulation.com
     DEV_ORIGINS                optional, comma separated extra origins for local work, e.g. http://localhost:8788
     STATE_SECRET               any long random string
     GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET
     MODELSCOPE_CLIENT_ID / MODELSCOPE_CLIENT_SECRET
     STAGE1_OPENS, STAGE1_CLOSES, STAGE2_OPENS, ... STAGE5_CLOSES
                                optional dates, YYYY-MM-DD, counted in UTC. A stage is open from the start of its OPENS
                                day to the end of its CLOSES day; without OPENS it is not open yet, without CLOSES it
                                stays open.
   A provider with no client id and secret is simply reported as not available. */

const SESSION_DAYS = 30;
const STATE_MINUTES = 10;     // time allowed on the provider's page
const GRANT_SECONDS = 120;    // time the one-time code stays valid
const UA = 'oxs-auth';
// In order; stage n is set by STAGEn_OPENS / STAGEn_CLOSES. Expression of interest, pre-submission check, data
// submission, data verification, authorship confirmation.
const STAGES = ['eoi', 'precheck', 'submission', 'verification', 'authorship'];
const EOIS_PER_USER = 20;

const PROVIDERS = {
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
    keys: (env) => [env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET],
    profile: githubProfile,
  },
  // Endpoints as published at https://www.modelscope.cn/.well-known/openid-configuration
  modelscope: {
    authorize: 'https://www.modelscope.cn/oauth/authorize',
    token: 'https://www.modelscope.cn/oauth/token',
    scope: 'openid profile',
    keys: (env) => [env.MODELSCOPE_CLIENT_ID, env.MODELSCOPE_CLIENT_SECRET],
    profile: modelscopeProfile,
  },
};

class Fail extends Error {
  constructor(code, detail) { super(detail || code); this.code = code; }
}

// ── small helpers ──
const enc = new TextEncoder();
function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(text) {
  return atob(text.replace(/-/g, '+').replace(/_/g, '/'));
}
function random(n) {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}
async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}
async function sha256hex(text) {
  return Array.from(await sha256(text), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function text(v, max) {
  return typeof v === 'string' && v ? v.slice(0, max) : null;
}

function origins(env) {
  const list = [env.SITE_ORIGIN].concat((env.DEV_ORIGINS || '').split(','));
  return list.map((s) => (s || '').trim().replace(/\/+$/, '')).filter(Boolean);
}
function configured(name, env) {
  const p = PROVIDERS[name];
  if (!p || !env.STATE_SECRET) return false;
  const [id, secret] = p.keys(env);
  return !!(id && secret);
}

// ── answers ──
function cors(request, env) {
  const o = request.headers.get('Origin');
  const h = { Vary: 'Origin' };
  if (o && origins(env).includes(o)) {
    h['Access-Control-Allow-Origin'] = o;
    h['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}
function json(request, env, body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors(request, env)),
  });
}
function redirect(to) {
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

// ── state: what we remember across the trip to the provider, signed so that it cannot be altered ──
async function makeState(env, data) {
  const body = b64url(enc.encode(JSON.stringify(data)));
  return body + '.' + (await sign(env.STATE_SECRET, body));
}
async function readState(env, state) {
  const [body, mac] = String(state || '').split('.');
  if (!body || !mac || !same(mac, await sign(env.STATE_SECRET, body))) return null;
  try { return JSON.parse(unb64url(body)); } catch (e) { return null; }
}

// ── providers ──
async function exchange(p, env, code, redirectUri) {
  const [id, secret] = p.keys(env);
  const r = await fetch(p.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': UA },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: code, redirect_uri: redirectUri, client_id: id, client_secret: secret }),
  });
  // both providers can answer 200 with an error inside
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error || !j.access_token) {
    throw new Fail('provider', 'token exchange: ' + r.status + ' ' + ((j && (j.error_description || j.error)) || 'no token'));
  }
  return j.access_token;
}
async function ask(url, token) {
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'User-Agent': UA } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new Fail('provider', url + ': ' + r.status);
  return j;
}
async function githubProfile(token) {
  const u = await ask('https://api.github.com/user', token);
  let email = text(u.email, 254);
  // the address on the profile is optional; the verified primary one is the reliable contact
  const list = await ask('https://api.github.com/user/emails', token).catch(() => null);
  if (Array.isArray(list)) {
    const main = list.find((e) => e && e.primary && e.verified) || list.find((e) => e && e.verified);
    if (main) email = text(main.email, 254);
  }
  return { id: u.id, login: u.login, name: u.name, email: email, avatar: u.avatar_url };
}
async function modelscopeProfile(token) {
  const u = await ask('https://www.modelscope.cn/oauth/userinfo', token);
  return { id: u.sub, login: u.preferred_username || u.name, name: u.name, email: u.email, avatar: u.picture };
}

// ── database ──
const USER_COLUMNS = 'u.id, u.provider, u.login, u.name, u.email, u.avatar, u.status, u.created_at, (SELECT role FROM roles r WHERE r.user_id = u.id) AS role';

async function saveUser(db, provider, u, now) {
  const id = u.id === undefined || u.id === null ? '' : String(u.id).slice(0, 190);
  const login = text(u.login, 190);
  if (!id || !login) throw new Fail('provider', 'profile without id or name');
  return db.prepare(
    'INSERT INTO users (provider, provider_id, login, name, email, avatar, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT (provider, provider_id) DO UPDATE SET login = excluded.login, name = excluded.name, ' +
    'email = COALESCE(excluded.email, users.email), avatar = excluded.avatar, last_login_at = excluded.last_login_at ' +
    'RETURNING id'
  ).bind(provider, id, login, text(u.name, 190), text(u.email, 254), text(u.avatar, 500), now, now).first();
}
async function userOf(request, env) {
  const m = /^Bearer ([\w-]{20,200})$/.exec(request.headers.get('Authorization') || '');
  if (!m) return null;
  const hash = await sha256hex(m[1]);
  const user = await env.DB.prepare(
    'SELECT ' + USER_COLUMNS + ' FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'
  ).bind(hash, Date.now()).first();
  return user ? { user: user, hash: hash } : null;
}

// ── routes ──
async function login(request, env, url, name) {
  const from = origins(env).includes(url.searchParams.get('from')) ? url.searchParams.get('from') : origins(env)[0];
  if (!configured(name, env)) return redirect(from + '/login.html#error=unavailable');
  const challenge = url.searchParams.get('challenge') || '';
  if (!/^[\w-]{43}$/.test(challenge)) return redirect(from + '/login.html#error=browser');
  const p = PROVIDERS[name];
  const state = await makeState(env, { p: name, c: challenge, o: from, e: Date.now() + STATE_MINUTES * 60000 });
  const to = new URL(p.authorize);
  to.search = new URLSearchParams({
    client_id: p.keys(env)[0], redirect_uri: url.origin + '/callback/' + name, response_type: 'code', scope: p.scope, state: state,
  }).toString();
  return redirect(to.toString());
}

async function callback(request, env, url, name) {
  const home = origins(env)[0];
  if (!configured(name, env)) return redirect(home + '/login.html#error=unavailable');
  const st = await readState(env, url.searchParams.get('state'));
  if (!st || st.p !== name || !origins(env).includes(st.o)) return redirect(home + '/login.html#error=expired');
  const back = st.o + '/login.html#error=';
  if (!(st.e > Date.now())) return redirect(back + 'expired');
  if (url.searchParams.get('error')) return redirect(back + 'denied');
  const code = url.searchParams.get('code');
  if (!code) return redirect(back + 'expired');
  try {
    const p = PROVIDERS[name];
    const token = await exchange(p, env, code, url.origin + '/callback/' + name);
    const profile = await p.profile(token);
    const now = Date.now();
    const user = await saveUser(env.DB, name, profile, now);
    const grant = random(32);
    await env.DB.prepare('DELETE FROM grants WHERE expires_at < ?').bind(now).run();
    await env.DB.prepare('INSERT INTO grants (code_hash, user_id, challenge, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256hex(grant), user.id, st.c, now + GRANT_SECONDS * 1000).run();
    return redirect(st.o + '/portal.html#code=' + grant);
  } catch (e) {
    console.error('sign-in with ' + name + ' failed: ' + (e && e.message));
    return redirect(back + (e instanceof Fail ? e.code : 'server'));
  }
}

async function session(request, env) {
  const body = await request.json().catch(() => null);
  const code = body && typeof body.code === 'string' ? body.code : '';
  const verifier = body && typeof body.verifier === 'string' ? body.verifier : '';
  if (!/^[\w-]{20,200}$/.test(code) || !/^[\w-]{20,200}$/.test(verifier)) return json(request, env, { error: 'invalid' }, 400);
  const now = Date.now();
  // a code works once: it is removed as it is read
  const grant = await env.DB.prepare('DELETE FROM grants WHERE code_hash = ? RETURNING user_id, challenge, expires_at')
    .bind(await sha256hex(code)).first();
  if (!grant || !(grant.expires_at > now) || !same(grant.challenge, b64url(await sha256(verifier)))) {
    return json(request, env, { error: 'invalid' }, 400);
  }
  const token = random(32), hash = await sha256hex(token), expires = now + SESSION_DAYS * 86400000;
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(hash, grant.user_id, now, expires).run();
  const user = await env.DB.prepare('SELECT ' + USER_COLUMNS + ' FROM users u WHERE u.id = ?').bind(grant.user_id).first();
  return json(request, env, { token: token, expires_at: expires, user: user });
}

// ── stages ──
function dayStart(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim());
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(t).getUTCDate() === +m[3] ? t : null;   // refuses 2027-02-31
}
function stages(env) {
  const now = Date.now();
  return STAGES.map((key, i) => {
    const opens = dayStart(env['STAGE' + (i + 1) + '_OPENS']), closes = dayStart(env['STAGE' + (i + 1) + '_CLOSES']);
    let state = 'upcoming';
    if (opens !== null && now >= opens) state = closes !== null && now >= closes + 86400000 ? 'closed' : 'open';
    return { key: key, state: state, opens: opens === null ? null : new Date(opens).toISOString().slice(0, 10),
             closes: closes === null ? null : new Date(closes).toISOString().slice(0, 10) };
  });
}

// ── expressions of interest ──
// What the form may contain. `list` fields are lists of short strings; the rest are text.
const EOI_FIELDS = {
  dataset_name: { max: 80, required: true },
  affiliation: { max: 300, required: true },
  contact: { max: 254, required: true, email: true },         // an address to reach the team on (a phone number until 2026-12-08: old entries may hold one)
  sim_type: { list: true, required: true },                   // the simulators the data comes from
  description: { max: 2000, required: true },
  authors: { people: true },                                  // one entry per person: name, email, OpenReview ID
};
const PERSON_FIELDS = { name: { max: 120, required: true }, email: { max: 254, required: true, email: true }, openreview: { max: 120 } };
const AUTHORS_MAX = 5;
// One piece of text against its rule: [the tidied value, what is wrong with it or null].
function readText(v, rule) {
  v = typeof v === 'string' ? v.trim() : '';
  const why = v.length > rule.max ? 'too_long'
    : rule.required && !v ? 'required'
    : v && rule.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? 'invalid' : null;
  return [v, why];
}
// A problem with one person is reported as 'authors.<row>.<field>', the row being its place in what was sent.
function readEoi(body) {
  const data = {}, errors = {};
  if (!body || typeof body !== 'object') return { errors: { form: 'invalid' } };
  for (const [name, rule] of Object.entries(EOI_FIELDS)) {
    if (rule.people) {
      const people = [];
      (Array.isArray(body[name]) ? body[name] : []).slice(0, 200).forEach((row, i) => {
        if (!row || typeof row !== 'object') return;
        const person = {}, wrong = {};
        for (const [k, r] of Object.entries(PERSON_FIELDS)) {
          const [v, why] = readText(row[k], r);
          person[k] = v;
          if (why) wrong[name + '.' + i + '.' + k] = why;
        }
        if (!Object.values(person).some(Boolean)) return;      // a row left empty is not a person
        Object.assign(errors, wrong);
        people.push(person);
      });
      if (!people.length) errors[name] = 'required';
      else if (people.length > AUTHORS_MAX) errors[name] = 'too_many';
      data[name] = people;
    } else if (rule.list) {
      let v = Array.isArray(body[name]) ? body[name].filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, 60)).filter(Boolean) : [];
      v = Array.from(new Set(v)).slice(0, 20);
      if (rule.required && !v.length) errors[name] = 'required';
      data[name] = v;
    } else {
      const [v, why] = readText(body[name], rule);
      if (why) errors[name] = why;
      data[name] = v;
    }
  }
  return Object.keys(errors).length ? { errors: errors } : { data: data };
}
function eoiOut(row) {
  let data = {};
  try { data = JSON.parse(row.data); } catch (e) {}
  return Object.assign(data, { id: row.id, created_at: row.created_at, updated_at: row.updated_at });
}
async function eois(request, env, method, id) {
  const s = await userOf(request, env);
  if (!s) return json(request, env, { error: 'signed_out' }, 401);
  const db = env.DB, uid = s.user.id;
  if (method === 'GET') {
    const r = await db.prepare('SELECT id, data, created_at, updated_at FROM eois WHERE user_id = ? ORDER BY id').bind(uid).all();
    return json(request, env, { eois: (r.results || []).map(eoiOut), stages: stages(env), profile: await profileOf(db, uid), notices: await noticesOf(db, uid) });
  }
  // everything below changes something, which is only possible while stage 1 is open
  if (stages(env)[0].state !== 'open') return json(request, env, { error: 'closed' }, 403);
  if (method === 'DELETE') {
    const r = await db.prepare('DELETE FROM eois WHERE id = ? AND user_id = ? RETURNING id').bind(id, uid).first();
    return r ? json(request, env, { ok: true }) : json(request, env, { error: 'not_found' }, 404);
  }
  const form = readEoi(await request.json().catch(() => null));
  if (form.errors) return json(request, env, { error: 'invalid', fields: form.errors }, 400);
  const now = Date.now(), text = JSON.stringify(form.data);
  if (method === 'PUT') {
    const row = await db.prepare('UPDATE eois SET dataset_name = ?, data = ?, updated_at = ? WHERE id = ? AND user_id = ? RETURNING id, data, created_at, updated_at')
      .bind(form.data.dataset_name, text, now, id, uid).first();
    return row ? json(request, env, { eoi: eoiOut(row) }) : json(request, env, { error: 'not_found' }, 404);
  }
  const n = await db.prepare('SELECT COUNT(*) AS n FROM eois WHERE user_id = ?').bind(uid).first();
  if (n && n.n >= EOIS_PER_USER) return json(request, env, { error: 'too_many' }, 400);
  const row = await db.prepare('INSERT INTO eois (user_id, dataset_name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id, data, created_at, updated_at')
    .bind(uid, form.data.dataset_name, text, now, now).first();
  return json(request, env, { eoi: eoiOut(row) }, 201);
}

// ── the profile: a contributor's own details ──
const PROFILE_FIELDS = { name: { max: 120 }, email: { max: 254, email: true }, affiliation: { max: 300 }, openreview: { max: 120 } };
function profileOut(stored) {
  let data = {};
  try { data = JSON.parse(stored || '{}') || {}; } catch (e) {}
  const out = {};
  for (const k of Object.keys(PROFILE_FIELDS)) out[k] = typeof data[k] === 'string' ? data[k] : '';
  return out;
}
async function profileOf(db, uid) {
  const row = await db.prepare('SELECT data FROM profiles WHERE user_id = ?').bind(uid).first();
  return profileOut(row && row.data);
}
async function profile(request, env, method) {
  const s = await userOf(request, env);
  if (!s) return json(request, env, { error: 'signed_out' }, 401);
  const db = env.DB, uid = s.user.id;
  if (method === 'GET') return json(request, env, { profile: await profileOf(db, uid) });
  const body = await request.json().catch(() => null), data = {}, errors = {};
  if (!body || typeof body !== 'object') return json(request, env, { error: 'invalid', fields: { form: 'invalid' } }, 400);
  for (const [name, rule] of Object.entries(PROFILE_FIELDS)) {
    const [v, why] = readText(body[name], rule);
    if (why) errors[name] = why;
    data[name] = v;
  }
  if (Object.keys(errors).length) return json(request, env, { error: 'invalid', fields: errors }, 400);
  await db.prepare('INSERT INTO profiles (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
    .bind(uid, JSON.stringify(data), Date.now()).run();
  return json(request, env, { profile: data });
}

// ── messages from the team to one contributor ──
function noticeOut(row) {
  let data = {};
  try { data = JSON.parse(row.data); } catch (e) {}
  // the submission itself stays in the database; the contributor is told which one and why
  return { id: row.id, kind: row.kind, dataset_name: text(data.dataset_name, 80) || '', reason: text(data.reason, 500) || '', created_at: row.created_at };
}
async function noticesOf(db, uid) {
  const r = await db.prepare('SELECT id, kind, data, created_at FROM notices WHERE user_id = ? AND read_at IS NULL ORDER BY id DESC LIMIT 50').bind(uid).all();
  return (r.results || []).map(noticeOut);
}
async function noticeRead(request, env, id) {
  const s = await userOf(request, env);
  if (!s) return json(request, env, { error: 'signed_out' }, 401);
  const r = await env.DB.prepare('UPDATE notices SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL RETURNING id').bind(Date.now(), id, s.user.id).first();
  return r ? json(request, env, { ok: true }) : json(request, env, { error: 'not_found' }, 404);
}

// ── the organising team ──
async function admin(request, env, method, what, id) {
  const s = await userOf(request, env);
  if (!s) return json(request, env, { error: 'signed_out' }, 401);
  const role = s.user.role, db = env.DB;
  if (role !== 'owner' && role !== 'admin') return json(request, env, { error: 'forbidden' }, 403);

  if (method === 'GET' && what === 'eois') {
    const r = await db.prepare(
      'SELECT e.id, e.data, e.created_at, e.updated_at, u.id AS user_id, u.provider, u.login, u.name, i.account AS given, ' +
      's.id AS sub_id, s.dataset_id, s.repo, s.revision, s.files, s.bytes, s.invited, s.state, s.created_at AS sub_created, s.updated_at AS sub_updated, ' +
      "CASE WHEN json_valid(s.card) THEN json_extract(s.card, '$.total_duration_hours', '$.statistics.total_duration_hours') END AS hours " +
      'FROM eois e JOIN users u ON u.id = e.user_id LEFT JOIN submissions s ON s.eoi_id = e.id LEFT JOIN invites i ON i.eoi_id = e.id ORDER BY e.id DESC LIMIT 5000'
    ).all();
    // the data that was handed in for it (the submission service writes these tables, ../upload), and which account manages it
    const handed = (row) => row.sub_id ? { id: row.sub_id, dataset_id: row.dataset_id, repo: row.repo, revision: row.revision, files: row.files, bytes: row.bytes, hours: JSON.parse(row.hours || '[]').find((h) => typeof h === 'number') ?? null,
      invited: row.invited, state: row.state, created_at: row.sub_created, updated_at: row.sub_updated } : null;
    const managers = (await db.prepare('SELECT account, name, user_id FROM managers ORDER BY name').all()).results || [];
    return json(request, env, { managers, eois: (r.results || []).map((row) => Object.assign(eoiOut(row), { submission: handed(row), manager: row.invited || row.given || null, account: { id: row.user_id, provider: row.provider, login: row.login, name: row.name } })) });
  }
  if (method === 'DELETE' && what === 'eois') {
    // The message is written first, from the row itself, so the submission is never gone without a record of it.
    const body = await request.json().catch(() => null);
    const reason = text(body && body.reason, 500) || '';
    const now = Date.now();
    const note = await db.prepare(
      "INSERT INTO notices (user_id, kind, data, created_by, created_at) " +
      "SELECT user_id, 'removed', json_object('dataset_name', dataset_name, 'reason', ?, 'filed_at', created_at, 'eoi', json(data)), ?, ? FROM eois WHERE id = ? RETURNING id"
    ).bind(reason, s.user.id, now, id).first();
    if (!note) return json(request, env, { error: 'not_found' }, 404);
    await db.prepare('DELETE FROM eois WHERE id = ?').bind(id).run();
    return json(request, env, { ok: true, id: id });
  }
  if (method === 'GET' && what === 'users') {
    const r = await db.prepare(
      'SELECT ' + USER_COLUMNS + ', u.last_login_at, (SELECT COUNT(*) FROM eois e WHERE e.user_id = u.id) AS eois, ' +
      '(SELECT data FROM profiles p WHERE p.user_id = u.id) AS profile FROM users u ORDER BY u.id DESC LIMIT 5000'
    ).all();
    return json(request, env, { users: (r.results || []).map((u) => Object.assign(u, { profile: profileOut(u.profile) })), me: { id: s.user.id, role: role } });
  }
  if (method === 'POST' && what === 'roles') {
    if (role !== 'owner') return json(request, env, { error: 'forbidden' }, 403);
    const body = await request.json().catch(() => null);
    const id = body && Number.isInteger(body.user_id) ? body.user_id : 0;
    if (!id || typeof body.admin !== 'boolean') return json(request, env, { error: 'invalid' }, 400);
    const target = await db.prepare('SELECT u.id, (SELECT role FROM roles r WHERE r.user_id = u.id) AS role FROM users u WHERE u.id = ?').bind(id).first();
    if (!target) return json(request, env, { error: 'not_found' }, 404);
    // owners are only made and unmade in the database itself, so no click here can lock everybody out or hand the keys on
    if (target.role === 'owner') return json(request, env, { error: 'owner' }, 400);
    if (body.admin) {
      await db.prepare("INSERT INTO roles (user_id, role, granted_by, granted_at) VALUES (?, 'admin', ?, ?) ON CONFLICT (user_id) DO NOTHING").bind(id, s.user.id, Date.now()).run();
    } else {
      await db.prepare("DELETE FROM roles WHERE user_id = ? AND role = 'admin'").bind(id).run();
    }
    return json(request, env, { ok: true, user_id: id, role: body.admin ? 'admin' : null });
  }
  return json(request, env, { error: 'not_found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method;
    try {
      if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
      let m;
      if (method === 'GET' && (m = /^\/login\/([a-z]+)$/.exec(path))) return await login(request, env, url, m[1]);
      if (method === 'GET' && (m = /^\/callback\/([a-z]+)$/.exec(path))) return await callback(request, env, url, m[1]);
      if (method === 'GET' && path === '/providers') {
        return json(request, env, { providers: Object.keys(PROVIDERS).filter((n) => configured(n, env)) });
      }
      if (method === 'POST' && path === '/session') return await session(request, env);
      if (method === 'GET' && path === '/stages') return json(request, env, { stages: stages(env) });
      if ((method === 'GET' || method === 'POST') && path === '/eois') return await eois(request, env, method);
      if ((method === 'PUT' || method === 'DELETE') && (m = /^\/eois\/(\d{1,12})$/.exec(path))) return await eois(request, env, method, +m[1]);
      if ((method === 'GET' || method === 'PUT') && path === '/profile') return await profile(request, env, method);
      if (method === 'GET' && path === '/me') {
        const s = await userOf(request, env);
        return s ? json(request, env, { user: s.user }) : json(request, env, { error: 'signed_out' }, 401);
      }
      if (method === 'POST' && path === '/logout') {
        const s = await userOf(request, env);
        if (s) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(s.hash).run();
        return json(request, env, { ok: true });
      }
      if ((method === 'GET' || method === 'POST') && (m = /^\/admin\/(eois|users|roles)$/.exec(path))) return await admin(request, env, method, m[1]);
      if (method === 'DELETE' && (m = /^\/admin\/eois\/(\d{1,12})$/.exec(path))) return await admin(request, env, method, 'eois', +m[1]);
      if (method === 'POST' && (m = /^\/notices\/(\d{1,12})\/read$/.exec(path))) return await noticeRead(request, env, +m[1]);
      if (method === 'GET' && path === '/') return json(request, env, { service: 'oxs-auth' });
      return json(request, env, { error: 'not_found' }, 404);
    } catch (e) {
      console.error(method + ' ' + path + ' failed: ' + (e && e.message));
      return json(request, env, { error: 'server' }, 500);
    }
  },
};
