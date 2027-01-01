/* OXS data submission: a Cloudflare Worker behind upload.html. Contributors keep their dataset in a public repository of
   their own on ModelScope and hand in its address together with the token of the OXS Verifier (precheck.html,
   assets/precheck/oxs-validate-supplier-v1.zip). No file and no ModelScope credential ever passes through here.

   The token is made and signed on the contributor's machine with a key of their own. The signature is not verified: whoever
   has a key can sign anything, so it would prove nothing about the data. What counts is that the token agrees with what
   this service reads from the repository:
     - the repository holds the same token in oxs_token.txt, so whoever submits it can write to that repository;
     - the token carries the code of a submission (expression of interest) of the person who is signed in;
     - the SHA-256 ModelScope lists for the files add up to the fingerprint in the token.
   Before a dataset is accepted, publish.py runs the verifier again on the files themselves.

     signed-in contributors (the site's session token)
       GET    /submissions               my datasets, the codes my checks need (codes, eoi_id: code) and the account of
                                         the team each is to invite (invite, eoi_id: account)
       POST   /submissions               { eoi_id, repo, token, invited }: hand one in, or again after a change.
                                         invited: the account they were given, once they made it a collaborator of
                                         the repository. ModelScope does not show that to others, so it is taken as said
       DELETE /submissions/<id>          withdraw it, until it is accepted
     the organising team (TEAM_KEY, or an admin's session token)
       GET  /team/submissions            all of them, with their token
       POST /team/submissions/<id>/check -> { same }: does the repository still hold what was handed in?
       POST /team/submissions/<id>/state { state }: 'accepted', or 'submitted' to let the contributor change it again */

const siteOf = (env) => env.MODELSCOPE_SITE || 'https://www.modelscope.cn';      // another one only in the tests
const PAGE = 500;                   // files per question to ModelScope
const MAX_FILES = 10000;            // 20 questions: well under Cloudflare's 50 requests per call
const MAX_BODY = 20000;
const TOKEN_FILE = 'oxs_token.txt';

class Refuse extends Error {
  constructor(status, error, more) { super(error); this.status = status; this.body = Object.assign({ error }, more); }
}

