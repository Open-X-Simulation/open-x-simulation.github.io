#!/usr/bin/env bash
# Publishes the site to Cloudflare (Worker "oxs-site", static files only; settings in site-wrangler.toml): the last
# commit of this repository, without backend/ and the repository's own housekeeping files. Run it after pushing.
# It needs `npx wrangler login` done once on this machine.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(dirname "$here")"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir "$work/site"
git -C "$root" archive HEAD | tar -x -C "$work/site"
rm -rf "$work/site/backend" "$work/site/_config.yml" "$work/site/CNAME" "$work/site/.gitignore"
cp "$here/site-wrangler.toml" "$work/wrangler.toml"
cp "$here/site-worker.js" "$work/site-worker.js"
# how long browsers may keep files without asking again: pages always ask, everything under assets/ for an hour
printf '/assets/*\n  Cache-Control: public, max-age=3600\n' > "$work/site/_headers"
cd "$work"
npx --yes wrangler@latest deploy --message "$(git -C "$root" log -1 --format=%h)"
