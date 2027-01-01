/* Tests for the mail service. Run with:  node backend/mail/test/run.mjs   (Node 22.5 or newer)
   The sign-in service is the real worker; Resend is a stand-in (resend.mjs), so nothing is emailed. */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import worker from '../src/worker.js';
import auth from '../../src/worker.js';
import { standIn, HOOK_SECRET } from './resend.mjs';
import { d1, freshDb, makeEnv } from '../../test/run.mjs';

let passed = 0, failed = 0;
const ok = (c, what) => { if (c) passed++; else { failed++; console.log('  FAIL  ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + '  (got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b) + ')');
console.error = () => {};
const users = freshDb(), authEnv = makeEnv(users), db = new DatabaseSync(':memory:'), post = standIn();
db.exec('PRAGMA foreign_keys = ON');
for (let i = 0; i < 2; i++) db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
globalThis.fetch = post.fetch;
const env = { RESEND: post.url, SITE_ORIGIN: 'https://open-x-simulation.com', SENDING: 'on', RESEND_API_KEY: 're_send', RESEND_READ_KEY: 're_read', RESEND_HOOK_SECRET: HOOK_SECRET,
  AUTH: { fetch: (r) => auth.fetch(r, authEnv) }, DB: { prepare: d1(db).prepare, async batch(l) { const o = []; for (const s of l) o.push(await s.all()); return o; } } };
const add = (id, login, role, email) => {
  users.prepare("INSERT INTO users (id, provider, provider_id, login, name, email, created_at, last_login_at) VALUES (?, 'github', ?, ?, ?, ?, 0, 0)").run(id, String(id), login, login.toUpperCase(), email);
  if (role) users.prepare('INSERT INTO roles (user_id, role, granted_at) VALUES (?, ?, 0)').run(id, role);
  const t = login.padEnd(43, 'x'); users.prepare('INSERT INTO sessions VALUES (?, ?, 0, ?)').run(createHash('sha256').update(t).digest('hex'), id, Date.now() + 1e9); return t;
};
const owner = add(1, 'owner', 'owner', 'owner@oxs.example'), admin = add(2, 'admin', 'admin', 'admin@oxs.example'), plain = add(3, 'plain', null, 'plain@lab.example');
add(4, 'nomail', null, null);
users.prepare('INSERT INTO eois (user_id, dataset_name, data, created_at, updated_at) VALUES (3, ?, ?, 0, 0)').run('D', JSON.stringify({ dataset_name: 'D', contact: 'PI@lab.example', authors: [{ name: 'Pia', email: 'pi@lab.example' }, { name: 'Ann', email: 'ann@lab.example' }, { name: 'Bad', email: 'bad@lab' }] }));
const call = async (method, path, token, body, e = env) => { const r = await worker.fetch(new Request('https://mailer.test' + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), Origin: 'https://open-x-simulation.com' }, body: body && JSON.stringify(body) }), e); return [r.status, await r.json().catch(() => null)]; };
const hook = async (init) => (await worker.fetch(new Request('https://mailer.test/hook', init), env)).status;
const states = (id) => db.prepare('SELECT state, COUNT(*) AS n FROM recipients WHERE mail_id = ? GROUP BY state ORDER BY state').all(id).map((r) => r.state + ' ' + r.n).join(', ');
const clear = () => { db.exec('DELETE FROM recipients; DELETE FROM mails; DELETE FROM inbox; DELETE FROM stops'); post.emails.length = 0; post.requests.length = 0; post.answer = null; };

