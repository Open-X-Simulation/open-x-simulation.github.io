/* Whom an answer goes to. Porkbun forwards each letter into our Inbox at Resend. On the way the envelope is rewritten; the From line of the letter
   should not be, but nobody promises that, and it has not been seen with real letters yet. So the From line decides, never the envelope, and
   whenever something does not fit together `ask` says why: then no address is taken by itself, and a person has to choose one. */
import { oneLine } from './text.js';
const OURS = 'contact@open-x-simulation.com';
export const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const low = (s) => String(s || '').trim().toLowerCase();

// =?utf-8?B?...?= and =?gb2312?Q?...?= in names
function words(s) {
  return s.replace(/(=\?[^?]+\?[BQ]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([BQ])\?([^?]*)\?=/gi, (all, set, how, text) => {
    try {
      const raw = /b/i.test(how) ? atob(text) : text.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
      return new TextDecoder(set).decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)));
    } catch (e) { return all; }
  });
}
// "Li, Dr." <li@lab.edu>, ann@lab.edu  →  [{ name, email }]. A comma inside quotes or brackets does not separate.
export function people(value) {
  const list = Array.isArray(value) ? value.join(', ') : String(value || ''), parts = [];
  let part = '', quoted = false, angle = false;
  for (let i = 0; i < list.length && i < 20000; i++) {
    const c = list[i];
    if (c === '\\' && quoted) { part += c + (list[++i] || ''); continue; }
    if (c === '"') quoted = !quoted; else if (c === '<' && !quoted) angle = true; else if (c === '>' && !quoted) angle = false;
    if (c === ',' && !quoted && !angle) { parts.push(part); part = ''; } else part += c;
  }
  parts.push(part);
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = /^([\s\S]*)<([^<>]*)>\s*$/.exec(p);
    const name = m ? words(m[1].trim().replace(/^"([\s\S]*)"$/, '$1').replace(/\\(.)/g, '$1')) : '';
    return { name: oneLine(name, 120), email: (m ? m[2] : p).trim().slice(0, 254) };
  });
}

// j: the letter as Resend answers it (GET /emails/receiving/<id>)
export function whom(j) {
  const h = new Map(Object.entries(j.headers || {}).map(([k, v]) => [low(k), v])), ask = [];
  const all = (k) => [].concat(h.get(k) || []).join(' ').slice(0, 8000).toLowerCase().match(/[^\s<>,;"@]{1,64}@[^\s<>,;"@]{1,255}/g) || [];
  // the mailboxes this copy went through: never somebody to answer
  const via = new Set([OURS, ...all('delivered-to'), ...all('x-forwarded-for'), ...all('x-forwarded-to'), ...(j.received_for || []).map(low)]);
  for (const a of [...all('return-path'), low(j.from)]) { const m = /^(.+?)\+caf_=.*@([^@]+)$/.exec(a); if (m) via.add(m[1] + '@' + m[2]); }
  const never = (a) => via.has(low(a)) || unanswerable(a);

  const from = people(h.get('from')), reply = people(h.has('reply-to') ? h.get('reply-to') : j.reply_to), one = from.length === 1 && EMAIL.test(from[0].email) ? from[0] : null;
  if (!from.length) ask.push('nofrom'); else if (from.length > 1) ask.push('many'); else if (!one) ask.push('nofrom');
  if (one && never(one.email)) ask.push('ours');
  const said = people(j.from)[0];
  if (one && said && low(said.email) !== low(one.email)) ask.push('differs');
  if (reply.length && !(one && reply.length === 1 && low(reply[0].email) === low(one.email))) ask.push('replyto');
  if (one && /^(no-?reply|do-?not-?reply|forwarding-noreply|mailer-daemon|postmaster)([+.-].*)?@/i.test(one.email)) ask.push('robot');
  if (/^\s*(fwd?|转发|轉寄)\s*[:：]/i.test(j.subject || '')) ask.push('forwarded');
  if (j.authentication && j.authentication.dmarc === 'fail') ask.push('unproven');

  const options = [], add = (p, as) => { if (p && EMAIL.test(p.email) && !never(p.email) && !options.some((o) => low(o.email) === low(p.email))) options.push({ ...p, as }); };
  from.slice(0, 5).forEach((p) => add(p, 'from')); reply.slice(0, 5).forEach((p) => add(p, 'replyto'));
  return { from: one || from[0] || null, answer: ask.length ? null : one.email, ask, options, to: people(h.has('to') ? h.get('to') : j.to).slice(0, 20), cc: people(h.has('cc') ? h.get('cc') : j.cc).slice(0, 20), via: [...via].slice(0, 20) };
}
// addresses made by forwarding, and our own: an answer there would go round in a circle or to nobody
export const unanswerable = (a) => low(a) === OURS || /\+caf_=|^srs[01]=|@(.+\.)?resend\.app$/i.test(low(a));
