/* Who may do what, and sending. Run with:  node backend/mail/test/run.mjs   (Node 22.5 or newer) */
import { add, admin, call, clear, db, end, env, eq, go, hook, many, ok, owner, plain, post, states, tend, users, worker } from './setup.mjs';
// who may: every call, for a visitor, a made-up session, a contributor
const paths = [['GET', '/status'], ['GET', '/people'], ['GET', '/mails'], ['GET', '/mails/1'], ['POST', '/mails'], ['POST', '/mails/1/test'], ['POST', '/mails/1/send'], ['POST', '/mails/1/stop'], ['DELETE', '/mails/1'], ['GET', '/inbox'], ['GET', '/inbox/1'], ['GET', '/inbox/1/original'], ['GET', '/inbox/1/file/x'], ['POST', '/inbox/1/reply'], ['POST', '/stops']];
for (const [m, p] of paths) {
  eq(await call(m, p, null, m === 'POST' ? {} : undefined), [401, { error: 'signed_out' }], m + p + ' for a visitor');
  eq(await call(m, p, 'z'.repeat(43), m === 'POST' ? {} : undefined), [401, { error: 'signed_out' }], m + p + ' with a made-up session');
  eq(await call(m, p, plain, m === 'POST' ? {} : undefined), [403, { error: 'forbidden' }], m + p + ' for a contributor');
}
eq((await call('GET', '/status', admin))[1], { sending: true, receiving: true, checked: true, reports: true, inbox: null, used: 0, limit: 100, group_limit: 80, over: 0, unread: 0 }, 'status');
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
clear(); let m = many(3); post.lost = true; await go(m, 3); eq([states(m.id), post.emails.length], ['sending 3', 3], 'answer lost');
await tend(); eq(post.requests.length, 1, 'not repeated at once'); db.exec('UPDATE recipients SET claimed_at = claimed_at - 200000'); await tend();
eq([states(m.id), post.emails.length, post.requests.length, post.requests[0].key === post.requests[1].key], ['sent 3', 3, 2, true], 'repeated, sent once');
clear(); m = many(2); post.lost = true; await go(m, 2); db.exec('UPDATE recipients SET claimed_at = claimed_at - 21 * 3600000'); await tend(); eq([states(m.id), post.requests.length], ['unknown 2', 1], 'after 20 hours left to a person');
clear(); m = many(2); post.answer = [429, 'daily quota']; await go(m, 2); eq(states(m.id), 'waiting 2', 'turned away: waits'); post.answer = null; await tend(); eq([states(m.id), post.emails.length], ['sent 2', 2], 'and goes later');
clear(); m = many(2); post.answer = [401, 'API key is invalid']; r = await go(m, 2); eq([states(m.id), r[1].mail.state, r[1].mail.error], ['waiting 2', 'stopped', 'API key is invalid'], 'a bad key stops it and says why');
clear(); m = many(2); post.answer = [422, 'bad address']; await go(m, 2); eq(states(m.id), 'failed 2', 'refused');

// the day's limit
clear(); m = many(130); await Promise.all([go(m, 130), tend(), tend()]); eq(states(m.id), 'sent 80, waiting 50', 'eighty a day'); await tend(); eq(post.emails.length, 80, 'and no more today');
await call('POST', '/mails/' + m.id + '/stop', admin, {}); db.exec('UPDATE recipients SET claimed_at = claimed_at - 86400000'); await tend(); eq(post.emails.length, 80, 'stopped: nothing the next day either');
await go(m, 130); eq([states(m.id), new Set(post.emails.map((x) => x.to[0])).size, post.emails.length], ['sent 130', 130, 130], 'going on: the rest, nobody twice');
clear(); m = many(2); eq((await call('POST', '/mails/' + m.id + '/send', admin, { version: m.version, count: 2 }, { ...env, SENDING: 'off' }))[0], 503, 'the switch is off'); await tend({ ...env, SENDING: 'off' }); eq(post.emails.length, 0, 'nothing goes');

users.exec('DELETE FROM roles WHERE user_id = 2'); eq((await call('GET', '/inbox', admin))[0], 403, 'taken off the team: out at once');
end('sending and who may');
