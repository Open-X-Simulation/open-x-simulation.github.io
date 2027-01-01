/* The whole sign-in on this machine, for looking at the pages:   node backend/test/dev-server.mjs

     http://localhost:8788   the site, with assets/auth.js pointed at the service below
     http://localhost:8789   the sign-in service (the real worker, an in-memory database)
     http://localhost:8790   the data submission service (the real worker too; ModelScope is a stand-in;
                             UPLOAD_PORT=8791 picks another port when 8790 is taken)
     http://localhost:8792   the mail service (the real worker; Resend is a stand-in, nothing is emailed). Test help:
                             POST /_arrive { id, letter } lets a letter come in
     http://localhost:8798   the site exactly as it is in the files (talks to whatever API in assets/auth.js names)

   GitHub and ModelScope are stand-ins: instead of their consent pages you get a plain page with a few choices.
   Nothing here is deployed and nothing leaves the machine. */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import uploader from '../upload/src/worker.js';
import { standIn } from '../upload/test/hub.mjs';
import mailer from '../mail/src/worker.js';
import gatekeeper from '../site/worker.js';
import { standIn as postOffice, HOOK_SECRET } from '../mail/test/resend.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { d1, freshDb, fakeFetch, makeEnv, people } from './run.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SITE = 'http://localhost:8788', API = 'http://localhost:8789', UPLOAD_PORT = Number(process.env.UPLOAD_PORT || 8790), UPLOAD = 'http://localhost:' + UPLOAD_PORT;
// datasets are read from a stand-in in memory, or from the real ModelScope with REAL_MODELSCOPE=1
const fake = await standIn(), hub = process.env.REAL_MODELSCOPE ? { MODELSCOPE_SITE: 'https://www.modelscope.cn' } : fake.settings;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
                '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.bin': 'application/octet-stream' };

const post = postOffice();
globalThis.fetch = ((real) => (url, init) => (String(url).startsWith(post.url) || String(url).startsWith('https://cdn.resend.app/') ? post.fetch(url, init) : String(url).startsWith(hub.MODELSCOPE_SITE) ? real(url, init) : fakeFetch(url, init)))(globalThis.fetch);
const db = freshDb();
db.exec(readFileSync(new URL('../upload/schema.sql', import.meta.url), 'utf8'));
const env = makeEnv(db, {
  SITE_ORIGIN: SITE,
  STAGE1_OPENS: '2026-12-08', STAGE1_CLOSES: '2027-02-15',
  STAGE2_OPENS: process.env.STAGE2_OPENS || '2027-01-01', STAGE2_CLOSES: '2027-02-15',
  STAGE3_OPENS: process.env.STAGE3_OPENS || '2027-01-01', STAGE3_CLOSES: '2027-02-15',
  STAGE4_OPENS: '2027-02-16', STAGE4_CLOSES: '2027-02-28',
  STAGE5_OPENS: '2027-03-01', STAGE5_CLOSES: '2027-03-10',
});

