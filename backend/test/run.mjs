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

  console.log('what went to the providers');
  ok(calls.filter((c) => c.url.includes('access_token') || c.url.includes('/oauth/token')).every((c) => c.body.includes('client_secret=') && c.body.includes('redirect_uri=')), 'token requests carry secret and callback address in the body');
  ok(calls.every((c) => !c.url.includes('secret')), 'no secret in any address');

  console.error = quiet;
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}
