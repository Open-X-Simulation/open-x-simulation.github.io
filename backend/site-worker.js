/* The only code in front of the site. backend/site-wrangler.toml sends just three kinds of request through it;
   every other file is served by Cloudflare directly.

   1. The address of the site itself, "/": answered with index.html. (Files are served under exactly their own names,
      so that a link to login.html is not first redirected to /login; the price is that "/" has to be mapped here.)
   2. The pages (*.html), for one reason only: somebody arriving at www.open-x-simulation.com, or over plain http,
      is sent on to https://open-x-simulation.com. Signing in works from that one address and no other.
   3. The video clips. Cloudflare answers a request for part of a file with the whole file. Safari asks for a video
      in parts and does not play it unless it gets exactly the part it asked for, so this answers "Range: bytes=a-b"
      for the clips. They are small (well under 1 MB), so a clip is read whole and cut. */
const HOME = 'open-x-simulation.com';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === 'www.' + HOME || (url.hostname === HOME && url.protocol === 'http:')) {
      return Response.redirect('https://' + HOME + url.pathname + url.search, 301);
    }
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
