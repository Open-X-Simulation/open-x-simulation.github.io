/* The only code in front of the site. wrangler.toml next to it sends just five kinds of request through it;
   every other file is served by Cloudflare directly.

   1. The address of the site itself, "/": answered with index.html. (Files are served under exactly their own names,
      so that a link to login.html is not first redirected to /login; the price is that "/" has to be mapped here.)
   2. The pages (*.html), for one reason only: somebody arriving at www.open-x-simulation.com, or over plain http,
      is sent on to https://open-x-simulation.com. Signing in works from that one address and no other.
   3. The video clips. Cloudflare answers a request for part of a file with the whole file. Safari asks for a video
      in parts and does not play it unless it gets exactly the part it asked for, so this answers "Range: bytes=a-b"
      for the clips. They are small (well under 1 MB), so a clip is read whole and cut.
   4. The data pages (EARLY below) until the day EARLY_UNTIL: only the organising team gets them. A page cannot send the
      session it keeps in the browser along with a click, so early.html, which everybody else sees instead, hands it to
      POST /early once; if the sign-in service says it belongs to the team, it comes back as a cookie.
   5. The mail page (TEAM below): only ever for the organising team, in the same way, with team.html and POST /team. Its
      cookie lasts ten minutes, and the service is asked again on every request, so leaving the team counts at once. */
const HOME = 'open-x-simulation.com';
const EARLY = /^\/(precheck|format|upload)\.html$|^\/assets\/(precheck|format)\/|^\/assets\/(text-)?upload\.(js|css)$/;
const TEAM = /^\/mail\.html$|^\/assets\/mail\.js$/;
const GATES = { early: 'Max-Age=86400; HttpOnly; Secure; SameSite=Lax', team: 'Max-Age=600; HttpOnly; Secure; SameSite=Strict' };
async function onTeam(env, token) {
  if (!/^[\w-]{20,200}$/.test(token || '')) return false;
  const r = await env.AUTH.fetch(new Request('https://auth.' + HOME + '/me', { headers: { Authorization: 'Bearer ' + token } }));
  const user = r.ok ? (await r.json()).user : null;
  return !!user && (user.role === 'owner' || user.role === 'admin');
}
async function gate(request, env, url, name) {
  const answer = (status, headers) => new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
  if (url.pathname === '/' + name) {
    if (request.method !== 'POST') return answer(405);
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!await onTeam(env, token)) return answer(403);
    return answer(204, { 'Set-Cookie': 'oxs_' + name + '=' + token + '; Path=/; ' + GATES[name] });
  }
  const cookie = new RegExp('(?:^|;\\s*)oxs_' + name + '=([\\w-]+)').exec(request.headers.get('Cookie') || '');
  const allowed = cookie && await onTeam(env, cookie[1]);
  if (!allowed && !url.pathname.endsWith('.html')) return answer(404);
  const res = await env.ASSETS.fetch(allowed ? request : new Request(new URL('/' + name + '.html', url)));
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'private, no-store'); headers.delete('ETag');
  return new Response(res.body, { status: allowed ? res.status : 403, headers });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === 'www.' + HOME || (url.hostname === HOME && url.protocol === 'http:')) {
      return Response.redirect('https://' + HOME + url.pathname + url.search, 301);
    }
    // decoded first, so that /%70recheck.html is not another name for the same file
    let path = url.pathname;
    try { path = decodeURIComponent(path); } catch (e) {}
    if (path === '/early' || (EARLY.test(path) && Date.now() < Date.parse(env.EARLY_UNTIL))) { url.pathname = path; return gate(request, env, url, 'early'); }
    if (path === '/team' || TEAM.test(path)) { url.pathname = path; return gate(request, env, url, 'team'); }
    if (url.pathname === '/') {
      url.pathname = '/index.html';
      return env.ASSETS.fetch(new Request(url, request));
    }
    const res = await env.ASSETS.fetch(request);
    if (!url.pathname.endsWith('.mp4')) return res;
    const range = request.headers.get('Range');
    if (res.status !== 200 || !res.body || request.method !== 'GET') return res;
    const headers = new Headers(res.headers);
    headers.set('Accept-Ranges', 'bytes');
    const m = /^bytes=(\d*)-(\d*)$/.exec((range || '').trim());
    if (!m || (m[1] === '' && m[2] === '')) return new Response(res.body, { status: 200, headers: headers });
    const bytes = await res.arrayBuffer(), size = bytes.byteLength;
    // "a-b", "a-" (from a to the end) or "-n" (the last n bytes)
    let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    let end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    }
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(bytes.slice(start, end + 1), { status: 206, headers: headers });
  },
};
