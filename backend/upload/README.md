# OXS data submission

Contributors check their dataset, upload it to **their own** public repository on ModelScope, and hand in its address and the
token of the check. A Cloudflare Worker next to the sign-in service, on the same database, compares the two. No file and no
ModelScope credential passes through it.

- `../../precheck.html`, `../../assets/precheck/`: the check. `oxs-validate-supplier-v1.zip` is the OXS Verifier V1 (DVC 1.3.2)
  as its authors supplied it (1.3.0), changed here in two places of `checks.py`: AV1 video is accepted (1.3.1), and the licence must be CC-BY-NC-4.0 (1.3.2); `oxs_compare.py` lists what differs on ModelScope; `oxs-example.zip` is made by `test/sample.py`
- `../../format.html`: the full standard and every rule, made by `../format/build.py` from `../../assets/format/*.md`
- `../../upload.html`, `../../assets/upload.js`, `upload.css`, `text-upload.js`: the data page
- `src/worker.js`: the service (what each address does is listed at the top); `schema.sql`, `wrangler.toml`
- `publish.py`: for the team: the list, whether repositories changed, copying to the organisation
- `test/run.mjs`: tests (`node backend/upload/test/run.mjs`), the real verifier included

## The token

The verifier's `run` writes `token.txt`, a signed JWS. The service reads from it: `version` and `bundle_sha256` (which release;
the known ones are in `CHECKERS` in `src/worker.js`), the result, `exp` (seven days), `dataset_id`, `dataset_sha256` and `nonce`.

- `dataset_sha256` is the SHA-256 of `[[path,size,sha256],…]`, sorted by path, as compact JSON, over every file of the folder. The
  service works it out again from ModelScope's list. `oxs_token.txt` is left out, and so are `README.md` and `.gitattributes`
  if ModelScope added them.
- `nonce` is the submission's code, shown on the data page: the first 48 digits of SHA-256(`oxs-submission:<number>`). It ties
  the token to one submission and is no secret.

It is signed on the contributor's machine with a key of their own (Ed25519). The service does not ask for the public key and does
not verify the signature: anybody can make a key and sign a made-up token, so it would prove nothing about the data. `kid` in
the token is the SHA-256 of the public key, so a key can still be asked for and matched later. The service relies on what it
reads itself, and `publish.py` runs the verifier again before it accepts a dataset.

A new release of the verifier: replace the zip and its `.sha256`, the checksum and version in `precheck.html`, add the release to
`CHECKERS`, and update the rules in `assets/format/*.md`.

## The invitation

Contributors invite one of the team's ModelScope accounts (`INVITE` in `wrangler.toml`) as a collaborator of their dataset, so
that the team can bring it into the organisation. The service picks the account: when a contributor first opens the data page,
each of their submissions gets the account that has the fewest, by chance among equals, and keeps it (table `invites`). The admin page
shows who manages what: the names behind the accounts are in the table `managers`, filled in by hand:
`INSERT OR REPLACE INTO managers (account, name, user_id) VALUES ('<ModelScope account>', '<name>', <users.id>)`. Take an
account out of `INVITE` and its submissions get another one; add one and it gets the next ones until it has caught up.
The page shows only that account and asks whether it was invited; without a yes nothing is handed in. ModelScope does not show collaborators to
others: the service only notes the answer, and `publish.py` lists it. That account sees whether the invitation came.
A collaborator may be able to change files, so keep those accounts' access tokens private.

## After it is handed in

The contributor still owns the repository and can change or delete it. `publish.py --check` shows who did; `publish.py <id>`
fetches the version that was handed in, checks every SHA-256, runs the verifier, and copies it to a private repository of the organisation. Making it public
and adding it to the collection is done by hand on ModelScope.

## Deploying

In this folder, with the project's Cloudflare account (`--profile george`, see `../README.md`, "Which Cloudflare account"):

```bash
npx wrangler d1 execute oxs-auth --remote --file schema.sql
npx wrangler secret put TEAM_KEY          # a long random text; publish.py wants the same as OXS_TEAM_KEY
npx wrangler deploy
```

Until `EARLY_UNTIL` (`../site/wrangler.toml`) only the organising team can open the data pages; `../site/worker.js` sees to it
(`node backend/site/test/run.mjs`). Do not push them to the public repository before that day.

To look at everything on this machine: `UPLOAD_PORT=8791 STAGE3_OPENS=2026-12-08 node backend/test/dev-server.mjs`; with
`REAL_MODELSCOPE=1` datasets are read from the real ModelScope.
