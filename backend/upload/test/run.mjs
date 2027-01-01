/* Tests for the upload service. Run with:  node backend/upload/test/run.mjs   (Node 22.5 or newer)
   ModelScope is a stand-in here (hub.mjs), so nothing leaves this machine.
   The last part runs the real verifier (assets/precheck/) and needs `uv`; it is skipped without it. */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, generateKeyPairSync, sign as signWith } from 'node:crypto';
import { execFile, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { standIn } from './hub.mjs';

const here = new URL('.', import.meta.url);
const sha = (v) => createHash('sha256').update(v).digest('hex');
let passed = 0, failed = 0;
const ok = (cond, what) => { if (cond) passed++; else { failed++; console.log('  FAIL  ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + '  (got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b) + ')');

// ── D1, as far as the worker uses it ──
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON');
db.exec(readFileSync(new URL('../../schema.sql', here), 'utf8'));
for (let i = 0; i < 2; i++) db.exec(readFileSync(new URL('../schema.sql', here), 'utf8'));   // safe to run again
const DB = {
  prepare(sql) {
    let args = [];
    const st = {
      bind(...a) { args = a; return st; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async run() { return st.all(); },
      async all() { return { results: db.prepare(sql).all(...args) }; },
    };
    return st;
  },
  async batch(list) {
    db.exec('BEGIN');
    try { const out = []; for (const st of list) out.push(await st.all()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
};
const hub = await standIn();
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const env = { DB, SITE_ORIGIN: 'https://open-x-simulation.com', TEAM_KEY: 'team-key-0123456789abcdef', UPLOAD_OPENS: day(-1), UPLOAD_CLOSES: day(1), MIN_HOURS: '2', INVITE: 'team-one team-two', ...hub.settings };
console.error = () => {};   // the worker logs the failures we provoke on purpose

// ── people and calls ──
function person(login, role) {
  const id = db.prepare("INSERT INTO users (provider, provider_id, login, created_at, last_login_at) VALUES ('github', ?, ?, 0, 0) RETURNING id").get(login, login).id;
  const session = 'session-of-' + login + '-0123456789';
  db.prepare('INSERT INTO sessions VALUES (?, ?, 0, ?)').run(sha(session), id, Date.now() + 1e8);
  if (role) db.prepare('INSERT INTO roles (user_id, role, granted_at) VALUES (?, ?, 0)').run(id, role);
  return { id, session };
}
const eoi = (user, name) => db.prepare("INSERT INTO eois (user_id, dataset_name, data, created_at, updated_at) VALUES (?, ?, '{}', 0, 0) RETURNING id").get(user.id, name).id;
async function call(method, path, auth, body, e = env) {
  const r = await worker.fetch(new Request('https://upload.example' + path, { method, headers: auth ? { Authorization: 'Bearer ' + auth } : {}, body: body && JSON.stringify(body) }), e);
  return { status: r.status, body: await r.json() };
}
const post = (path, auth, body, e) => call('POST', path, auth, body || {}, e);
const card = (id, change) => JSON.stringify({ schema_version: 'OXS-Format-v1.0', dataset_id: id, compliance_level: 'level_1', license: 'CC-BY-NC-4.0', authors: [{ name: 'A' }], statistics: { total_duration_hours: 3 }, ...change });
const digest = (files) => sha(JSON.stringify(Object.keys(files).filter((p) => p !== 'oxs_token.txt').sort().map((p) => [p, Buffer.byteLength(files[p]), sha(files[p])])));
const code = (id) => sha('oxs-submission:' + id).slice(0, 48);
const CHECKER = /'(OXS-DVC-[\d.]+)': '(\w{64})'/.exec(readFileSync(new URL('../src/worker.js', here), 'utf8'));
const newKey = () => { const k = generateKeyPairSync('ed25519'); return { secret: k.privateKey, kid: sha(k.publicKey.export({ type: 'spki', format: 'der' }).subarray(12)) }; };
const KEY = newKey();
const sign = (claims, key = KEY, head = {}) => {
  const body = [{ alg: 'EdDSA', typ: 'oxs-receipt+jws', kid: key.kid, ...head }, claims].map((v) => Buffer.from(JSON.stringify(v)).toString('base64url')).join('.');
  return body + '.' + signWith(null, Buffer.from(body), key.secret).toString('base64url');
};
// what a contributor uploads: the files and the token that goes with them
function dataset(id, submission, extra = {}, change = {}) {
  const files = { 'meta/dataset_card.json': card(id), 'data/chunk-000/file-000.parquet': 'data of ' + id, ...extra };
  const token = sign({ version: CHECKER[1], bundle_sha256: CHECKER[2], mode: 'submission', status: 'PASS', format_status: 'PASS', eligibility: { status: 'ELIGIBLE', measured_seconds: 7200 }, dataset_id: id, dataset_sha256: digest(files), observed: { files: Object.keys(files).length }, nonce: code(submission), exp: Date.now() / 1000 + 600, ...change });
  return { token, digest: digest(files), files: { 'README.md': 'made by ModelScope', '.gitattributes': 'x', ...files, 'oxs_token.txt': token + '\n' } };
}
const ann = person('ann'), bob = person('bob'), boss = person('boss', 'admin');
const a1 = eoi(ann, 'one'), a2 = eoi(ann, 'two'), b1 = eoi(bob, 'bob');
const url = 'https://www.modelscope.cn/datasets/', given = (id) => (db.prepare('SELECT account FROM invites WHERE eoi_id = ?').get(id) || {}).account;
const whom = async (who, e) => (await call('GET', '/submissions', who.session, null, e)).body.invite;
const send = async (who, eoi_id, repo, token, e) => post('/submissions', who.session, { eoi_id, repo, token, invited: given(eoi_id) || (await whom(who))[eoi_id] }, e);
const error = (r) => [r.status, r.body.error];

console.log('handing in');
const one = dataset('LabA/one', a1), rev = hub.push('ann/one', one.files);
let r = await send(ann, a1, url + 'ann/one/files?x=1', ' ' + one.token + '\n');
eq([r.status, r.body.repo, r.body.revision, r.body.files, r.body.state, r.body.dataset_id], [200, 'ann/one', rev, 2, 'submitted', 'LabA/one'], 'accepts the address as copied from the browser');
r = await send(ann, a1, 'ann/one', one.token); eq(r.status, 200, 'the same again does no harm, short address');
r = await call('GET', '/submissions', ann.session); eq([r.body.submissions.length, r.body.opens], [1, env.UPLOAD_OPENS], 'listed'); ok(!('token' in r.body.submissions[0]) && !('card' in r.body.submissions[0]), 'without the bulky parts');
eq((await call('GET', '/submissions', bob.session)).body.submissions, [], "nobody else's");
eq(r.body.codes, { [a1]: code(a1), [a2]: code(a2) }, 'with the codes for the check');
for (const [what, own] of [['README.md', { 'README.md': 'my own' }], ['.gitattributes too', { 'README.md': 'my own', '.gitattributes': 'mine' }]]) {
  const d = dataset('LabA/one', a1, own); hub.push('ann/readme', d.files); eq((await send(ann, a1, 'ann/readme', d.token)).status, 200, 'a dataset with its own ' + what);
}
await send(ann, a1, 'ann/one', one.token);
eq(hub.credentials, 0, 'ModelScope is asked without any credential');

console.log('whom to invite');
{
  const TEAM = ['team-one', 'team-two', 'team-three', 'team-four'], many = { ...env, INVITE: TEAM.join(' ') }, spread = () => TEAM.map((t) => db.prepare('SELECT COUNT(*) n FROM invites i JOIN eois e ON e.id = i.eoi_id WHERE account = ?').get(t).n);
  const before = await whom(ann, many); eq(Object.keys(before), [String(a1), String(a2)], 'one account for each of mine, and only mine');
  const people = Array.from({ length: 21 }, (_, i) => person('p' + i)), theirs = people.map((p) => eoi(p, 'x'));
  await Promise.all(people.map((p) => whom(p, many)));
  let n = spread(); ok(Math.max(...n) - Math.min(...n) <= 1 && n.reduce((a, b) => a + b) >= 23, 'evenly, also when all come at once: ' + n);
  eq(await whom(ann, many), before, 'and it stays');
  const held = db.prepare('SELECT eoi_id, account FROM invites ORDER BY eoi_id').all();
  eq(Object.values(await whom(person('new'), many)), [], 'nobody without a submission');
  const late = person('late'), l1 = eoi(late, 'late'); eq(await whom(late, { ...many, UPLOAD_OPENS: day(5) }), {}, 'none before the opening'); eq(given(l1), undefined, 'and none is used up');
  const three = { ...many, INVITE: TEAM.slice(0, 3).join(' ') }; for (const p of [ann, ...people]) await whom(p, three);
  n = spread(); ok(n[3] === 0 && Math.max(...n.slice(0, 3)) - Math.min(...n.slice(0, 3)) <= 2, 'an account that left is replaced: ' + n);
  ok(held.every((h) => h.account === 'team-four' || given(h.eoi_id) === h.account), 'the others keep theirs');
  for (const p of people) db.prepare('DELETE FROM users WHERE id = ?').run(p.id); db.prepare('DELETE FROM eois WHERE id IN (' + theirs.join() + ')').run(); db.prepare('DELETE FROM invites').run();
  r = await send(ann, a1, 'ann/one', one.token); eq([r.status, r.body.invited], [200, given(a1)], 'the account is noted with the dataset');
  const other = given(a1) === 'team-one' ? 'team-two' : 'team-one'; r = await post('/submissions', ann.session, { eoi_id: a1, repo: 'ann/one', token: one.token, invited: other });
  eq([...error(r), r.body.account], [400, 'not_invited', given(a1)], 'not one of my choice; the answer names the right one');
  db.prepare('DELETE FROM invites WHERE eoi_id = ?').run(a1); eq(error(await post('/submissions', bob.session, { eoi_id: a1, repo: 'ann/one', token: one.token, invited: 'team-one' })), [404, 'not_found'], "nothing for somebody else's submission"); eq(given(a1), undefined, 'and nothing given out'); await whom(ann);
}

console.log('refusing');
for (const invited of [undefined, null, '', true, 'someone', 'team-one team-two', [given(a1)]]) eq(error(await post('/submissions', ann.session, { eoi_id: a1, repo: 'ann/one', token: one.token, invited })), [400, 'not_invited'], 'not a yes: ' + JSON.stringify(invited));
eq(error(await send(ann, a1, 'ann/one', 'hello')), [400, 'bad_token'], 'not a token');
for (const bad of [one.token.slice(0, 200), one.token.split('.').slice(0, 2).join('.'), sign([]), sign({ version: CHECKER[1] }), 'a.b.c']) eq(error(await send(ann, a1, 'ann/one', bad)), [400, 'bad_token'], 'half a token');
for (const [change, wanted] of [[{ version: 'OXS-DVC-1.2.1' }, 'old_checker'], [{ version: 'constructor' }, 'old_checker'], [{ bundle_sha256: 'f'.repeat(64) }, 'old_checker'], [{ mode: 'preflight' }, 'not_passed'], [{ status: 'REVIEW' }, 'not_passed'], [{ eligibility: { status: 'ELIGIBLE', measured_seconds: 7199 } }, 'not_passed'], [{ eligibility: null }, 'not_passed'], [{ exp: 1 }, 'expired'], [{ nonce: null }, 'other_submission']]) eq(error(await send(ann, a1, 'ann/one', dataset('LabA/one', a1, {}, change).token)), [409, wanted], JSON.stringify(change));
for (const bad of ['https://huggingface.co/datasets/a/b', 'https://evil.example/datasets/a/b', '../x', 'a', 'https://www.modelscope.cn/models/a/b', 5]) eq(error(await send(ann, a1, bad, one.token)), [400, 'bad_repo'], 'address ' + bad);
eq(error(await send(ann, a2, 'ann/one', one.token)), [409, 'other_submission'], 'a token for another submission of mine');
eq(error(await send(bob, a1, 'ann/one', one.token)), [404, 'not_found'], "somebody else's submission");
eq(error(await send(bob, b1, 'ann/one', dataset('LabA/one', b1).token)), [409, 'token_differs'], "a token of my own for somebody else's repository");
eq(error(await send(ann, a1, 'ann/none', one.token)), [404, 'repo_missing'], 'no such repository');
hub.push('ann/secret', one.files, false); eq(error(await send(ann, a1, 'ann/secret', one.token)), [404, 'repo_missing'], 'a private repository');
const { 'oxs_token.txt': _, ...bare } = one.files; hub.push('ann/bare', bare); eq(error(await send(ann, a1, 'ann/bare', one.token)), [409, 'token_missing'], 'token not uploaded');
hub.push('ann/empty', {}); eq(error(await send(ann, a1, 'ann/empty', one.token)), [409, 'token_missing'], 'empty repository');
for (const [what, files] of [['a changed file', { ...one.files, 'data/chunk-000/file-000.parquet': 'other' }], ['an extra file', { ...one.files, 'data/more.parquet': 'x' }], ['a missing file', { ...one.files, 'data/chunk-000/file-000.parquet': undefined }], ['a renamed file', { ...one.files, 'data/chunk-000/file-000.parquet': undefined, 'data/z.parquet': 'data of LabA/one' }]]) {
  hub.push('ann/odd', Object.fromEntries(Object.entries(files).filter(([, v]) => v !== undefined)));
  r = await send(ann, a1, 'ann/odd', one.token); eq(error(r), [409, 'files_differ'], what); eq([r.body.checked, r.body.found], [2, what === 'an extra file' ? 3 : 2], 'says how many');
}
const poor = dataset('LabA/one', a1, { 'meta/dataset_card.json': card('LabA/other', { statistics: { total_duration_hours: 1 }, license: '' }) }); hub.push('ann/poor', poor.files);
r = await send(ann, a1, 'ann/poor', poor.token); eq([r.status, r.body.problems.length], [400, 3], 'a made-up token does not get past the card');
for (const license of ['CC-BY-4.0', 'cc-by-nc-4.0', null]) { const other = dataset('LabA/one', a1, { 'meta/dataset_card.json': card('LabA/one', { license }) }); hub.push('ann/licence', other.files); r = await send(ann, a1, 'ann/licence', other.token); eq([r.status, r.body.problems], [400, ['dataset_card.json: license must be "CC-BY-NC-4.0"']], 'the licence ' + license); }
const twin = dataset('LabA/one', b1); hub.push('bob/copy', twin.files); eq(error(await send(bob, b1, 'bob/copy', twin.token)), [409, 'taken'], 'the same dataset for a second submission');
hub.down = true; eq(error(await send(ann, a1, 'ann/one', one.token)), [502, 'modelscope'], 'ModelScope is down'); hub.down = false;
eq(error(await send(ann, a1, 'ann/one', one.token, { ...env, UPLOAD_OPENS: day(5) })), [403, 'closed'], 'before the opening'); eq(error(await send(ann, a1, 'ann/one', one.token, { ...env, UPLOAD_CLOSES: day(-2) })), [403, 'closed'], 'after the end');
const t1 = eoi(boss, 'try'), tr = dataset('Team/try', t1); hub.push('boss/try', tr.files); eq((await send(boss, t1, 'boss/try', tr.token, { ...env, UPLOAD_OPENS: day(5) })).status, 200, 'the team may try it earlier');
eq((await call('GET', '/submissions')).status, 401, 'signed out');
eq((await call('GET', '/submissions', ann.session)).body.submissions[0].revision, rev, 'none of this changed what was handed in');

console.log('large repositories');
const many = dataset('LabA/two', a2, Object.fromEntries(Array.from({ length: 1700 }, (_, i) => ['data/chunk-000/f' + i + '.parquet', 'n' + i])));
hub.push('ann/two', many.files); hub.asked = 0; r = await send(ann, a2, 'ann/two', many.token); eq([r.status, r.body.files, hub.asked], [200, 1702, 6], 'read in pages');
hub.onPage = (n) => { if (n === 1) { hub.onPage = null; hub.push('ann/two', { ...many.files, 'data/x': 'x' }); } }; r = await send(ann, a2, 'ann/two', many.token); eq(r.status, 200, 'a push while it is being read does not mix two versions');
const { size } = hub.repos.get('ann/two').commits[0].files; ok(size > 1700, 'the stand-in keeps old versions');
hub.push('ann/huge', Object.fromEntries(Array.from({ length: 15100 }, (_, i) => ['data/' + i, 'x']))); eq(error(await send(ann, a2, 'ann/huge', many.token)), [409, 'too_many_files'], 'too many files');

console.log('changing and withdrawing');
const newer = dataset('LabA/one', a1, { 'data/more.parquet': 'more' }), rev2 = hub.push('ann/one', newer.files);
eq(error(await send(ann, a1, 'ann/one', one.token)), [409, 'token_differs'], 'the old token no longer fits');
r = await send(ann, a1, 'ann/one', newer.token); eq([r.status, r.body.revision, r.body.files], [200, rev2, 3], 'handed in again after a change'); const id = r.body.id;
eq((await call('DELETE', '/submissions/' + id, bob.session)).status, 404, "not somebody else's");

console.log('the team');
const T = env.TEAM_KEY;
eq((await call('GET', '/team/submissions', ann.session)).status, 403, 'contributors stay out'); eq((await call('GET', '/team/submissions', 'x'.repeat(30))).status, 401, 'a wrong key');
r = await call('GET', '/team/submissions', boss.session); const seen = r.body.submissions.find((s) => s.id === id); ok(seen.token === newer.token && seen.digest === newer.digest, 'an admin sees token and digest');
eq((await post('/team/submissions/' + id + '/check', T)).body, { same: true, revision: rev2 }, 'unchanged since');
eq(error(await post('/team/submissions/' + id + '/state', T, { state: 'accepted', digest: one.digest })), [409, 'changed'], 'accepting something that was replaced meanwhile');
eq((await post('/team/submissions/' + id + '/state', T, { state: 'accepted', digest: seen.digest })).body, { state: 'accepted' }, 'accepted');
eq(error(await send(ann, a1, 'ann/one', newer.token)), [409, 'accepted'], 'then it can no longer be replaced'); eq(error(await call('DELETE', '/submissions/' + id, ann.session)), [409, 'accepted'], '... nor withdrawn');
hub.push('ann/one', one.files); eq((await post('/team/submissions/' + id + '/check', T)).body.same, false, 'a change afterwards is noticed');
hub.repos.get('ann/one').isPublic = false; eq((await post('/team/submissions/' + id + '/check', T)).body, { same: false, problem: 'repo_missing' }, '... and when it is made private');
hub.down = true; eq((await post('/team/submissions/' + id + '/check', T)).status, 502, 'ModelScope being down is not taken for a change'); hub.down = false;
await post('/team/submissions/' + id + '/state', T, { state: 'submitted' }); eq((await call('DELETE', '/submissions/' + id, ann.session)).status, 200, 'given back, it can be withdrawn');
const bobs = dataset('LabA/two', b1, { 'data/b': 'b' }); hub.push('bob/two', bobs.files); eq(error(await send(bob, b1, 'bob/two', bobs.token)), [409, 'taken'], 'an ID in use');
db.prepare('DELETE FROM eois WHERE id = ?').run(a2); eq((await send(bob, b1, 'bob/two', bobs.token)).status, 200, 'withdrawing the interest frees the ID');

if (spawnSync('uv', ['--version']).status === 0) {
  console.log('with the real verifier');
  const tmp = mkdtempSync(join(tmpdir(), 'oxs-')), set = join(tmp, 'set'), file = (p) => new URL(p, here).pathname, kit = join(tmp, 'oxs-validate/scripts');
  const go = (cmd, ...args) => { const p = spawnSync(cmd, args, { cwd: tmp }); return { status: p.status, out: String(p.stdout) + p.stderr }; };
  const verifier = (...args) => go('uv', 'run', '--quiet', '--python', '3.12', '--with-requirements', join(kit, 'requirements.txt'), 'python', join(kit, 'oxs.py'), ...args);
  eq(go('python3', '-m', 'zipfile', '-e', file('../../../assets/precheck/oxs-validate-supplier-v1.zip'), tmp).status, 0, 'the download unpacks');
  let run = go('uv', 'run', '--quiet', file('sample.py'), set, '--long'); eq(run.status, 0, 'a dataset to check  ' + run.out);
  writeFileSync(join(set, 'data/\u{1F600} \uFFE0 \u00e9.txt'), 'x'); writeFileSync(join(set, 'data/\uFFE0 "q" \u2028.txt'), 'y');      // names that are easy to sort or write differently
  const c1 = eoi(ann, 'drawer'); run = verifier('keygen', join(tmp, 'key')); eq(run.status, 0, 'a key  ' + run.out);
  run = verifier('run', set, '--key', join(tmp, 'key/private.pem'), '--nonce', code(c1), '--out', join(tmp, 'out')); eq(run.status, 0, 'passes  ' + run.out);
  const token = readFileSync(join(tmp, 'out/token.txt'), 'utf8');
  const files = Object.fromEntries(readdirSync(set, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => { const p = join(f.parentPath, f.name); return [p.slice(set.length + 1), readFileSync(p)]; }));
  hub.push('ann/drawer', { 'README.md': 'made by ModelScope', '.gitattributes': 'x', ...files, 'oxs_token.txt': token });
  r = await send(ann, c1, 'ann/drawer', token); eq([r.status, r.body.dataset_id, r.body.files], [200, 'ExampleLab/drawer', 8], 'its token is accepted here');
  const compare = (repo) => new Promise((done) => execFile('python3', [file('../../../assets/precheck/oxs_compare.py'), join(tmp, 'out/local/manifest.json'), repo, '--site', hub.site], (e, out, err) => done({ status: e ? e.code : 0, out: out + err })));       // not spawnSync: the stand-in runs in this process
  run = await compare('ann/drawer'); eq([run.status, /same/.test(run.out)], [0, true], 'the comparison agrees  ' + run.out);
  const { 'meta/tasks.jsonl': gone, ...fewer } = files; hub.push('ann/drawer', { ...fewer, 'data/new': 'x', 'meta/dataset_card.json': '{}' });
  run = await compare('ann/drawer'); eq([run.status, ...['missing', 'extra', 'different'].map((w) => run.out.includes(w))], [1, true, true, true], 'and names what differs  ' + run.out);
  rmSync(tmp, { recursive: true });
} else console.log('the real verifier: skipped, uv is not installed');

hub.close();
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
