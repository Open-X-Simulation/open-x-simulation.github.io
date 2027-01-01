/* A stand-in for Resend, in memory. For the tests and backend/test/dev-server.mjs; nothing is ever emailed. */
import { createHmac } from 'node:crypto';
export const HOOK_SECRET = 'whsec_' + Buffer.from('a stand-in secret for tests').toString('base64');
export function standIn() {
  const h = { threads: [], bytes: new Map(), over: new Set(), broken: new Set(), host: null, listAnswer: null, lists: 0, url: 'https://resend.test', emails: [], requests: [], seen: new Map(), letters: new Map(), answer: null, lost: false };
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
    if (new URL(String(input)).hostname === 'cdn.resend.app') return new Response(h.bytes.get(path.slice(1)), { headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'x=1' } });
    const box = /^\/inboxes\/([^/]+)\/threads(?:\/([^/]+)\/emails(?:\/([^/]+)(\/reply)?)?)?$/.exec(path), key = head.get('Authorization');
    if (box && decodeURIComponent(box[1]) === 'contact@open-x-simulation.com') {
      const q = new URL(String(input)).searchParams, page = (l) => { const i = q.get('after') ? l.findIndex((x) => x.id === q.get('after')) + 1 : 0, n = +q.get('limit'); return json({ object: 'list', has_more: l.length > i + n, data: l.slice(i, i + n) }); }, t = h.threads.find((x) => x.id === box[2]);
      if (box[4]) { h.requests.push({ key: 'reply', n: 1 }); return json({}, 500); }        // Resend's own reply chooses the address itself: never to be used
      if (key !== 'Bearer re_read') return json({ name: 'restricted_api_key' }, 401);
      h.lists++; if (h.listAnswer) return json({}, h.listAnswer);
      if (!box[2]) return page(h.threads.filter((x) => q.get('folders').split(',').includes(x.folder)).sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at)).map(({ emails, ...x }) => x));
      if (!t || h.broken.has(t.id)) return json({}, t ? 500 : 404); return box[3] ? json(t.emails.find((x) => x.id === box[3])) : page(t.emails);
    }
    const m = /^\/emails\/receiving\/([^/]+)$/.exec(path);
    if (m && h.over.has(m[1])) return json({ name: 'email_above_quota' }, 403);
    if (m && head.get('Authorization') === 'Bearer re_read') return h.letters.has(m[1]) ? json(h.letters.get(m[1])) : json({}, 404);
    const at = /^\/emails\/receiving\/([^/]+)\/attachments\/(.+)$/.exec(path), auth = head.get('Authorization');
    if (at && auth === 'Bearer re_read') return h.over.has(at[1]) ? json({ name: 'email_above_quota' }, 403) : h.bytes.has(at[2]) ? json({ object: 'attachment', id: at[2], download_url: (h.host || 'https://cdn.resend.app/') + at[2] + '?signature=x', expires_at: '' }) : json({}, 404);
    return json({}, 401);
  };
  h.signed = (event, at = Math.floor(Date.now() / 1000), secret = HOOK_SECRET) => {
    const body = JSON.stringify(event), mac = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update('msg_1.' + at + '.' + body).digest('base64');
    return { method: 'POST', body, headers: { 'svix-id': 'msg_1', 'svix-timestamp': String(at), 'svix-signature': 'v1,AAAA v1,' + mac } };
  };
  // A letter as Porkbun would pass it straight to the Inbox: only the envelope is rewritten. Fields as in Resend's API reference; not seen for real.
  let nr = 0;
  h.forwarded = (id, l = {}, opt = {}) => {
    const { from = '"Li, Wei" <wei.li@lab.example>', to = 'contact@open-x-simulation.com', cc, replyTo, subject = 'Question', text = 'Hello', html = null, files = [], dmarc = 'pass', inReplyTo, refs, newThread, at = Date.now() + nr++ } = l, when = new Date(at).toISOString(), message_id = '<' + id + '@lab.example>';
    const attachments = files.map((f, i) => { const a = { id: id + '-' + i, filename: f.name, content_type: f.type || 'application/pdf', content_disposition: 'attachment', content_id: null, size: f.data.length }; h.bytes.set(a.id, f.data); return a; });
    const reply_to = replyTo ? [].concat(replyTo) : [], raw = 'raw-' + id; h.bytes.set(raw, Buffer.from('From: ' + from + '\r\nSubject: ' + subject + '\r\n\r\n' + text));
    if (!opt.idless) h.letters.set(id, { object: 'email', id, from: opt.envelope ? 'srs0=ab=cd=lab.example=wei.li@fwd1.porkbun.example' : (/<([^<>]+)>\s*$/.exec(from) || [0, from])[1], to: ['x1@abc.resend.app'], subject, text, html, message_id, reply_to, cc: [], attachments, received_for: ['x1@abc.resend.app'], authentication: { spf: 'pass', dkim: dmarc, dmarc }, raw: { download_url: 'https://cdn.resend.app/' + raw },
      headers: { 'return-path': '<SRS0=ab=cd=lab.example=wei.li@fwd1.porkbun.example>', from, to, subject, 'message-id': message_id, ...(cc ? { cc } : {}), ...(replyTo ? { 'reply-to': reply_to.join(', ') } : {}), ...(refs || inReplyTo ? { references: refs || inReplyTo } : {}) } });
    let t = inReplyTo && !newThread && h.threads.find((x) => x.emails.some((e) => e.message_id === inReplyTo)); if (!t) h.threads.push(t = { id: 't-' + id, subject, folder: opt.folder || 'inbox', emails: [] });
    t.emails.push({ id, direction: 'inbound', from, to: ['x1@abc.resend.app'], cc: [], bcc: [], reply_to, subject, message_id, html, text, attachments: attachments.map(({ id, filename, size }) => ({ id, filename, size })), read: false, received_at: when }); t.received_at = when; t.email_count = t.emails.length;
  };
  return h;
}