const uploadEnv = { ...hub, SITE_ORIGIN: SITE, TEAM_KEY: 'dev-team-key-0123456789', UPLOAD_OPENS: process.env.STAGE3_OPENS || '2027-01-01', UPLOAD_CLOSES: '2027-02-15', MIN_HOURS: '2', INVITE: 'zhiyiJ6666 GorisB matrix2018 gotobn8 zzyzzzz699 ChangUoA',
  DB: { prepare: env.DB.prepare, async batch(list) { db.exec('BEGIN'); try { const out = []; for (const s of list) out.push(await s.all()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } } };

const mailDb = new DatabaseSync(':memory:'), MAIL = 'http://localhost:8792';
mailDb.exec(readFileSync(new URL('../mail/schema.sql', import.meta.url), 'utf8'));
const AUTH = { fetch: (r) => worker.fetch(r, env) };
setInterval(() => mailer.scheduled({}, mailEnv), 5000);        // every five seconds here instead of minutes
const mailEnv = { RESEND: post.url, SITE_ORIGIN: SITE, SENDING: 'on', RECEIVING: 'on', RESEND_API_KEY: 're_send', RESEND_READ_KEY: 're_read', RESEND_HOOK_SECRET: HOOK_SECRET, AUTH,
  DB: { prepare: d1(mailDb).prepare, async batch(list) { const out = []; for (const s of list) out.push(await s.all()); return out; } } };
async function mail(req, res) {
  const parts = []; for await (const c of req) parts.push(c);
  const body = Buffer.concat(parts); let init = { method: req.method, headers: req.headers, body: body.length ? body : undefined }, path = req.url;
  if (path === '/_arrive') { const m = JSON.parse(body); for (const f of m.letter.files || []) f.data = Buffer.from(f.data, 'base64'); post.forwarded(m.id, m.letter, m.options); if (m.over) post.over.add(m.id); await mailer.scheduled({}, mailEnv); res.end('ok'); return; }      // a letter comes in
  if (path === '/_set') { Object.assign(mailEnv, JSON.parse(body).env); Object.assign(post, JSON.parse(body).post); await mailer.scheduled({}, mailEnv); res.end('ok'); return; }      // switches, and trouble at Resend
  if (path === '/_sent') { res.end(JSON.stringify(post.emails)); return; }
  const r = await mailer.fetch(new Request(MAIL + path, init), mailEnv);
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}
// the mail page goes through the site's own worker, which lets only the team in
async function gated(req, res) {
  const serve = async (r) => { const path = new URL(r.url).pathname; let b = await readFile(join(ROOT, path));
    if (path === '/assets/mail.js') b = b.toString().replace(/var API = '[^']*';/, "var API = '" + MAIL + "';");
    return new Response(b, { headers: { 'Content-Type': TYPES[extname(path)] } }); };
  const r = await gatekeeper.fetch(new Request(SITE + req.url, { method: req.method, headers: req.headers }), { EARLY_UNTIL: '2020-01-01', AUTH, ASSETS: { fetch: serve } });
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}

function site(connected) {
  return async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, SITE).pathname);
      if (connected && ['/mail.html', '/assets/mail.js', '/team'].includes(path)) { await gated(req, res); return; }
      if (path.endsWith('/')) path += 'index.html';
      const file = normalize(join(ROOT, path));
      if (!file.startsWith(ROOT) || file.includes(sep + 'backend' + sep) || file.includes(sep + '.git' + sep)) throw new Error('outside');
      let body = await readFile(file);
      if (connected && path === '/assets/auth.js') body = Buffer.from(body.toString().replace(/var API = '[^']*';/, "var API = '" + API + "';"));
      if (connected && path === '/assets/upload.js') body = Buffer.from(body.toString().replace(/var API = '[^']*';/, "var API = '" + UPLOAD + "';"));
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch (e) { res.writeHead(404); res.end('not found'); }
  };
}

// the provider's page: who to sign in as
function consent(url) {
  const provider = url.searchParams.get('provider'), back = url.searchParams.get('redirect_uri'), state = url.searchParams.get('state');
  const pre = provider === 'github' ? 'gh-' : 'ms-';
  const link = (label, id, q) => '<p><a id="' + id + '" href="' + back + '?' + new URLSearchParams(Object.assign({ state }, q)) + '">' + label + '</a></p>';
  return '<!doctype html><meta charset="utf-8"><title>Stand-in for ' + provider + '</title><body style="font:16px system-ui;margin:40px">' +
    '<h1>Stand-in for ' + provider + '</h1>' +
    Object.keys(people).map((n) => link('Allow, as person ' + n, 'as' + n, { code: pre + n })).join('') +
    link('Cancel', 'cancel', { error: 'access_denied' }) + link('Allow, but the code turns out invalid', 'bad', { code: 'invalid' }) + '</body>';
}

async function api(req, res) {
  const url = new URL(req.url, API);
  // test help only: /_owner?login=octocat puts that account on the team as an owner
  if (url.pathname === '/_owner') {
    const r = db.prepare("INSERT OR REPLACE INTO roles (user_id, role, granted_at) SELECT id, 'owner', 0 FROM users WHERE login = ?").run(url.searchParams.get('login'));
    res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('owners made: ' + r.changes); return;
  }
  if (url.pathname === '/_consent') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(consent(url)); return; }
  const chunks = []; for await (const c of req) chunks.push(c);
  const init = { method: req.method, headers: req.headers };
  if (chunks.length) init.body = Buffer.concat(chunks);
  const r = await worker.fetch(new Request(API + req.url, init), env);
  const headers = Object.fromEntries(r.headers);
  const to = headers.location && new URL(headers.location);
  if (to && /github\.com|modelscope\.cn/.test(to.hostname)) {
    headers.location = API + '/_consent?' + new URLSearchParams({ provider: /github/.test(to.hostname) ? 'github' : 'modelscope',
      redirect_uri: to.searchParams.get('redirect_uri'), state: to.searchParams.get('state') });
  }
  res.writeHead(r.status, headers);
  res.end(Buffer.from(await r.arrayBuffer()));
}

async function upload(req, res) {
  const parts = []; for await (const c of req) parts.push(c);
  const body = Buffer.concat(parts);
  // test help only: PUT /_push?repo=owner/name with { path: base64 } puts a public dataset on the stand-in
  if (req.method === 'PUT' && req.url.startsWith('/_push?')) {
    const files = Object.fromEntries(Object.entries(JSON.parse(body)).map(([p, v]) => [p, Buffer.from(v, 'base64')]));
    res.end(fake.push(new URL(req.url, UPLOAD).searchParams.get('repo'), files)); return;
  }
  const r = await uploader.fetch(new Request(UPLOAD + req.url, { method: req.method, headers: req.headers, body: body.length ? body : undefined }), uploadEnv);
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}

http.createServer((req, res) => upload(req, res).catch((e) => { res.writeHead(500); res.end(String(e)); })).listen(UPLOAD_PORT, '127.0.0.1');
http.createServer((req, res) => mail(req, res).catch((e) => { res.writeHead(500); res.end(String(e)); })).listen(8792, '127.0.0.1');
http.createServer(site(true)).listen(8788, '127.0.0.1');
http.createServer((req, res) => api(req, res).catch((e) => { res.writeHead(500); res.end(String(e)); })).listen(8789, '127.0.0.1');
http.createServer(site(false)).listen(8798, '127.0.0.1');
console.log('site ' + SITE + '/login.html   service ' + API + '   site as shipped http://localhost:8798/login.html   ModelScope ' + hub.MODELSCOPE_SITE);
