/* What comes in, by way of a stand-in for the Inbox at Resend. Run with:  node backend/mail/test/inbox.mjs */
import { add, admin, call, clear, db, end, env, eq, go, hook, many, ok, owner, plain, post, states, tend, users, worker } from './setup.mjs';
import { readFileSync } from 'node:fs';
import { people } from '../src/whom.js';
import { plain as words, wordsOf } from '../src/text.js';
let m; const look = (x, e) => call('GET', '/inbox/' + x, admin, undefined, e).then((a) => a[1]), idOfLetter = (x) => db.prepare('SELECT id FROM inbox WHERE resend_id = ?').get(x)?.id, inboxN = () => db.prepare('SELECT COUNT(*) AS n FROM inbox').get().n, status = (e) => call('GET', '/status', admin, undefined, e).then((a) => a[1]);
let nr = 0; const k32 = () => String(++nr).padStart(32, 'k'), answer = (id, to, more, e) => call('POST', '/inbox/' + id + '/reply', admin, { body: 'Hi', key: k32(), to, ...more }, e);
const wei = 'wei.li@lab.example', pdf = Buffer.from(Array.from({ length: 700000 }, (_, i) => i * 7 & 255)), EVIL = { name: '../..\\evil\u202Efdp.html', type: 'text/html', data: Buffer.from('<script>alert(1)</script>') };

