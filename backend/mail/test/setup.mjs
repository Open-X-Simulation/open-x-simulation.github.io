/* What both test files share. The sign-in service is the real worker; Resend is a stand-in (resend.mjs), so nothing is emailed. */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import worker from '../src/worker.js';
import auth from '../../src/worker.js';
import { standIn, HOOK_SECRET } from './resend.mjs';
import { d1, freshDb, makeEnv } from '../../test/run.mjs';

let passed = 0, failed = 0;
export const ok = (c, what) => { if (c) passed++; else { failed++; console.log('  FAIL  ' + what); } };
export const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + '  (got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b) + ')');
console.error = () => {};
export const users = freshDb(), authEnv = makeEnv(users), db = new DatabaseSync(':memory:'), post = standIn();
db.exec('PRAGMA foreign_keys = ON');
for (let i = 0; i < 2; i++) db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
globalThis.fetch = post.fetch;
export const env = { RESEND: post.url, SITE_ORIGIN: 'https://open-x-simulation.com', SENDING: 'on', RECEIVING: 'on', FORWARDING_CHECKED: 'on', RESEND_API_KEY: 're_send', RESEND_READ_KEY: 're_read', RESEND_HOOK_SECRET: HOOK_SECRET,
  AUTH: { fetch: (r) => auth.fetch(r, authEnv) }, DB: { prepare: d1(db).prepare, async batch(l) { const o = []; for (const s of l) o.push(await s.all()); return o; } } };
export const add = (id, login, role, email) => {
  users.prepare("INSERT INTO users (id, provider, provider_id, login, name, email, created_at, last_login_at) VALUES (?, 'github', ?, ?, ?, ?, 0, 0)").run(id, String(id), login, login.toUpperCase(), email);
  if (role) users.prepare('INSERT INTO roles (user_id, role, granted_at) VALUES (?, ?, 0)').run(id, role);
  const t = login.padEnd(43, 'x'); users.prepare('INSERT INTO sessions VALUES (?, ?, 0, ?)').run(createHash('sha256').update(t).digest('hex'), id, Date.now() + 1e9); return t;
};
export const owner = add(1, 'owner', 'owner', 'owner@oxs.example'), admin = add(2, 'admin', 'admin', 'admin@oxs.example'), plain = add(3, 'plain', null, 'plain@lab.example');
add(4, 'nomail', null, null);
users.prepare('INSERT INTO eois (user_id, dataset_name, data, created_at, updated_at) VALUES (3, ?, ?, 0, 0)').run('D', JSON.stringify({ dataset_name: 'D', contact: 'PI@lab.example', authors: [{ name: 'Pia', email: 'pi@lab.example' }, { name: 'Ann', email: 'ann@lab.example' }, { name: 'Bad', email: 'bad@lab' }] }));
export const call = async (method, path, token, body, e = env) => { const r = await worker.fetch(new Request('https://mailer.test' + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), Origin: 'https://open-x-simulation.com' }, body: body && JSON.stringify(body) }), e); return [r.status, await r.json().catch(() => null)]; };
export const hook = async (init) => (await worker.fetch(new Request('https://mailer.test/hook', init), env)).status;
export const states = (id) => db.prepare('SELECT state, COUNT(*) AS n FROM recipients WHERE mail_id = ? GROUP BY state ORDER BY state').all(id).map((r) => r.state + ' ' + r.n).join(', ');
export const clear = () => { db.exec('DELETE FROM recipients; DELETE FROM mails; DELETE FROM inbox; DELETE FROM stops; DELETE FROM health; DELETE FROM heads'); post.threads.length = 0; post.letters.clear(); post.bytes.clear(); post.over.clear(); post.broken.clear(); post.host = null; post.listAnswer = null; post.lists = 0; post.emails.length = 0; post.requests.length = 0; post.answer = null; };

export const many = (n) => { const id = db.prepare("INSERT INTO mails (kind, subject, body, version, by_user, by_name, created_at) VALUES ('group', 's', 'b', 'v" + Math.random() + "', 1, 'o', 0) RETURNING id, version").get(); for (let i = 0; i < n; i++) db.prepare('INSERT INTO recipients (mail_id, email) VALUES (?, ?)').run(id.id, 'p' + i + '@lab.example'); return id; };
export const go = (m, n) => call('POST', '/mails/' + m.id + '/send', admin, { version: m.version, count: n }), tend = (e = env) => worker.scheduled({}, e);
export const end = (what) => { console.log(what + ': ' + passed + ' passed' + (failed ? ', ' + failed + ' FAILED' : '')); process.exit(failed ? 1 : 0); };
export { worker };
