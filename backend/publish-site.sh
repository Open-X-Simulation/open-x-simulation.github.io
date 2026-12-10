#!/usr/bin/env bash
# Publishes the site to Cloudflare by hand (Worker "oxs-site"; settings and files in site/): the last commit of
# this repository, without backend/ and the repository's own housekeeping files. Cloudflare does the same by itself
# on every commit to main once the Worker is connected to the repository (README.md, "Publishing the site"); this
# script is for when that is off, or to publish again. Run after pushing. wrangler runs inside backend/, so it uses
# the same Cloudflare login as the rest of this folder (README.md, "Which Cloudflare account").
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(dirname "$here")"
bash "$here/site/build.sh"
cd "$here/site"
npx --yes wrangler@latest deploy --message "$(git -C "$root" log -1 --format=%h)"
