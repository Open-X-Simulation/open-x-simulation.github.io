/* A stand-in for ModelScope, in memory: what anybody may read of a public dataset, as the real one answered on 2026-12-31.
   For the tests and backend/test/dev-server.mjs. */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

export async function standIn() {
  const h = { repos: new Map(), down: false, asked: 0, credentials: 0, onPage: null };
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  // a push: `files` is everything the repository holds from now on
  h.push = (repo, files, isPublic = true) => {
    const old = h.repos.get(repo), id = sha(repo + (old ? old.commits.length : 0)).slice(0, 8);
    const commits = (old ? old.commits : []).concat({ id, files: new Map(Object.entries(files).map(([p, v]) => [p, Buffer.from(v)])) });
    h.repos.set(repo, { isPublic, commits });
    return id;
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), q = url.searchParams;
    const end = (status, body) => { res.writeHead(status); res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body || {})); };
    h.asked++; if (req.headers.authorization || req.headers.cookie) h.credentials++;
    if (h.down) return end(502);
    const m = /^\/api\/v1\/datasets\/([^/]+\/[^/]+)\/repo(\/tree)?$/.exec(url.pathname), repo = m && h.repos.get(m[1]);
    if (!repo || !repo.isPublic) return end(404, { Success: false });
    const commit = q.get('Revision') === 'master' ? repo.commits.at(-1) : repo.commits.find((c) => c.id === q.get('Revision'));
    if (!commit) return end(404, { Success: false });
    if (!m[2]) { const f = commit.files.get(q.get('FilePath')); return f ? end(200, f) : end(404); }
    const folders = new Set([...commit.files.keys()].flatMap((p) => p.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
    const all = [...[...folders].map((p) => ({ Path: p, Type: 'tree', Size: 0, Sha256: '' })), ...[...commit.files].map(([p, v]) => ({ Path: p, Type: 'blob', Size: v.length, Sha256: sha(v) }))];
    const size = +q.get('PageSize'), n = +q.get('PageNumber');
    end(200, { Code: 200, Data: { TotalCount: all.length, LatestCommitter: { ShortId: commit.id }, Files: all.slice(size * (n - 1), size * n) } });
    if (h.onPage) h.onPage(n);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  h.site = 'http://127.0.0.1:' + server.address().port;
  h.settings = { MODELSCOPE_SITE: h.site };
  h.close = () => { server.close(); server.closeAllConnections(); };
  return h;
}