// ── small helpers ──
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function bearer(request) {
  const m = /^Bearer (\S{20,200})$/.exec(request.headers.get('Authorization') || '');
  return m ? m[1] : '';
}
async function readBody(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw new Refuse(413, 'too_large');
  let body = null;
  try { body = JSON.parse(raw); } catch (e) {}
  if (!isObject(body)) throw new Refuse(400, 'invalid', { problems: ['the request is not a JSON object'] });
  return body;
}
function reply(request, env, body, status = 200) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (request.headers.get('Origin') === env.SITE_ORIGIN) {
    headers['Access-Control-Allow-Origin'] = env.SITE_ORIGIN;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Max-Age'] = '7200';
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

// ── who is asking ──
async function person(request, env) {
  const token = bearer(request);
  const user = token && await env.DB.prepare(
    'SELECT u.id, u.status, (SELECT role FROM roles r WHERE r.user_id = u.id) AS role ' +
    'FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'
  ).bind(await sha256(token), Date.now()).first();
  if (!user) throw new Refuse(401, 'signed_out');
  if (user.status === 'blocked') throw new Refuse(403, 'blocked');
  return user;
}
async function team(request, env) {
  if (env.TEAM_KEY && await sha256(bearer(request)) === await sha256(env.TEAM_KEY)) return;
  const user = await person(request, env);
  if (user.role !== 'owner' && user.role !== 'admin') throw new Refuse(403, 'forbidden');
}
// The organising team can submit outside the dates, to try things out.
function whileOpen(env, role) {
  const now = Date.now();
  if (role || (now >= Date.parse(env.UPLOAD_OPENS) && now < Date.parse(env.UPLOAD_CLOSES) + 86400000)) return;
  throw new Refuse(403, 'closed', { opens: env.UPLOAD_OPENS, closes: env.UPLOAD_CLOSES });
}

// ── the token of the OXS Verifier: a JWS (header.claims.signature, base64url), made by `oxs.py run` ──
// A new release of the verifier has another version and another digest over its scripts: add it here.
// 1.3.1 only stops refusing AV1 video; 1.3.2 asks for the licence, which checkCard does for all: older tokens are still good.
const LICENSE = 'CC-BY-NC-4.0';
const CHECKERS = {
  'OXS-DVC-1.3.2': '1320b125584ba61254057b99dd61f95a57fc26046db0df34443eff1efa5d5db4',
  'OXS-DVC-1.3.1': 'd55fef45350509aca7071160cbfda1a766e6d68c763d01e1f23618da8c042cb1',
  'OXS-DVC-1.3.0': '6d1a5def4f50c1375456d87dcb870fc3a67bd193bddf361910386c9bf857a822',
};
const DATASET_ID = /^[A-Za-z0-9][\w.-]{0,63}\/[A-Za-z0-9][\w.-]{0,95}$/;
// What the verifier takes as --nonce. It is no secret: it ties a token to one submission.
const codeOf = async (eoi) => (await sha256('oxs-submission:' + eoi)).slice(0, 48);
function readToken(input, env) {
  const raw = typeof input === 'string' ? input.trim() : '';
  let t = null;
  try {
    if (raw.length < 16384 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(raw)) t = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
  } catch (e) {}
  if (!isObject(t) || typeof t.version !== 'string' || typeof t.dataset_id !== 'string' || !/^[0-9a-f]{64}$/.test(t.dataset_sha256) || !Number.isFinite(t.exp)) throw new Refuse(400, 'bad_token');
  if (!Object.hasOwn(CHECKERS, t.version) || CHECKERS[t.version] !== t.bundle_sha256) throw new Refuse(409, 'old_checker');
  const time = isObject(t.eligibility) ? t.eligibility : {};
  if (t.mode !== 'submission' || t.status !== 'PASS' || t.format_status !== 'PASS' || time.status !== 'ELIGIBLE' || !(time.measured_seconds >= Number(env.MIN_HOURS) * 3600)) throw new Refuse(409, 'not_passed');
  if (t.exp * 1000 < Date.now()) throw new Refuse(409, 'expired');
  return { raw, dataset_id: t.dataset_id, digest: t.dataset_sha256, code: t.nonce, files: isObject(t.observed) ? Number(t.observed.files) || 0 : 0 };
}
function readRepo(text) {
  const m = /^(?:https?:\/\/(?:www\.)?modelscope\.cn\/datasets\/)?([A-Za-z0-9][\w.-]{0,95}\/[A-Za-z0-9][\w.-]{0,127})(?:[/?#].*)?$/.exec(typeof text === 'string' ? text.trim() : '');
  if (!m) throw new Refuse(400, 'bad_repo');
  return m[1];
}

const accounts = (env) => String(env.INVITE || '').split(/\s+/).filter(Boolean);

// Which account each of these expressions of interest is to invite. One without an account, or whose account left INVITE,
// gets the one that has the fewest, by chance among equals. One statement each, so that two at once cannot get the same.
async function invites(env, ids) {
  const list = JSON.stringify(accounts(env)), read = async () => Object.fromEntries((await env.DB.prepare(
    'SELECT eoi_id, account FROM invites WHERE eoi_id IN (SELECT value FROM json_each(?1)) AND account IN (SELECT value FROM json_each(?2))'
  ).bind(JSON.stringify(ids), list).all()).results.map((r) => [r.eoi_id, r.account]));
  const has = await read(), without = ids.filter((id) => !has[id]);
  if (!without.length) return has;
  await env.DB.batch(without.map((id) => env.DB.prepare(
    'INSERT INTO invites (eoi_id, account) SELECT ?1, a.value FROM json_each(?2) a WHERE true ' +
    'ORDER BY (SELECT COUNT(*) FROM invites i JOIN eois e ON e.id = i.eoi_id WHERE i.account = a.value), RANDOM() LIMIT 1 ' +
    'ON CONFLICT (eoi_id) DO UPDATE SET account = excluded.account WHERE account NOT IN (SELECT value FROM json_each(?2))'
  ).bind(id, list)));
  return read();
}

// ── the repository, read without signing in ──
async function hub(env, path, query) {
  let r;
  try {
    r = await fetch(siteOf(env) + '/api/v1/datasets/' + path + '?' + new URLSearchParams(query), { headers: { 'User-Agent': 'oxs-submission' } });
  } catch (e) { console.error('ModelScope unreachable: ' + e.message); throw new Refuse(502, 'modelscope'); }
  if (r.status === 404 || r.status === 403 || r.status === 401) return null;
  if (!r.ok) { console.error('ModelScope ' + path + ': ' + r.status); throw new Refuse(502, 'modelscope'); }
  return r;
}
async function treePage(env, repo, revision, n) {
  const r = await hub(env, repo + '/repo/tree', { Revision: revision, Recursive: 'True', PageNumber: n, PageSize: PAGE });
  if (!r) throw new Refuse(404, 'repo_missing');            // a private one looks the same from outside
  let d = null;
  try { d = (await r.json()).Data; } catch (e) {}
  if (!isObject(d) || !Array.isArray(d.Files) || !Number.isInteger(d.TotalCount)) throw new Refuse(502, 'modelscope');
  return d;
}
// All its files as of one commit: the newest, or the one given.
async function listRepo(env, repo, at) {
  const first = await treePage(env, repo, at || 'master', 1), pages = Math.ceil(first.TotalCount / PAGE);
  const revision = at || (first.LatestCommitter && first.LatestCommitter.ShortId);
  if (!/^[0-9a-f]{7,40}$/.test(revision || '')) throw new Refuse(first.TotalCount ? 502 : 409, first.TotalCount ? 'modelscope' : 'token_missing');
  if (first.TotalCount > MAX_FILES * 1.5) throw new Refuse(409, 'too_many_files', { most: MAX_FILES });    // folders are counted too
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => treePage(env, repo, revision, i + 2)));
  // the first page was read before the commit was known; if somebody pushed in between, the lists do not belong together
  if (rest.some((p) => p.LatestCommitter && p.LatestCommitter.ShortId !== first.LatestCommitter.ShortId)) throw new Refuse(409, 'repo_moving');
  const all = [first, ...rest].flatMap((p) => p.Files);
  if (all.length !== first.TotalCount) throw new Refuse(502, 'modelscope');
  const files = all.filter((f) => f.Type === 'blob').map((f) => ({ path: String(f.Path), size: Number(f.Size), sha256: String(f.Sha256) }));
  return { revision, files };
}
async function text(env, repo, revision, path) {
  const r = await hub(env, repo + '/repo', { Revision: revision, FilePath: path });
  return r ? r.text() : null;
}
// The verifier's fingerprint: SHA-256 of [[path,size,sha256],…] as compact JSON, in the order of the code points of the
// paths. publish.py does the same.
function byPath(a, b) {
  const x = a.path, y = b.path;
  for (let i = 0; i < x.length && i < y.length; i++) if (x[i] !== y[i]) return x.codePointAt(i) - y.codePointAt(i);
  return x.length - y.length;
}
const digestOf = (files) => sha256(JSON.stringify([...files].sort(byPath).map((f) => [f.path, f.size, f.sha256])));
// It covers every file of the dataset folder. The token file is ours, and ModelScope puts a .gitattributes and a README.md
// into every repository: those two count only if they were in the folder that was checked. Gives the files that fit, or null.
const ADDED = ['.gitattributes', 'README.md'];
async function matching(all, digest) {
  const files = all.filter((f) => f.path !== TOKEN_FILE);
  for (const without of [[], ADDED, [ADDED[0]], [ADDED[1]]]) {
    const set = files.filter((f) => !without.includes(f.path));
    if (await digestOf(set) === digest) return set;
  }
  return null;
}

// Only what the project's own rules depend on; the verifier has looked at the rest, and the review looks again.
function checkCard(raw, token, env) {
  let card = null;
  try { card = JSON.parse(raw); } catch (e) {}
  if (!isObject(card)) return ['dataset_card.json is not a JSON object'];
  const problems = [];
  if (!DATASET_ID.test(card.dataset_id)) problems.push('dataset_card.json: dataset_id may only have letters, digits, ".", "_" and "-", as in ExampleLab/drawer');
  if (card.schema_version !== 'OXS-Format-v1.0') problems.push('dataset_card.json: schema_version must be "OXS-Format-v1.0"');
  if (card.dataset_id !== token.dataset_id) problems.push('dataset_card.json: dataset_id is not the one in the token');
  if (!['level_1', 'level_2'].includes(card.compliance_level)) problems.push('dataset_card.json: compliance_level must be "level_1" or "level_2"');
  if (card.license !== LICENSE) problems.push('dataset_card.json: license must be "' + LICENSE + '"');
  if (!Array.isArray(card.authors) || card.authors.length < 1 || card.authors.length > 5) problems.push('dataset_card.json: 1 to 5 authors');
  const hours = isObject(card.statistics) ? card.statistics.total_duration_hours : null;
  if (typeof hours !== 'number' || !(hours >= Number(env.MIN_HOURS))) problems.push('dataset_card.json: total_duration_hours must be at least ' + env.MIN_HOURS);
  return problems;
}

// ── datasets ──
const FIELDS = 'id, eoi_id, dataset_id, repo, revision, files, bytes, invited, state, created_at, updated_at';

async function submit(user, body, env) {
  whileOpen(env, user.role);
  const db = env.DB, token = readToken(body.token, env), repo = readRepo(body.repo);
  if (!Number.isInteger(body.eoi_id) || !await db.prepare('SELECT id FROM eois WHERE id = ? AND user_id = ?').bind(body.eoi_id, user.id).first()) throw new Refuse(404, 'not_found');
  const account = (await invites(env, [body.eoi_id]))[body.eoi_id];
  if (!account || body.invited !== account) throw new Refuse(400, 'not_invited', { account });
  if (token.code !== await codeOf(body.eoi_id)) throw new Refuse(409, 'other_submission');
  const had = await db.prepare('SELECT state FROM submissions WHERE eoi_id = ?').bind(body.eoi_id).first();
  if (had && had.state === 'accepted') throw new Refuse(409, 'accepted');

  const { revision, files } = await listRepo(env, repo);
  if (!files.some((f) => f.path === TOKEN_FILE && f.size < 17000)) throw new Refuse(409, 'token_missing');
  if (((await text(env, repo, revision, TOKEN_FILE)) || '').trim() !== token.raw) throw new Refuse(409, 'token_differs');
  const set = await matching(files, token.digest);
  if (!set) {
    const most = files.length - 1, least = most - files.filter((f) => ADDED.includes(f.path)).length;      // with and without what ModelScope added
    throw new Refuse(409, 'files_differ', { checked: token.files, found: Math.max(least, Math.min(most, token.files)) });
  }
  const bytes = set.reduce((n, f) => n + f.size, 0);
  const card = (await text(env, repo, revision, 'meta/dataset_card.json')) || '';
  const problems = checkCard(card, token, env);
  if (problems.length) throw new Refuse(400, 'invalid', { problems });

  const now = Date.now();
  // names held by an expression of interest that was withdrawn since are free again
  await db.prepare("DELETE FROM submissions WHERE state = 'submitted' AND eoi_id NOT IN (SELECT id FROM eois) AND (dataset_id = ? OR repo = ? OR digest = ?)").bind(token.dataset_id, repo, token.digest).run();
  let row;
  try {
    row = await db.prepare(
      'INSERT INTO submissions (eoi_id, user_id, dataset_id, repo, revision, digest, files, bytes, token, card, created_at, updated_at, invited) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?12) ' +
      'ON CONFLICT (eoi_id) DO UPDATE SET dataset_id = excluded.dataset_id, repo = excluded.repo, revision = excluded.revision, digest = excluded.digest, files = excluded.files, bytes = excluded.bytes, ' +
      "invited = excluded.invited, token = excluded.token, card = excluded.card, updated_at = excluded.updated_at WHERE state = 'submitted' RETURNING " + FIELDS
    ).bind(body.eoi_id, user.id, token.dataset_id, repo, revision, token.digest, set.length, bytes, token.raw, card, now, account).first();
  } catch (e) {
    if (/UNIQUE/i.test(e.message)) throw new Refuse(409, 'taken');      // the ID, repository or files belong to another submission
    throw e;
  }
  if (!row) throw new Refuse(409, 'accepted');
  return row;
}
async function withdraw(user, id, env) {
  const own = await env.DB.prepare('SELECT state FROM submissions WHERE id = ? AND user_id = ?').bind(id, user.id).first();
  if (!own) throw new Refuse(404, 'not_found');
  if (!await env.DB.prepare("DELETE FROM submissions WHERE id = ? AND state = 'submitted' RETURNING id").bind(id).first()) throw new Refuse(409, 'accepted');
  return { ok: true };
}

// ── the team ──
async function check(id, env) {
  const sub = await env.DB.prepare('SELECT repo, revision, digest FROM submissions WHERE id = ?').bind(id).first();
  if (!sub) throw new Refuse(404, 'not_found');
  try {
    const now = await listRepo(env, sub.repo);
    return { same: !!await matching(now.files, sub.digest), revision: now.revision };
  } catch (e) {
    if (e instanceof Refuse && e.status !== 502) return { same: false, problem: e.message };
    throw e;
  }
}
async function setState(id, body, env) {
  if (body.state !== 'accepted' && body.state !== 'submitted') throw new Refuse(400, 'invalid', { problems: ['state: "accepted" or "submitted"'] });
  // accepting names the digest that was looked at: the contributor may have handed in something else meanwhile
  const row = await env.DB.prepare("UPDATE submissions SET state = ?1, updated_at = ?2 WHERE id = ?3 AND (?1 = 'submitted' OR digest = ?4) RETURNING id")
    .bind(body.state, Date.now(), id, String(body.digest || '')).first();
  if (!row) throw new Refuse(409, 'changed');
  return { state: body.state };
}

async function route(request, env, method, path) {
  let m;
  if (method === 'GET' && path === '/') return { service: 'oxs-upload' };
  if (method === 'GET' && path === '/submissions') {
    const user = await person(request, env);
    const mine = (await env.DB.prepare('SELECT id FROM eois WHERE user_id = ?').bind(user.id).all()).results;
    let open = true;
    try { whileOpen(env, user.role); } catch (e) { open = false; }      // accounts are given out only to who can submit
    return { opens: env.UPLOAD_OPENS, closes: env.UPLOAD_CLOSES, invite: open ? await invites(env, mine.map((e) => e.id)) : {}, codes: Object.fromEntries(await Promise.all(mine.map(async (e) => [e.id, await codeOf(e.id)]))),
      submissions: (await env.DB.prepare('SELECT ' + FIELDS + ' FROM submissions WHERE user_id = ? ORDER BY id').bind(user.id).all()).results };
  }
  if (method === 'POST' && path === '/submissions') return submit(await person(request, env), await readBody(request), env);
  if (method === 'DELETE' && (m = /^\/submissions\/(\d{1,12})$/.exec(path))) return withdraw(await person(request, env), +m[1], env);
  if (path.startsWith('/team/')) {
    await team(request, env);
    if (method === 'GET' && path === '/team/submissions') return { submissions: (await env.DB.prepare('SELECT ' + FIELDS + ', digest, token FROM submissions ORDER BY id DESC LIMIT 1000').all()).results };
    if (method === 'POST' && (m = /^\/team\/submissions\/(\d{1,12})\/check$/.exec(path))) return check(+m[1], env);
    if (method === 'POST' && (m = /^\/team\/submissions\/(\d{1,12})\/state$/.exec(path))) return setState(+m[1], await readBody(request), env);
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
};