// who may: every call, for a visitor, a made-up session, a contributor
const paths = [['GET', '/status'], ['GET', '/people'], ['GET', '/mails'], ['GET', '/mails/1'], ['POST', '/mails'], ['POST', '/mails/1/test'], ['POST', '/mails/1/send'], ['POST', '/mails/1/stop'], ['DELETE', '/mails/1'], ['GET', '/inbox'], ['GET', '/inbox/1'], ['POST', '/inbox/1/reply'], ['POST', '/stops']];
for (const [m, p] of paths) {
  eq(await call(m, p, null, m === 'POST' ? {} : undefined), [401, { error: 'signed_out' }], m + p + ' for a visitor');
  eq(await call(m, p, 'z'.repeat(43), m === 'POST' ? {} : undefined), [401, { error: 'signed_out' }], m + p + ' with a made-up session');
  eq(await call(m, p, plain, m === 'POST' ? {} : undefined), [403, { error: 'forbidden' }], m + p + ' for a contributor');
}
eq((await call('GET', '/status', admin))[1], { sending: true, receiving: true, used: 0, limit: 100, group_limit: 90, unread: 0 }, 'status');
ok(!JSON.stringify(await call('GET', '/status', owner)).includes('re_'), 'no key in an answer');

// who can be written to
let r = (await call('GET', '/people', admin))[1].people;
eq(r.map((p) => p.email + ':' + p.groups.join('+')).sort(), ['PI@lab.example:contact+author', 'admin@oxs.example:registered', 'ann@lab.example:author', 'owner@oxs.example:registered', 'plain@lab.example:registered'], 'people, each address once');
eq(r.find((p) => p.email === 'PI@lab.example').name, 'Pia', 'the contact by their own name');

// a draft, its preview, and only that is sent
const draft = { subject: 'Hello\r\nBcc: x@y.zz', body: 'Dear {name},\n\nsee https://open-x-simulation.com/upload.html.\n<script>alert(1)</script>', to: ['pi@lab.example', 'PI@lab.example', 'plain@lab.example'] };
for (const [b, e] of [[{ ...draft, to: ['stranger@else.example'] }, 'not_known'], [{ ...draft, to: [] }, 'nobody'], [{ ...draft, subject: ' ' }, 'invalid'], [{ ...draft, body: '' }, 'invalid']]) eq(await call('POST', '/mails', admin, b), [400, { error: e }], 'refused: ' + e);
let d = (await call('POST', '/mails', admin, draft))[1];
eq([d.count, d.subject], [2, 'Hello Bcc: x@y.zz'], 'two people, one line of subject');
ok(d.html.includes('Dear Pia') && d.html.includes('&lt;script&gt;') && !d.html.includes('<script') && d.html.includes('href="https://open-x-simulation.com/upload.html"'), 'preview');
eq((await call('POST', '/mails/' + d.id + '/send', admin, { version: 'old', count: 2 }))[0], 409, 'another version is not sent');
eq((await call('POST', '/mails/' + d.id + '/send', admin, { version: d.version, count: 3 }))[0], 409, 'nor another number of people');
const old = d; d = (await call('POST', '/mails', owner, { ...draft, id: d.id, body: draft.body + ' more' }))[1];
eq([d.id, (await call('POST', '/mails/' + d.id + '/send', admin, { version: old.version, count: 2 }))[0], post.emails.length], [old.id, 409, 0], 'changed after the preview: not sent');
eq((await call('POST', '/mails/' + d.id + '/test', admin, {}))[1], { to: 'admin@oxs.example', state: 'sent', error: null }, 'a test goes to oneself');
ok(post.emails.length === 1 && post.emails[0].subject.startsWith('[Test] '), 'and only there'); post.emails.length = 0;
let two = await Promise.all([1, 2].map(() => call('POST', '/mails/' + d.id + '/send', admin, { version: d.version, count: 2 })));
eq(two.map((x) => x[0]).sort(), [200, 409], 'two clicks, one sending');
eq(post.emails.map((m) => [m.from, m.to, m.reply_to]), [['Open X-Simulation <contact@open-x-simulation.com>', ['PI@lab.example'], 'contact@open-x-simulation.com'], ['Open X-Simulation <contact@open-x-simulation.com>', ['plain@lab.example'], 'contact@open-x-simulation.com']], 'one email each, from contact@');
ok(!('bcc' in post.emails[0]) && post.emails[0].html === d.html, 'what was previewed is what was sent');
eq([(await call('POST', '/mails', admin, { ...draft, id: d.id }))[0], (await call('DELETE', '/mails/' + d.id, admin))[0]], [409, 409], 'a sent one cannot be changed or deleted');
eq((await call('GET', '/mails/' + d.id, admin))[1].mail.state, 'done', 'done');

