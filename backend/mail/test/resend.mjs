/* A stand-in for Resend, in memory. For the tests and backend/test/dev-server.mjs; nothing is ever emailed. */
import { createHmac } from 'node:crypto';
export const HOOK_SECRET = 'whsec_' + Buffer.from('a stand-in secret for tests').toString('base64');
export function standIn() {
  const h = { url: 'https://resend.test', emails: [], requests: [], seen: new Map(), letters: new Map(), answer: null, lost: false };
  h.fetch = async (input, init = {}) => {
    const path = new URL(String(input)).pathname, head = new Headers(init.headers), json = (b, s = 200) => Response.json(b, { status: s });
    if (path === '/emails/batch') {
      const key = head.get('Idempotency-Key'), list = JSON.parse(init.body); h.requests.push({ key, n: list.length });
      if (head.get('Authorization') !== 'Bearer re_send') return json({ name: 'validation_error', message: 'API key is invalid' }, 401);
      if (h.answer) return json({ name: 'x', message: h.answer[1] }, h.answer[0]);
      if (h.seen.has(key)) return h.seen.get(key) === init.body ? json({ data: [] }) : json({ name: 'invalid_idempotent_request' }, 409);
      h.seen.set(key, init.body); h.emails.push(...list);
      if (h.lost) { h.lost = false; throw new Error('connection lost'); }        // it went out, but nobody heard
      return json({ data: list.map((_, i) => ({ id: key + i })) });
    }
    const m = /^\/emails\/receiving\/(.+)$/.exec(path);
    if (m && head.get('Authorization') === 'Bearer re_read') return h.letters.has(m[1]) ? json(h.letters.get(m[1])) : json({}, 404);
    return json({}, 401);
  };
  h.signed = (event, at = Math.floor(Date.now() / 1000), secret = HOOK_SECRET) => {
    const body = JSON.stringify(event), mac = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update('msg_1.' + at + '.' + body).digest('base64');
    return { method: 'POST', body, headers: { 'svix-id': 'msg_1', 'svix-timestamp': String(at), 'svix-signature': 'v1,AAAA v1,' + mac } };
  };
  h.arrive = (id, from, subject, text, more = {}) => {
    h.letters.set(id, { id, subject, text, html: null, reply_to: [], attachments: [], message_id: '<' + id + '@lab.example>', authentication: { dmarc: 'pass' }, ...more, headers: { from, ...more.headers } });
    return h.signed({ type: 'email.received', data: { email_id: id, from: (/<(.+)>/.exec(from) || [0, from])[1], to: ['contact@in.open-x-simulation.com'], subject, message_id: '<' + id + '@lab.example>' } });
  };
  return h;
}
