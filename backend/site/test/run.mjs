/* Who sees the data pages before they open. Run with:  node backend/site/test/run.mjs */
import worker from '../worker.js';
let failed = 0;
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) { failed++; console.log('FAIL', what, a, 'wanted', b); } };
const role = { ['a'.repeat(43)]: 'admin', ['o'.repeat(43)]: 'owner', ['u'.repeat(43)]: null };
const env = {
  EARLY_UNTIL: '2999-01-01',
  ASSETS: { fetch: async (r) => new Response('file ' + new URL(r.url).pathname, { headers: { ETag: 'x', 'Cache-Control': 'public' } }) },
  AUTH: { fetch: async (r) => { const t = r.headers.get('Authorization').slice(7); return t in role ? Response.json({ user: { role: role[t] } }) : new Response('', { status: 401 }); } },
};
const get = async (path, token, e = env) => { const r = await worker.fetch(new Request('https://open-x-simulation.com' + path, { headers: token ? { Cookie: 'x=1; oxs_early=' + token } : {} }), e); return [r.status, await r.text()]; };
const [admin, owner, user] = Object.keys(role);
for (const p of ['/precheck.html', '/format.html', '/upload.html', '/%70recheck.html']) {
  eq(await get(p), [403, 'file /early.html'], p + ' for a visitor'); eq(await get(p, user), [403, 'file /early.html'], p + ' for a contributor'); eq(await get(p, 'z'.repeat(43)), [403, 'file /early.html'], p + ' with an old session');
  for (const t of [admin, owner]) eq((await get(p, t))[0], 200, p + ' for the team');
}
for (const p of ['/assets/precheck/oxs-validate-supplier-v1.zip', '/assets/precheck/oxs-example-fr3.zip', '/assets/precheck/fr3-parts.webp', '/assets/format/oxs-format-v1.0.zh.md', '/assets/upload.js', '/assets/text-upload.js', '/assets%2Fprecheck/text.js']) { eq((await get(p))[0], 404, p); eq((await get(p, admin))[0], 200, p + ' for the team'); }
for (const p of ['/', '/index.html', '/portal.html', '/assets/gallery/a.mp4']) eq((await get(p))[0], 200, p + ' stays public');
for (const p of ['/precheck.html', '/assets/precheck/text.js']) eq(await get(p, '', { ...env, EARLY_UNTIL: '2020-01-01' }), [200, 'file ' + p], p + ' once open');
const enter = (t, method = 'POST') => worker.fetch(new Request('https://open-x-simulation.com/early', { method, headers: { Authorization: 'Bearer ' + t } }), env);
let r = await enter(admin); eq([r.status, r.headers.get('Set-Cookie').startsWith('oxs_early=' + admin + ';'), /HttpOnly; Secure/.test(r.headers.get('Set-Cookie'))], [204, true, true], 'the team gets the cookie');
for (const t of [user, 'nonsense', '']) { r = await enter(t); eq([r.status, r.headers.get('Set-Cookie')], [403, null], 'nobody else does'); }
eq((await enter(admin, 'GET')).status, 405, 'only POST');
// the mail page: for the team only, whatever the day
const late = { ...env, EARLY_UNTIL: '2020-01-01' }, mail = async (path, cookie) => { const r = await worker.fetch(new Request('https://open-x-simulation.com' + path, { headers: cookie ? { Cookie: cookie } : {} }), late); return [r.status, r.status === 404 ? '' : await r.text(), r.headers.get('Cache-Control')]; };
for (const c of ['', 'oxs_team=' + user, 'oxs_team=' + 'z'.repeat(43), 'oxs_early=' + admin, 'xoxs_team=' + admin]) {
  for (const p of ['/mail.html', '/%6dail.html']) eq(await mail(p, c), [403, 'file /team.html', 'private, no-store'], p + ' with ' + c);
  eq((await mail('/assets/mail.js', c))[0], 404, 'its script with ' + c);
}
for (const t of [admin, owner]) for (const p of ['/mail.html', '/assets/mail.js']) eq(await mail(p, 'a=b; oxs_team=' + t), [200, 'file ' + p, 'private, no-store'], p + ' for the team');
const knock = (t) => worker.fetch(new Request('https://open-x-simulation.com/team', { method: 'POST', headers: { Authorization: 'Bearer ' + t } }), late);
r = await knock(admin); eq([r.status, r.headers.get('Set-Cookie')], [204, 'oxs_team=' + admin + '; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Strict'], 'the team gets its cookie');
for (const t of [user, 'nonsense', '']) { r = await knock(t); eq([r.status, r.headers.get('Set-Cookie')], [403, null], 'nobody else gets it'); }
role[admin] = null; eq((await mail('/mail.html', 'oxs_team=' + admin))[0], 403, 'taken off the team: out at once'); role[admin] = 'admin';
console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