// reports: signed only
const idOf = (i) => post.emails[i].tags[0].value, report = (type, to, more = {}) => ({ type, data: { tags: { oxs_to: to }, ...more } });
eq(await hook({ method: 'POST', body: '{}' }), 401, 'unsigned'); eq(await hook(post.signed(report('email.delivered', idOf(0)), undefined, 'whsec_' + btoa('wrong'))), 401, 'signed by somebody else');
eq(await hook(post.signed(report('email.delivered', idOf(0)), Math.floor(Date.now() / 1000) - 600)), 401, 'an old one again'); { const s = post.signed(report('email.delivered', idOf(0))); s.body += ' '; eq(await hook(s), 401, 'altered'); }
eq(states(d.id), 'sent 2', 'none of those counted');
await hook(post.signed(report('email.delivered', idOf(0)))); await hook(post.signed(report('email.bounced', idOf(1), { bounce: { message: 'no such user' } }))); await hook(post.signed(report('email.delivered', idOf(1))));
eq(states(d.id), 'bounced 1, delivered 1', 'delivered and bounced'); eq(await hook(post.signed(report('email.delivered', '999999'))), 200, 'about somebody unknown');
d = (await call('POST', '/mails', admin, { ...draft }))[1]; eq([d.count, d.left_out], [1, 1], 'who bounced is left out');
await call('POST', '/stops', admin, { email: 'plain@lab.example', on: false }); eq((await call('POST', '/mails', admin, { ...draft }))[1].count, 2, 'until let in again');

// no clear answer: repeated under the same name, sent once
const many = (n) => { const id = db.prepare("INSERT INTO mails (kind, subject, body, version, by_user, by_name, created_at) VALUES ('group', 's', 'b', 'v" + Math.random() + "', 1, 'o', 0) RETURNING id, version").get(); for (let i = 0; i < n; i++) db.prepare('INSERT INTO recipients (mail_id, email) VALUES (?, ?)').run(id.id, 'p' + i + '@lab.example'); return id; };
const go = (m, n) => call('POST', '/mails/' + m.id + '/send', admin, { version: m.version, count: n }), tend = (e = env) => worker.scheduled({}, e);
clear(); let m = many(3); post.lost = true; await go(m, 3); eq([states(m.id), post.emails.length], ['sending 3', 3], 'answer lost');
await tend(); eq(post.requests.length, 1, 'not repeated at once'); db.exec('UPDATE recipients SET claimed_at = claimed_at - 200000'); await tend();
eq([states(m.id), post.emails.length, post.requests.length, post.requests[0].key === post.requests[1].key], ['sent 3', 3, 2, true], 'repeated, sent once');
clear(); m = many(2); post.lost = true; await go(m, 2); db.exec('UPDATE recipients SET claimed_at = claimed_at - 21 * 3600000'); await tend(); eq([states(m.id), post.requests.length], ['unknown 2', 1], 'after 20 hours left to a person');
clear(); m = many(2); post.answer = [429, 'daily quota']; await go(m, 2); eq(states(m.id), 'waiting 2', 'turned away: waits'); post.answer = null; await tend(); eq([states(m.id), post.emails.length], ['sent 2', 2], 'and goes later');
clear(); m = many(2); post.answer = [401, 'API key is invalid']; r = await go(m, 2); eq([states(m.id), r[1].mail.state, r[1].mail.error], ['waiting 2', 'stopped', 'API key is invalid'], 'a bad key stops it and says why');
clear(); m = many(2); post.answer = [422, 'bad address']; await go(m, 2); eq(states(m.id), 'failed 2', 'refused');