// as delivered: receiving is off, nothing is asked of Resend
const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'); ok(/^RECEIVING = "off"/m.test(toml) && /^FORWARDING_CHECKED = "off"/m.test(toml) && /^SENDING = "on"/m.test(toml), 'the switches as they would be deployed');
post.forwarded('z1'); for (const e of [{ ...env, RECEIVING: 'off' }, { ...env, RESEND_READ_KEY: undefined }]) { await tend(e); eq([post.lists, inboxN(), (await status(e)).receiving], [0, 0, false], 'off: nothing is read'); }
await tend(); let id = idOfLetter('z1'); { const r = await worker.fetch(new Request('https://mailer.test/inbox/' + id + '/original', { headers: { Authorization: 'Bearer ' + admin } }), { ...env, RECEIVING: 'off' }); eq([r.status, (await r.json()).error], [503, 'not_receiving'], 'nor downloaded'); }
// not checked with real letters yet: every answer needs a person, also where nothing looks odd
const un = { ...env, FORWARDING_CHECKED: 'off' }; let L = await look(id, un); eq([L.letter.answer_to, L.letter.ask, L.letter.options.map((o) => o.email), (await status(un)).checked], [null, ['untested'], [wei], false], 'the address is only offered');
eq([(await answer(id, wei, {}, un))[1], (await answer(id, wei, { confirmed: 1 }, un))[1], post.emails.length], [{ error: 'confirm' }, { error: 'confirm' }, 0], 'nothing goes without a confirmation'); eq([(await answer(id, wei, { confirmed: true }, un))[1].state, post.emails.at(-1).to], ['sent', [wei]], 'confirmed: to that one');
clear();
// conversations
post.forwarded('a1', { cc: 'Ann <ann@lab.example>', files: [{ name: 'plan.pdf', data: pdf }, EVIL] }); post.forwarded('b1', { from: 'bo@lab.example', subject: 'Other' });
await tend(); eq(inboxN(), 2, 'two letters'); L = await look(idOfLetter('a1'));
eq([L.letter.sender, L.letter.name, L.letter.answer_to, L.letter.ask, L.letter.cc.map((c) => c.email)], [wei, 'Li, Wei', wei, [], ['ann@lab.example']], 'the person who wrote, although Porkbun handed it in');
eq([L.letter.files.map((f) => [f.name, f.size, f.risky])], [[['plan.pdf', 700000, false], ['__.._evil fdp.html', 25, true]]], 'files with size and warning');
eq((await answer(L.letter.id, wei))[1].state, 'sent', 'answered'); eq(post.emails.map((x) => [x.to, x.from, x.headers['In-Reply-To'], x.headers.References]), [[[wei], 'Open X-Simulation <contact@open-x-simulation.com>', '<a1@lab.example>', '<a1@lab.example>']], 'from our address, in the same conversation');
post.forwarded('a2', { inReplyTo: '<a1@lab.example>', subject: 'Re: Question', text: 'Thanks' }); await tend(); await tend(); eq(inboxN(), 3, 'each letter once');
post.forwarded('a3', { inReplyTo: '<unknown@resend>', refs: '<a1@lab.example> <unknown@resend>', newThread: true, text: 'One more' }); await tend();
L = await look(idOfLetter('a3')); eq([L.conversation.map((x) => x.text), L.replies.map((x) => x.to), L.conversation[0].files.length], [['Hello', 'Thanks', 'One more'], [wei], 2], 'the whole conversation with our answer, also where Resend began a new one');
eq((await call('GET', '/inbox', admin))[1].inbox.filter((x) => !x.read_at).map((x) => x.sender), ['bo@lab.example'], 'read together'); eq((await look(idOfLetter('b1'))).conversation.length, 1, 'nobody else in it');
post.forwarded('s1', { subject: 'in spam' }, { folder: 'spam' }); await tend(); ok(idOfLetter('s1'), 'what Resend takes for spam is not hidden');
// lost answer, two clicks
clear(); post.forwarded('c1'); await tend(); id = idOfLetter('c1'); const key = k32(); post.lost = true; const two2 = await Promise.all([1, 2].map(() => call('POST', '/inbox/' + id + '/reply', admin, { body: 'x', key, to: wei })));
eq([two2.map((x) => x[0]).sort(), post.emails.length], [[200, 409], 1], 'two clicks, one answer'); db.exec('UPDATE recipients SET claimed_at = claimed_at - 200000'); await tend(); eq([post.emails.length, post.requests.length, db.prepare('SELECT state FROM recipients').get().state], [1, 2, 'sent'], 'no clear answer: repeated under the same name, sent once');
// whom to answer: never sent anywhere before a person has chosen
for (const [what, l, opt, ask, options] of [
  ['Reply-To elsewhere', { replyTo: 'eve@bad.example' }, {}, ['replyto'], [wei, 'eve@bad.example']], ['two Reply-To', { replyTo: [wei, 'ann@lab.example'] }, {}, ['replyto'], [wei, 'ann@lab.example']],
  ['failed DMARC', { dmarc: 'fail' }, {}, ['unproven'], [wei]], ['two senders', { from: 'a@lab.example, b@lab.example' }, {}, ['many', 'differs'], ['a@lab.example', 'b@lab.example']], ['From rewritten to us', { from: 'Li <contact@open-x-simulation.com>', replyTo: wei }, {}, ['ours', 'replyto'], [wei]],
  ['Resend names the envelope', {}, { envelope: true }, ['differs'], [wei]], ['the email itself cannot be read', {}, { idless: true }, ['pending'], [wei]], ['automatic', { from: 'no-reply@lab.example' }, {}, ['robot'], ['no-reply@lab.example']]]) {
  clear(); post.forwarded('w1', l, opt); await tend(); id = idOfLetter('w1'); L = await look(id);
  eq([L.letter.answer_to, L.letter.ask.filter((x) => what !== 'two senders' || x === 'many'), L.letter.options.map((o) => o.email)], [null, ask.filter((x) => what !== 'two senders' || x === 'many'), options], what);
  eq([(await answer(id, options[0]))[0], (await answer(id, 'contact@open-x-simulation.com', { confirmed: true }))[0], post.emails.length], [409, 400, 0], what + ': nothing goes before somebody confirms');
  for (const to of options) { await answer(id, to, { confirmed: true }); const last = post.emails.pop().to; eq(last.map((x) => x.replace(/^.*<|>$/g, '')), [to], what + ': to exactly the one chosen'); eq(post.emails.length, 0, 'and nobody else'); }
}
// attachments: every byte, only for the team, only as a download
clear(); post.forwarded('f1', { files: [{ name: 'plan.pdf', data: pdf }, { name: '../..\\evil\u202Efdp.html', type: 'text/html', data: Buffer.from('<script>alert(1)</script>') }] }); await tend(); id = idOfLetter('f1');
const load = (p, t, e = env) => worker.fetch(new Request('https://mailer.test' + p, { headers: t ? { Authorization: 'Bearer ' + t } : {} }), e), F = '/inbox/' + id + '/file/f1-';
let g = await load(F + '0', admin); ok(Buffer.from(await g.arrayBuffer()).equals(pdf), 'an attachment, byte for byte'); g = await load(F + '1', owner);
eq([g.headers.get('Content-Type'), g.headers.get('X-Content-Type-Options'), g.headers.get('Set-Cookie'), g.headers.get('Content-Disposition')], ['application/octet-stream', 'nosniff', null, "attachment; filename*=UTF-8''__.._evil%20fdp.html"], 'a page comes as a file, its name cannot lead elsewhere');
ok((await (await load('/inbox/' + id + '/original', admin)).text()).startsWith('From: '), 'the whole letter as it came');
const why = async (p, e) => { const r = await load(p, admin, e); return [r.status, (await r.json()).error]; };
for (const p of [F + '0', '/inbox/' + id + '/original', '/inbox/' + id]) eq([(await load(p)).status, (await load(p, 'z'.repeat(43))).status, (await load(p, plain)).status], [401, 401, 403], p + ' for others');
eq((await load(F + '9', admin)).status, 404, 'an attachment of another letter'); post.host = 'https://evil.example/'; eq((await load(F + '0', admin)).status, 502, 'a link elsewhere is not followed'); post.host = 'https://cdn.resend.app.evil.example/'; eq((await load(F + '0', admin)).status, 502, 'nor one that looks similar');
post.host = null; post.bytes.delete('f1-0'); eq(await why(F + '0'), [410, 'file_gone'], 'no longer there: said'); post.over.add('f1'); eq(await why(F + '1'), [502, 'file_quota'], 'above the allowance: said'); eq(await why(F + '1', { ...env, RESEND_READ_KEY: 're_send' }), [502, 'file_later'], 'and any other trouble');
clear(); post.forwarded('h1', { text: null, html: '<p>Hi</p><script>alert(1)</script><img src=x onerror=alert(1)>' }); await tend(); eq((await look(idOfLetter('h1'))).letter.text, 'Hi', 'HTML becomes text');
ok(!JSON.stringify(await look(idOfLetter('h1'))).includes('re_'), 'no key in an answer');
// one allowance for both
clear(); post.forwarded('q0'); post.over.add('q0'); post.threads[0].emails[0].text = null; await tend(); L = await look(idOfLetter('q0')); eq([L.letter.text, L.letter.over, L.letter.answer_to, (await status()).over], [null, true, null, 1], 'came above the allowance: said, not shown as empty'); post.over.clear(); post.threads[0].emails[0].text = 'Here'; L = await look(idOfLetter('q0')); eq([L.letter.text, L.letter.over, L.letter.answer_to, (await status()).over], ['Here', false, wei, 0], 'handed out later: made up for when opened');
clear(); for (let i = 0; i < 30; i++) post.forwarded('n' + i, { from: 'p' + i + '@lab.example' }); await tend(); eq(inboxN(), 10, 'ten conversations per run'); ok((await call('GET', '/status', admin))[1].inbox.error, 'not called up to date yet'); await tend(); await tend(); await tend(); eq([inboxN(), (await call('GET', '/status', admin))[1].used], [30, 30], 'then all, and they count');
m = many(200); await go(m, 200); eq([states(m.id), (await call('GET', '/status', admin))[1].used], ['sent 50, waiting 150', 80], '30 came in: 50 group emails are left'); for (let i = 0; i < 20; i++) await answer(idOfLetter('n' + i), 'p' + i + '@lab.example'); eq([(await answer(idOfLetter('n20'), 'p20@lab.example'))[1].error, post.emails.length + 30], ['day_full', 100], 'never more than 100 in all');
// trouble at Resend
clear(); post.forwarded('e1'); const before = (await status()).inbox; post.listAnswer = 500; await tend(); eq([inboxN(), (await status()).inbox], [0, { ok_at: null, error: 'HTTP 500' }], 'said'); post.listAnswer = null; await tend(); eq([inboxN(), (await status()).inbox.error], [1, null], 'made up for');
post.forwarded('e2', { from: 'x@lab.example' }); post.forwarded('e3', { from: 'y@lab.example' }); post.broken.add('t-e3'); for (let i = 0; i < 7; i++) await tend(); eq([inboxN(), (await status()).inbox.error], [2, 'stuck'], 'one that cannot be read does not hold up the others, and is not hushed up');
const asked = post.lists; await tend(); eq(post.lists, asked + 1, 'nor asked for for ever'); post.broken.clear(); post.forwarded('e4', { from: 'y@lab.example', inReplyTo: '<e3@lab.example>' }); await tend(); eq([inboxN(), (await status()).inbox.error], [4, null], 'something new in it: tried again, nothing missing');
post.forwarded('old', { at: Date.now() - 400 * 86400000 }); db.exec('DELETE FROM health'); await tend(); await tend(); eq(inboxN(), 5, 'nothing is deleted for its age');
clear(); post.forwarded('k1'); await tend({ ...env, RESEND_READ_KEY: 're_send' }); eq([inboxN(), (await status()).inbox.error], [0, 'HTTP 401'], 'the sending key cannot read');
clear(); for (let i = 0; i < 45; i++) post.forwarded('l' + i, i ? { inReplyTo: '<l0@lab.example>', text: 'n' + i } : {}); await tend(); eq(inboxN(), 45, 'a long conversation over several pages'); eq(post.requests.length, 0, 'reading sends nothing');
// names, and letters built to be slow
eq(people('"Li, Dr." <li@lab.edu>, ann@lab.edu').map((p) => p.email), ['li@lab.edu', 'ann@lab.edu'], 'a comma in a name'); eq(people('=?UTF-8?B?5p2O5Lyf?= <a@b.cc>')[0].name + people('=?gb2312?Q?=C0=EE?= <a@b.cc>')[0].name, '李伟李', 'Chinese names');
eq(people('"contact@open-x-simulation.com" <eve@bad.example>')[0].email, 'eve@bad.example', 'an address in the name is only a name');
eq(words('<p>Pay at <a href="https://evil.example/x">https://bank.example</a></p>').trim(), 'Pay at https://bank.example (https://evil.example/x)', 'a link shows where it really leads');
const t0 = performance.now(); for (const s of ['<script', '<a href="', '<', '&', '<!--', ' ', '<style>', '\n']) wordsOf(null, s.repeat(3e6 / s.length | 0)); people('<'.repeat(300000)); people('a'.repeat(300000)); ok(performance.now() - t0 < 1500, 'none takes long  (' + Math.round(performance.now() - t0) + ' ms)');
const long = wordsOf('x'.repeat(250000)); eq([long.text.length, long.cut], [100000, true], 'cut, and said so');
end('inbox');
