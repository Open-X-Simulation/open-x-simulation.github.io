/* Tests for the sign-in service. Run with:  node backend/test/run.mjs   (Node 22.5 or newer, nothing to install)

   The worker is driven directly: the database is an in-memory SQLite behind the same calls D1 offers, and GitHub and
   ModelScope are played by a stand-in fetch, so nothing leaves this machine. */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import worker from '../src/worker.js';

const here = new URL('.', import.meta.url);

// ── D1, as far as the worker uses it ──
export function d1(db) {
  return {
    prepare(sql) {
      let args = [];
      const st = {
        bind(...a) { args = a; return st; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
      };
      return st;
    },
  };
}
export function freshDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', here), 'utf8'));
  db.exec(readFileSync(new URL('../upload/schema.sql', here), 'utf8'));
  return db;
}

// ── the two providers ──
// code "gh-<n>" / "ms-<n>" signs in as person n; anything else is refused the way each provider refuses.
export const people = {
  1: { gh: { id: 583231, login: 'octocat', name: 'The Octocat', email: null, avatar_url: 'https://avatars.example/u/583231' },
       ghEmails: [{ email: 'hidden@users.example', primary: false, verified: true }, { email: 'octo@lab.example', primary: true, verified: true }],
       ms: { sub: 'pairwise-aaa', preferred_username: 'octo_ms', name: 'Octo', picture: 'https://img.example/a.png', email: 'octo@lab.example' } },
  2: { gh: { id: 99, login: 'second', name: null, email: 'second@lab.example', avatar_url: 'https://avatars.example/u/99' },
       ghEmails: [],
       ms: { sub: 'pairwise-bbb', name: 'NoUsername', picture: null } },
};
export const calls = [];
export async function fakeFetch(input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const headers = new Headers(init.headers);
  calls.push({ url: url.href, body: init.body ? String(init.body) : '', auth: headers.get('Authorization') });
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const bearer = (headers.get('Authorization') || '').replace('Bearer ', '');
  const form = new URLSearchParams(init.body ? String(init.body) : '');

  if (url.href === 'https://github.com/login/oauth/access_token') {
    if (form.get('client_id') !== 'gh-id' || form.get('client_secret') !== 'gh-secret') return reply({ error: 'incorrect_client_credentials' });
    const m = /^gh-(\d+)$/.exec(form.get('code') || '');
    return m ? reply({ access_token: 'ghtok-' + m[1], token_type: 'bearer', scope: 'read:user,user:email' })
             : reply({ error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.' });   // GitHub: 200
  }
  if (url.href === 'https://api.github.com/user' || url.href === 'https://api.github.com/user/emails') {
    if (!headers.get('User-Agent')) return reply({ message: 'User-Agent required' }, 403);
    const m = /^ghtok-(\d+)$/.exec(bearer);
    if (!m) return reply({ message: 'Bad credentials' }, 401);
    return reply(url.pathname === '/user' ? people[m[1]].gh : people[m[1]].ghEmails);
  }
  if (url.href === 'https://www.modelscope.cn/oauth/token') {
    if (form.get('client_id') !== 'ms-id' || form.get('client_secret') !== 'ms-secret') return reply({ error: 'invalid_client' });
    const m = /^ms-(\d+)$/.exec(form.get('code') || '');
    return m ? reply({ access_token: 'mstok-' + m[1], token_type: 'Bearer', id_token: 'x.y.z' })
             : reply({ error: 'invalid_grant', error_description: 'invalid or expired code' });                           // ModelScope: 200
  }
  if (url.href === 'https://www.modelscope.cn/oauth/userinfo') {
    const m = /^mstok-(\d+)$/.exec(bearer);
    return m ? reply(people[m[1]].ms) : reply({ error: 'invalid_token' }, 401);
  }
  return reply({ error: 'unexpected request ' + url.href }, 500);
}

export function makeEnv(db, extra = {}) {
  return Object.assign({
    DB: d1(db), SITE_ORIGIN: 'https://open-x-simulation.com', STATE_SECRET: 'test-secret-0123456789',
    GITHUB_CLIENT_ID: 'gh-id', GITHUB_CLIENT_SECRET: 'gh-secret', MODELSCOPE_CLIENT_ID: 'ms-id', MODELSCOPE_CLIENT_SECRET: 'ms-secret',
  }, extra);
}

// ── run only when called directly (the dev server borrows the pieces above) ──
if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  globalThis.fetch = fakeFetch;
  const quiet = console.error; console.error = () => {};   // the worker logs the failures we provoke on purpose
  const API = 'https://auth.example', SITE = 'https://open-x-simulation.com';
  let passed = 0, failed = 0;
  const ok = (cond, what) => { if (cond) passed++; else { failed++; console.log('  FAIL  ' + what); } };
  const eq = (a, b, what) => ok(a === b, what + '  (got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b) + ')');
  const b64 = (buf) => buf.toString('base64url');
  const pair = () => { const verifier = b64(randomBytes(32)); return { verifier, challenge: b64(createHash('sha256').update(verifier).digest()) }; };
  const call = (env, path, init = {}) => worker.fetch(new Request(API + path, init), env);
  const post = (env, path, body, headers = {}) => call(env, path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
  const loc = (r) => r.headers.get('Location') || '';

  // start at /login and come back from the provider with the given code; answers the redirect of /callback
  async function trip(env, provider, code, opt = {}) {
    const p = opt.pair || pair();
    const r1 = await call(env, '/login/' + provider + '?challenge=' + p.challenge + (opt.from ? '&from=' + encodeURIComponent(opt.from) : ''));
    const to = new URL(loc(r1));
    const state = opt.state || to.searchParams.get('state');
    const r2 = await call(env, '/callback/' + (opt.callbackProvider || provider) + '?' + new URLSearchParams(opt.query || { code, state }));
    return { r1, to, state, r2, pair: p, grant: (/#code=(.+)$/.exec(loc(r2)) || [])[1] };
  }
  async function signIn(env, provider, code) {
    const t = await trip(env, provider, code);
    const r = await post(env, '/session', { code: t.grant, verifier: t.pair.verifier });
    return { t, r, body: await r.json() };
  }

  const db = freshDb(), env = makeEnv(db);

  console.log('providers');
  eq(JSON.stringify((await (await call(env, '/providers')).json()).providers), '["github","modelscope"]', 'both listed when both are set up');
  eq(JSON.stringify((await (await call(makeEnv(db, { MODELSCOPE_CLIENT_SECRET: '' }), '/providers')).json()).providers), '["github"]', 'a provider without its secret is left out');
  eq(JSON.stringify((await (await call(makeEnv(db, { STATE_SECRET: '' }), '/providers')).json()).providers), '[]', 'nothing offered without a state secret');

  console.log('GitHub sign-in');
  {
    const s = await signIn(env, 'github', 'gh-1');
    eq(s.t.r1.status, 302, '/login redirects');
    eq(s.t.to.origin + s.t.to.pathname, 'https://github.com/login/oauth/authorize', 'to GitHub');
    eq(s.t.to.searchParams.get('client_id'), 'gh-id', 'with our client id');
    eq(s.t.to.searchParams.get('redirect_uri'), API + '/callback/github', 'and our callback address');
    eq(s.t.to.searchParams.get('scope'), 'read:user user:email', 'asking for profile and email only');
    ok(!loc(s.t.r1).includes('gh-secret'), 'the secret is not in the address');
    eq(s.t.r2.status, 302, '/callback redirects');
    ok(loc(s.t.r2).startsWith(SITE + '/portal.html#code='), 'back to the portal with a one-time code');
    eq(s.r.status, 200, '/session accepts code + verifier');
    eq(s.body.user.login, 'octocat', 'username recorded');
    eq(s.body.user.email, 'octo@lab.example', 'verified primary address preferred over the profile one');
    eq(s.body.user.provider, 'github', 'provider recorded');
    eq(s.body.user.status, 'registered', 'new accounts start as registered');
    ok(/^[\w-]{40,}$/.test(s.body.token), 'a session token is issued');
    const me = await call(env, '/me', { headers: { Authorization: 'Bearer ' + s.body.token } });
    eq(me.status, 200, '/me accepts the token');
    eq((await me.json()).user.login, 'octocat', '/me names the same person');
    ok(!JSON.stringify(db.prepare('SELECT * FROM sessions').all()).includes(s.body.token), 'the token itself is not stored');

    const again = await post(env, '/session', { code: s.t.grant, verifier: s.t.pair.verifier });
    eq(again.status, 400, 'a one-time code cannot be used twice');

    eq((await call(env, '/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + s.body.token } })).status, 200, '/logout answers');
    eq((await call(env, '/me', { headers: { Authorization: 'Bearer ' + s.body.token } })).status, 401, 'the token is dead after logout');
  }

  console.log('returning and second accounts');
  {
    people[1].gh.name = 'Renamed Octocat';
    const s = await signIn(env, 'github', 'gh-1');
    eq(s.body.user.name, 'Renamed Octocat', 'profile changes are picked up');
    eq(db.prepare("SELECT COUNT(*) AS n FROM users WHERE provider = 'github'").get().n, 1, 'the same GitHub account is one row');
    const s2 = await signIn(env, 'github', 'gh-2');
    eq(s2.body.user.email, 'second@lab.example', 'profile address used when no verified list comes back');
    ok(s2.body.user.id !== s.body.user.id, 'another account is another user');
  }

  console.log('ModelScope sign-in');
  {
    const s = await signIn(env, 'modelscope', 'ms-1');
    eq(s.t.to.origin + s.t.to.pathname, 'https://www.modelscope.cn/oauth/authorize', 'to ModelScope');
    eq(s.t.to.searchParams.get('scope'), 'openid profile', 'asking for identity only');
    eq(s.t.to.searchParams.get('response_type'), 'code', 'authorization code flow');
    eq(s.body.user.login, 'octo_ms', 'username recorded');
    eq(s.body.user.provider, 'modelscope', 'provider recorded');
    const s2 = await signIn(env, 'modelscope', 'ms-2');
    eq(s2.body.user.login, 'NoUsername', 'falls back to the display name');
    eq(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 4, 'GitHub and ModelScope accounts are kept apart');
  }

  console.log('things that must be refused');
  {
    eq(loc((await trip(env, 'github', 'nonsense')).r2), SITE + '/login.html#error=provider', 'a code GitHub rejects (answered with 200)');
    eq(loc((await trip(env, 'modelscope', 'nonsense')).r2), SITE + '/login.html#error=provider', 'a code ModelScope rejects (answered with 200)');
    eq(loc((await trip(env, 'github', 'gh-1', { query: { error: 'access_denied', state: undefined } })).r2), SITE + '/login.html#error=expired', 'a callback without state');
    const t = await trip(env, 'github', 'gh-1');
    eq(loc(await call(env, '/callback/github?' + new URLSearchParams({ error: 'access_denied', state: t.state }))), SITE + '/login.html#error=denied', 'the visitor pressing Cancel');
    const forge = (data) => t.state.replace(/^[^.]+/, Buffer.from(JSON.stringify(data)).toString('base64url'));
    const swapped = forge({ p: 'github', c: pair().challenge, o: SITE, e: Date.now() + 60000 });
    eq(loc(await call(env, '/callback/github?' + new URLSearchParams({ code: 'gh-1', state: swapped }))), SITE + '/login.html#error=expired', 'a state whose challenge was swapped');
    const elsewhere = forge({ p: 'github', c: t.pair.challenge, o: 'https://evil.example', e: Date.now() + 60000 });
    eq(loc(await call(env, '/callback/github?' + new URLSearchParams({ code: 'gh-1', state: elsewhere }))), SITE + '/login.html#error=expired', 'a state pointing at another site');
    eq(loc(await call(env, '/callback/github?' + new URLSearchParams({ code: 'gh-1', state: t.state.split('.')[0] }))), SITE + '/login.html#error=expired', 'a state without its signature');
    eq(loc(await call(env, '/callback/modelscope?' + new URLSearchParams({ code: 'ms-1', state: t.state }))), SITE + '/login.html#error=expired', "one provider's state at the other's callback");
    const old = Date.now; Date.now = () => old() + 11 * 60000;
    const late = loc(await call(env, '/callback/github?' + new URLSearchParams({ code: 'gh-1', state: t.state })));
    Date.now = old;
    eq(late, SITE + '/login.html#error=expired', 'coming back after ten minutes');

    // somebody else's sign-in handed to this browser: the code is theirs, the verifier is not
    const theirs = await trip(env, 'github', 'gh-2');
    eq((await post(env, '/session', { code: theirs.grant, verifier: pair().verifier })).status, 400, 'a code with the wrong verifier');
    eq((await post(env, '/session', { code: theirs.grant, verifier: theirs.pair.verifier })).status, 400, '...which also uses the code up');
    const slow = await trip(env, 'github', 'gh-1');
    Date.now = () => old() + 3 * 60000;
    const stale = await post(env, '/session', { code: slow.grant, verifier: slow.pair.verifier });
    Date.now = old;
    eq(stale.status, 400, 'a one-time code after two minutes');

    eq(loc(await call(env, '/login/github')), SITE + '/login.html#error=browser', '/login without a challenge');
    eq(loc(await call(env, '/login/google?challenge=' + pair().challenge)), SITE + '/login.html#error=unavailable', 'a provider we do not have');
    eq(loc(await call(makeEnv(db, { GITHUB_CLIENT_ID: '' }), '/login/github?challenge=' + pair().challenge)), SITE + '/login.html#error=unavailable', 'a provider that is not set up');
    eq((await call(env, '/me')).status, 401, '/me without a token');
    eq((await call(env, '/me', { headers: { Authorization: 'Bearer ' + 'x'.repeat(43) } })).status, 401, '/me with a made-up token');
    eq((await call(env, '/nothing')).status, 404, 'unknown paths');
    eq((await post(env, '/session', { code: "' OR 1=1 --", verifier: 'x' })).status, 400, 'malformed input to /session');

    const s = await signIn(env, 'github', 'gh-1');
    Date.now = () => old() + 31 * 86400000;
    const expired = await call(env, '/me', { headers: { Authorization: 'Bearer ' + s.body.token } });
    Date.now = old;
    eq(expired.status, 401, 'a session after thirty days');
  }

  console.log('where the browser may be sent, and who may call');
  {
    eq(loc((await trip(env, 'github', 'gh-1', { from: 'https://evil.example' })).r2).split('#')[0], SITE + '/portal.html', 'an unknown "from" is ignored');
    const dev = makeEnv(db, { DEV_ORIGINS: 'http://localhost:8788' });
    eq(loc((await trip(dev, 'github', 'gh-1', { from: 'http://localhost:8788' })).r2).split('#')[0], 'http://localhost:8788/portal.html', 'a listed dev origin is honoured');
    const a = await call(env, '/providers', { headers: { Origin: SITE } });
    eq(a.headers.get('Access-Control-Allow-Origin'), SITE, 'the site may read answers');
    const b = await call(env, '/providers', { headers: { Origin: 'https://evil.example' } });
    eq(b.headers.get('Access-Control-Allow-Origin'), null, 'other sites may not');
    const pre = await call(env, '/session', { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST' } });
    eq(pre.status, 204, 'preflight answered');
    ok((pre.headers.get('Access-Control-Allow-Headers') || '').includes('Authorization'), 'preflight allows the Authorization header');
  }

  console.log('stages');
  {
    const st = async (extra) => (await (await call(makeEnv(db, extra), '/stages')).json()).stages;
    eq(JSON.stringify((await st({})).map((x) => x.key + ':' + x.state)), '["eoi:upcoming","precheck:upcoming","submission:upcoming","verification:upcoming","authorship:upcoming"]', 'nothing is open without dates');
    const today = new Date().toISOString().slice(0, 10), day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    eq((await st({ STAGE1_OPENS: today }))[0].state, 'open', 'a stage opens on its day');
    eq((await st({ STAGE1_OPENS: day(1) }))[0].state, 'upcoming', 'not the day before');
    eq((await st({ STAGE1_OPENS: day(1) }))[0].opens, day(1), 'the date is reported');
    eq((await st({ STAGE1_OPENS: day(-9), STAGE1_CLOSES: today }))[0].state, 'open', 'still open on its closing day');
    eq((await st({ STAGE1_OPENS: day(-9), STAGE1_CLOSES: day(-1) }))[0].state, 'closed', 'closed the day after');
    eq((await st({ STAGE2_OPENS: '2027-02-31' }))[1].state, 'upcoming', 'a date that does not exist is ignored');
    eq((await st({ STAGE1_OPENS: day(-1), STAGE3_OPENS: day(-1) })).map((x) => x.state).join(), 'open,upcoming,open,upcoming,upcoming', 'each stage has its own dates');
  }

  console.log('expressions of interest');
  {
    const open = makeEnv(db, { STAGE1_OPENS: '2020-01-01' });
    const a = (await signIn(open, 'github', 'gh-1')).body.token, b = (await signIn(open, 'modelscope', 'ms-2')).body.token;
    const as = (t) => ({ Authorization: 'Bearer ' + t });
    const send = (env, method, path, token, body) => call(env, path, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', ...as(token) } });
    const ada = { name: ' Ada Lovelace ', email: 'ada@lab.example', openreview: '~Ada_Lovelace1' }, bab = { name: 'B. Babbage', email: 'bab@lab.example', openreview: '' };
    const good = { dataset_name: ' KitchenSim-200 ', affiliation: 'Example University', contact: ' team@lab.example ', sim_type: ['MuJoCo', ' Isaac Lab ', 'MuJoCo', ''],
      description: 'Pick and place in kitchens.', authors: [ada, { name: '', email: ' ', openreview: '' }, bab],
      admin: true, status: 'approved', lead: 'x', completion: '2027-03-01' };

    eq((await call(open, '/eois')).status, 401, 'the list needs a session');
    eq((await call(open, '/eois', { method: 'POST', body: JSON.stringify(good), headers: { 'Content-Type': 'application/json' } })).status, 401, 'so does filing');
    let r = await send(open, 'GET', '/eois', a);
    let j = await r.json();
    eq(j.eois.length, 0, 'empty at first');
    eq(j.stages[0].state, 'open', 'the list comes with the stages');

    r = await send(open, 'POST', '/eois', a, good); j = await r.json();
    eq(r.status, 201, 'a complete form is accepted');
    eq(j.eoi.dataset_name, 'KitchenSim-200', 'text is trimmed');
    eq(JSON.stringify(j.eoi.sim_type), '["MuJoCo","Isaac Lab"]', 'lists are tidied (trimmed, no repeats, no blanks)');
    eq(j.eoi.contact, 'team@lab.example', 'the contact email is kept, trimmed');
    eq(JSON.stringify(j.eoi.authors), '[{"name":"Ada Lovelace","email":"ada@lab.example","openreview":"~Ada_Lovelace1"},{"name":"B. Babbage","email":"bab@lab.example","openreview":""}]', 'one entry per person: name, email and OpenReview ID together; an empty row is not a person');
    ok(!('admin' in j.eoi) && !('status' in j.eoi) && !('lead' in j.eoi) && !('completion' in j.eoi), 'fields that are not part of the form are dropped');
    const id = j.eoi.id;
    eq((await (await send(open, 'GET', '/eois', a)).json()).eois.length, 1, 'it is in the list');
    eq((await (await send(open, 'GET', '/eois', b)).json()).eois.length, 0, "and not in somebody else's");

    const bad = async (change, field, why, what) => {
      const res = await send(open, 'POST', '/eois', a, { ...good, ...change }), body = await res.json();
      ok(res.status === 400 && body.fields && body.fields[field] === why, what + '  (got ' + res.status + ' ' + JSON.stringify(body.fields) + ')');
    };
    await bad({ dataset_name: '  ' }, 'dataset_name', 'required', 'a blank name is refused');
    await bad({ affiliation: '' }, 'affiliation', 'required', 'so is a missing affiliation');
    await bad({ contact: '' }, 'contact', 'required', 'and a missing contact email');
    await bad({ contact: '+61 400 000 000' }, 'contact', 'invalid', 'the contact has to be an email address, not a phone number');
    await bad({ sim_type: [] }, 'sim_type', 'required', 'at least one simulator');
    await bad({ sim_type: 'MuJoCo' }, 'sim_type', 'required', 'a list has to be a list');
    await bad({ description: 'x'.repeat(2001) }, 'description', 'too_long', 'over-long text is refused, not cut');
    await bad({ authors: [] }, 'authors', 'required', 'at least one person');
    await bad({ authors: 'Ada Lovelace' }, 'authors', 'required', 'people have to be a list');
    await bad({ authors: [{ name: '', email: '', openreview: '' }, 'x', null] }, 'authors', 'required', 'empty rows do not count');
    await bad({ authors: [ada, { ...bab, email: 'not-an-address' }] }, 'authors.1.email', 'invalid', "a malformed email is refused, and the answer says whose");
    await bad({ authors: [ada, { name: 'C', email: '' }] }, 'authors.1.email', 'required', 'every person needs an email');
    await bad({ authors: [{ ...ada, name: '' }] }, 'authors.0.name', 'required', 'and a name');
    await bad({ authors: [{ ...ada, openreview: 'x'.repeat(121) }] }, 'authors.0.openreview', 'too_long', 'an over-long OpenReview ID is refused');
    await bad({ authors: Array.from({ length: 6 }, (_, i) => ({ name: 'P' + i, email: 'p' + i + '@lab.example' })) }, 'authors', 'too_many', 'there is a ceiling of 5 people per form');
    {
      const five = await send(open, 'POST', '/eois', a, { ...good, dataset_name: 'Five Authors', authors: Array.from({ length: 5 }, (_, i) => ({ name: 'P' + i, email: 'p' + i + '@lab.example' })) });
      eq(five.status, 201, '5 authors per form are accepted');
      await send(open, 'DELETE', '/eois/' + (await five.json()).eoi.id, a);
    }
    {
      const res = await send(open, 'POST', '/eois', a, { ...good, dataset_name: 'No OpenReview yet', authors: [{ name: 'Solo', email: 'solo@lab.example' }] });
      eq(res.status, 201, 'the OpenReview ID can be left for later');
      await send(open, 'DELETE', '/eois/' + (await res.json()).eoi.id, a);
    }
    eq((await send(open, 'POST', '/eois', a, null)).status, 400, 'no body at all');
    eq((await (await send(open, 'GET', '/eois', a)).json()).eois.length, 1, 'none of the refused forms was stored');

    r = await send(open, 'PUT', '/eois/' + id, a, { ...good, authors: [ada, bab, { name: 'C. Third', email: 'c@lab.example', openreview: '~C_Third1' }] }); j = await r.json();
    eq(r.status, 200, 'the owner can change it');
    eq(j.eoi.authors.length, 3, 'the change is stored');
    ok(j.eoi.updated_at >= j.eoi.created_at && j.eoi.id === id, 'same entry, newer time');
    eq((await send(open, 'PUT', '/eois/' + id, b, good)).status, 404, 'somebody else cannot change it');
    eq((await send(open, 'DELETE', '/eois/' + id, b)).status, 404, 'or withdraw it');
    eq((await (await send(open, 'GET', '/eois', a)).json()).eois[0].authors.length, 3, 'it is untouched');
    eq((await send(open, 'PUT', '/eois/999999', a, good)).status, 404, 'an entry that does not exist');
    eq((await send(open, 'PUT', '/eois/abc', a, good)).status, 404, 'a malformed id');

    const shut = makeEnv(db, { STAGE1_OPENS: '2020-01-01', STAGE1_CLOSES: '2020-02-01' });
    eq((await send(shut, 'POST', '/eois', a, good)).status, 403, 'nothing can be filed once the stage has closed');
    eq((await send(shut, 'PUT', '/eois/' + id, a, good)).status, 403, 'or changed');
    eq((await send(shut, 'DELETE', '/eois/' + id, a)).status, 403, 'or withdrawn');
    eq((await (await send(shut, 'GET', '/eois', a)).json()).eois.length, 1, 'but it can still be read');
    eq((await send(env, 'POST', '/eois', a, good)).status, 403, 'nothing can be filed before the stage opens');

    eq((await send(open, 'POST', '/eois', a, { ...good, dataset_name: 'Second' })).status, 201, 'a second dataset can be filed');
    eq((await send(open, 'DELETE', '/eois/' + id, a)).status, 200, 'the owner can withdraw one');
    eq(JSON.stringify((await (await send(open, 'GET', '/eois', a)).json()).eois.map((e) => e.dataset_name)), '["Second"]', 'only that one is gone');
    for (let i = 0; i < 19; i++) await send(open, 'POST', '/eois', a, { ...good, dataset_name: 'More ' + i });
    eq((await send(open, 'POST', '/eois', a, good)).status, 400, 'there is a ceiling per account');
    const pre = await call(open, '/eois/1', { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'PUT' } });
    ok((pre.headers.get('Access-Control-Allow-Methods') || '').includes('PUT') && (pre.headers.get('Access-Control-Allow-Methods') || '').includes('DELETE'), 'the site is allowed to change and withdraw');
  }

  console.log('the profile');
  {
    const env = makeEnv(db, { STAGE1_OPENS: '2020-01-01' });
    const a = (await signIn(env, 'github', 'gh-1')).body.token, b = (await signIn(env, 'modelscope', 'ms-2')).body.token;
    const send = (method, path, token, body) => call(env, path, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
    eq((await send('GET', '/profile')).status, 401, 'reading it needs a session');
    eq((await send('PUT', '/profile', null, { name: 'x' })).status, 401, 'so does changing it');
    let j = await (await send('GET', '/profile', a)).json();
    eq(JSON.stringify(j.profile), '{"name":"","email":"","affiliation":"","openreview":""}', 'empty until somebody fills it in');
    let r = await send('PUT', '/profile', a, { name: ' Ada Lovelace ', email: 'ada@lab.example', affiliation: 'Example University', contact: '+61 400 000 000', openreview: '~Ada_Lovelace1', role: 'owner', id: 99 });
    j = await r.json();
    eq(r.status, 200, 'a profile is saved');
    eq(JSON.stringify(j.profile), '{"name":"Ada Lovelace","email":"ada@lab.example","affiliation":"Example University","openreview":"~Ada_Lovelace1"}', 'tidied, and nothing beyond its own fields is kept (a contact number is no longer one of them)');
    eq((await (await send('GET', '/profile', a)).json()).profile.affiliation, 'Example University', 'it is there on the next read');
    eq((await (await send('GET', '/profile', b)).json()).profile.name, '', "somebody else's stays their own");
    eq((await (await send('GET', '/eois', a)).json()).profile.email, 'ada@lab.example', 'the portal gets it along with the forms');
    eq((await (await send('GET', '/me', a)).json()).user.role || null, null, 'a profile cannot give its owner a role');
    r = await send('PUT', '/profile', a, { name: 'Ada', email: 'not-an-address' }); j = await r.json();
    ok(r.status === 400 && j.fields.email === 'invalid', 'a malformed email is refused');
    r = await send('PUT', '/profile', a, { affiliation: 'x'.repeat(301) }); j = await r.json();
    ok(r.status === 400 && j.fields.affiliation === 'too_long', 'and over-long text');
    eq((await send('PUT', '/profile', a, null)).status, 400, 'no body at all');
    eq((await (await send('GET', '/profile', a)).json()).profile.name, 'Ada Lovelace', 'a refused change leaves the profile as it was');
    r = await send('PUT', '/profile', a, { name: 'Ada L.' }); j = await r.json();
    ok(r.status === 200 && j.profile.name === 'Ada L.' && j.profile.email === '', 'every field is optional; saving replaces the whole profile');
    const shut = makeEnv(db, { STAGE1_OPENS: '2020-01-01', STAGE1_CLOSES: '2020-02-01' });
    eq((await call(shut, '/profile', { method: 'PUT', body: JSON.stringify({ name: 'Ada Lovelace', affiliation: 'Example University' }), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + a } })).status, 200, 'the profile can be changed whatever the stages are');
    const pre = await call(env, '/profile', { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'PUT' } });
    ok(pre.status === 204 && /PUT/.test(pre.headers.get('Access-Control-Allow-Methods') || ''), 'the site is allowed to send the change');
  }

  console.log('the organising team');
  {
    const open = makeEnv(db, { STAGE1_OPENS: '2020-01-01' });
    const tok = async (p, c) => { const x = await signIn(open, p, c); return { t: x.body.token, id: x.body.user.id, role: x.body.user.role }; };
    const owner = await tok('github', 'gh-1'), helper = await tok('github', 'gh-2'), visitor = await tok('modelscope', 'ms-1');
    const get = (path, t) => call(open, path, { headers: t ? { Authorization: 'Bearer ' + t } : {} });
    const grant = (t, body) => post(open, '/admin/roles', body, { Authorization: 'Bearer ' + t });
    eq(owner.role, null, 'nobody is on the team to begin with');
    for (const path of ['/admin/eois', '/admin/users']) {
      eq((await get(path)).status, 401, path + ' needs a session');
      eq((await get(path, owner.t)).status, 403, path + ' is closed to an ordinary account');
    }
    eq((await grant(owner.t, { user_id: helper.id, admin: true })).status, 403, 'an ordinary account cannot let anybody in');

    db.prepare("INSERT INTO roles (user_id, role, granted_at) VALUES (?, 'owner', 0)").run(owner.id);
    eq((await (await get('/me', owner.t)).json()).user.role, 'owner', '/me tells an owner so');
    eq((await (await get('/me', visitor.t)).json()).user.role, null, 'and nobody else');

    await post(open, '/eois', { dataset_name: 'Visible to the team', affiliation: 'Lab', contact: 'v@lab.example', sim_type: ['Genesis'], description: 'd', authors: [{ name: 'V', email: 'v@lab.example', openreview: '' }] }, { Authorization: 'Bearer ' + visitor.t });
    let r = await get('/admin/eois', owner.t), j = await r.json();
    eq(r.status, 200, 'an owner can read what was filed');
    const mine = j.eois.find((e) => e.dataset_name === 'Visible to the team');
    ok(mine && mine.account.login === 'octo_ms' && mine.account.provider === 'modelscope' && mine.authors[0].email === 'v@lab.example', 'each form comes with the account that filed it');
    const same = (a, b, what) => eq(JSON.stringify(a), JSON.stringify(b), what);
    same([mine.submission, mine.manager, j.managers], [null, null, []], 'no data handed in, nobody in charge yet');
    db.prepare("INSERT INTO invites VALUES (?, 'team-one')").run(mine.id); db.prepare("INSERT INTO managers VALUES ('team-one', 'One', ?)").run(owner.id);
    const look = async () => { const x = await (await get('/admin/eois', owner.t)).json(); return [x.eois.find((e) => e.id === mine.id), x]; };
    let [now, all] = await look(); same([now.submission, now.manager, all.managers], [null, 'team-one', [{ account: 'team-one', name: 'One', user_id: owner.id }]], 'who was given it');
    const put = db.prepare("INSERT OR REPLACE INTO submissions (id, eoi_id, user_id, dataset_id, repo, revision, digest, files, bytes, token, card, created_at, updated_at, invited) VALUES (7, ?, ?, 'Lab/x', 'v/x', 'abc', 'd', 3, 900, 'secret-token', ?, 5, 6, 'team-two')");
    for (const [card, hours] of [['{"statistics":{"total_duration_hours":3.5}}', 3.5], ['{"total_duration_hours":4}', 4], ['{}', null], ['not json', null]]) { put.run(mine.id, visitor.id, card); [now, all] = await look(); same([now.submission.hours, now.submission.repo, now.submission.state, now.manager], [hours, 'v/x', 'submitted', 'team-two'], 'the data handed in, with its hours: ' + card); }
    ok(!JSON.stringify(all).includes('secret-token'), 'but not the token'); eq(all.eois.filter((e) => e.id === mine.id).length, 1, 'once');
    db.exec('DELETE FROM submissions; DELETE FROM invites; DELETE FROM managers');
    j = await (await get('/admin/users', owner.t)).json();
    ok(j.users.length >= 3 && j.users.every((u) => 'eois' in u && 'last_login_at' in u && 'role' in u), 'and the list of people, with roles and counts');
    ok(j.users.every((u) => u.profile && typeof u.profile.affiliation === 'string') && j.users.some((u) => u.profile.affiliation === 'Example University'), 'each person comes with what they put in their profile');
    eq(j.users.find((u) => u.id === visitor.id).eois, 1, 'the count is per person');
    eq(j.me.role, 'owner', 'the page is told who is asking');
    ok(!JSON.stringify(j).includes('token'), 'no session material in the list');

    eq((await get('/admin/eois', helper.t)).status, 403, 'not on the team yet');
    eq((await grant(owner.t, { user_id: helper.id, admin: true })).status, 200, 'an owner lets somebody in');
    eq((await get('/admin/eois', helper.t)).status, 200, 'who can then read');
    eq((await get('/admin/users', helper.t)).status, 200, 'both lists');
    eq((await (await get('/me', helper.t)).json()).user.role, 'admin', 'as an admin');
    eq((await grant(helper.t, { user_id: visitor.id, admin: true })).status, 403, 'an admin cannot let others in');
    eq((await grant(helper.t, { user_id: helper.id, admin: false })).status, 403, 'or change roles at all');
    eq((await get('/admin/eois', visitor.t)).status, 403, 'so the third account stays out');
    eq((await grant(owner.t, { user_id: owner.id, admin: false })).status, 400, 'an owner cannot be demoted from the page');
    eq((await grant(owner.t, { user_id: owner.id, admin: true })).status, 400, 'or turned into a plain admin');
    eq(db.prepare('SELECT role FROM roles WHERE user_id = ?').get(owner.id).role, 'owner', 'the owner is still the owner');
    eq((await grant(owner.t, { user_id: 987654, admin: true })).status, 404, 'somebody who never registered');
    eq((await grant(owner.t, { user_id: String(helper.id), admin: true })).status, 400, 'malformed requests');
    eq((await grant(owner.t, { user_id: helper.id, admin: 'yes' })).status, 400, '...of either kind');
    eq((await grant(owner.t, { user_id: helper.id, admin: true })).status, 200, 'letting somebody in twice is harmless');
    eq(db.prepare('SELECT COUNT(*) AS n FROM roles WHERE user_id = ?').get(helper.id).n, 1, 'and leaves one entry');
    eq((await grant(owner.t, { user_id: helper.id, admin: false })).status, 200, 'an owner takes it away again');
    eq((await get('/admin/eois', helper.t)).status, 403, 'and the door is shut at once, same session');
    eq((await call(open, '/admin/roles', { headers: { Authorization: 'Bearer ' + owner.t } })).status, 404, 'roles cannot be read with GET');
    eq((await get('/admin/secrets', owner.t)).status, 404, 'unknown admin paths');

    // the team removes a submission; its owner is told
    const del = (id, t, body) => call(open, '/admin/eois/' + id, { method: 'DELETE', headers: Object.assign({ Authorization: 'Bearer ' + t }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const seen = (id, t) => post(open, '/notices/' + id + '/read', {}, { Authorization: 'Bearer ' + t });
    eq((await del(mine.id, visitor.t)).status, 403, 'an ordinary account cannot remove through the admin door, even its own');
    eq((await del(mine.id)).status, 401, 'nor can nobody');
    eq((await (await get('/eois', visitor.t)).json()).notices.length, 0, 'no message before anything happened');
    eq((await del(mine.id, owner.t, { reason: 'Filed twice' })).status, 200, 'an owner removes a submission');
    eq((await del(mine.id, owner.t)).status, 404, 'once');
    ok(!(await (await get('/admin/eois', owner.t)).json()).eois.some((e) => e.id === mine.id), 'it is gone from the list');
    j = await (await get('/eois', visitor.t)).json();
    ok(!j.eois.some((e) => e.id === mine.id), 'and from its owner\'s');
    eq(j.notices.length, 1, 'who gets one message');
    ok(j.notices[0].kind === 'removed' && j.notices[0].dataset_name === 'Visible to the team' && j.notices[0].reason === 'Filed twice' && !('eoi' in j.notices[0]), 'naming the submission and the reason, nothing more');
    eq(JSON.parse(db.prepare('SELECT data FROM notices WHERE id = ?').get(j.notices[0].id).data).eoi.affiliation, 'Lab', 'what was removed is kept with the message');
    eq((await (await get('/eois', owner.t)).json()).notices.length, 0, 'nobody else sees it');
    eq((await seen(j.notices[0].id, owner.t)).status, 404, 'or can dismiss it');
    eq((await seen(j.notices[0].id, visitor.t)).status, 200, 'its owner dismisses it');
    eq((await seen(j.notices[0].id, visitor.t)).status, 404, 'once');
    eq((await (await get('/eois', visitor.t)).json()).notices.length, 0, 'and it does not come back');
    {
      const made = await (await post(open, '/eois', { dataset_name: 'Second', affiliation: 'Lab', contact: 'v@lab.example', sim_type: ['Genesis'], description: 'd', authors: [{ name: 'V', email: 'v@lab.example', openreview: '' }] }, { Authorization: 'Bearer ' + visitor.t })).json();
      eq((await grant(owner.t, { user_id: helper.id, admin: true })).status, 200, 'an admin');
      eq((await del(made.eoi.id, helper.t)).status, 200, 'can remove too, with no reason given');
      eq((await (await get('/eois', visitor.t)).json()).notices[0].reason, '', 'and the message says none');
      eq((await grant(owner.t, { user_id: helper.id, admin: false })).status, 200, '(back to no admin)');
    }
  }

  console.log('what went to the providers');
  ok(calls.filter((c) => c.url.includes('access_token') || c.url.includes('/oauth/token')).every((c) => c.body.includes('client_secret=') && c.body.includes('redirect_uri=')), 'token requests carry secret and callback address in the body');
  ok(calls.every((c) => !c.url.includes('secret')), 'no secret in any address');

  console.error = quiet;
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}
