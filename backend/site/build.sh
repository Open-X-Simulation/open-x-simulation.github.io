#!/usr/bin/env bash
# Puts the site's files into ./public, next to this script, ready for `wrangler deploy` (wrangler.toml here):
# the repository as of its last commit, without backend/ and the repository's own housekeeping files.
# Run by Cloudflare on every commit to main (Workers Builds: root directory backend/site, build command
# `bash build.sh`) and by backend/publish-site.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"
out="$here/public"; rm -rf "$out"; mkdir -p "$out"
if git -C "$root" rev-parse --verify -q HEAD >/dev/null 2>&1; then
  git -C "$root" archive HEAD | tar -x -C "$out"          # the last commit, whatever lies uncommitted in the folder
else
  # no history to read (a build machine that was handed the files alone): the folder as it is
  tar -C "$root" --anchored --no-wildcards-match-slash --exclude=./.git --exclude=./backend --exclude='./*.mp4' --exclude=./.wrangler --exclude=./node_modules -cf - . | tar -x -C "$out"
fi
rm -rf "$out/backend" "$out/_config.yml" "$out/CNAME" "$out/.gitignore" "$out/.git"
test -f "$out/index.html" || { echo "build.sh: no index.html in $out" >&2; exit 1; }
# how long browsers may keep files without asking again: pages always ask, everything under assets/ for an hour
printf '/assets/*\n  Cache-Control: public, max-age=3600\n' > "$out/_headers"
echo "site: $(find "$out" -type f | wc -l) files in $out"