// the day's limit
clear(); m = many(130); await Promise.all([go(m, 130), tend(), tend()]); eq(states(m.id), 'sent 90, waiting 40', 'ninety a day'); await tend(); eq(post.emails.length, 90, 'and no more today');
await call('POST', '/mails/' + m.id + '/stop', admin, {}); db.exec('UPDATE recipients SET claimed_at = claimed_at - 86400000'); await tend(); eq(post.emails.length, 90, 'stopped: nothing the next day either');
await go(m, 130); eq([states(m.id), new Set(post.emails.map((x) => x.to[0])).size, post.emails.length], ['sent 130', 130, 130], 'going on: the rest, nobody twice');
clear(); m = many(2); eq((await call('POST', '/mails/' + m.id + '/send', admin, { version: m.version, count: 2 }, { ...env, SENDING: 'off' }))[0], 503, 'the switch is off'); await tend({ ...env, SENDING: 'off' }); eq(post.emails.length, 0, 'nothing goes');

// what comes in
clear(); eq(await hook(post.arrive('a1', '"Dr. Li" <li@lab.example>', 'Question', 'How long?', { headers: { references: '<0@x>' }, attachments: [{ filename: 'a.pdf' }] })), 200, 'a letter');
await hook(post.arrive('a1', 'li@lab.example', 'Question', 'How long?')); await hook(post.arrive('a2', 'eve@bad.example', '回复：x', null, { html: '<style>x</style><p>Hi &amp; bye<br>you</p><script>alert(1)</script><img src=x onerror=alert(1)>', authentication: { dmarc: 'fail' } }));
r = (await call('GET', '/inbox', admin))[1].inbox; eq([r.length, r.filter((x) => !x.read_at).length], [2, 2], 'each letter once');
const li = r.find((x) => x.sender === 'li@lab.example').id, eve = r.find((x) => x.sender === 'eve@bad.example').id;
r = (await call('GET', '/inbox/' + li, admin))[1].letter; eq([r.name, r.text, r.files, r.doubtful], ['Dr. Li', 'How long?', ['a.pdf'], false], 'opened'); r = (await call('GET', '/inbox/' + eve, admin))[1].letter; eq([r.text, r.doubtful], ['Hi & bye\nyou', true], 'HTML becomes text; a forged sender is marked');
eq((await call('GET', '/status', admin))[1].unread, 0, 'both read');
const key = 'k'.repeat(32); eq((await call('POST', '/inbox/' + li + '/reply', admin, { body: 'Two hours.', key }))[1].state, 'sent', 'answered'); eq((await call('POST', '/inbox/' + li + '/reply', admin, { body: 'Two hours.', key }))[0], 409, 'a second click');
eq(post.emails.map((x) => [x.to[0], x.subject, x.headers['In-Reply-To'], x.headers.References, x.text]), [['li@lab.example', 'Re: Question', '<a1@lab.example>', '<0@x> <a1@lab.example>', 'Two hours.']], 'in the same conversation');
eq((await call('GET', '/inbox/' + li, admin))[1].replies.length, 1, 'kept with the letter');
post.letters.clear(); await hook(post.signed({ type: 'email.received', data: { email_id: 'late', from: 'x@lab.example', subject: 's' } })); const late = db.prepare("SELECT id, text FROM inbox WHERE resend_id = 'late'").get(); eq(late.text, null, 'text not there yet');
post.arrive('late', 'x@lab.example', 's', 'here'); await tend(); eq(db.prepare("SELECT text FROM inbox WHERE resend_id = 'late'").get().text, 'here', 'fetched later');
db.exec('UPDATE inbox SET received_at = received_at - 181 * 86400000'); await tend(); eq(db.prepare('SELECT COUNT(*) AS n FROM inbox').get().n, 0, 'gone after 180 days');
users.exec('DELETE FROM roles WHERE user_id = 2'); eq((await call('GET', '/inbox', admin))[0], 403, 'taken off the team: out at once');
console.log(passed + ' passed' + (failed ? ', ' + failed + ' FAILED' : '')); process.exit(failed ? 1 : 0);
