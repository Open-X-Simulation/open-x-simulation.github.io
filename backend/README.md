# OXS sign-in service

The site is static, so it cannot keep a secret. This small service (a Cloudflare Worker with a D1 database) is the one
place that holds the OAuth client secrets. It lets contributors sign in with **GitHub** or **ModelScope**, records
who registered, and keeps what they file in the contributor portal (stage 1: expressions of interest).

- `src/worker.js`: the service
- `schema.sql`: its tables (`users`, `sessions`, `grants`, `eois`, `roles`, `profiles`, `notices`)
- `wrangler.toml`: deployment settings
- `test/run.mjs`: tests, with stand-ins for both providers (`node backend/test/run.mjs`)
- `test/dev-server.mjs`: site + service + stand-in providers on this machine (`node backend/test/dev-server.mjs`)

This folder is kept out of the published site by `_config.yml` at the top of the repository.

## Status

In service since 2026-12-08 at `https://auth.open-x-simulation.com`, in the project's own Cloudflare account, with
its database (`oxs-auth`, Asia-Pacific): the domain's DNS is at Cloudflare, both applications are registered with
callbacks at that address, their keys and `STATE_SECRET` are in the service, and `API` in `assets/auth.js` names it.
Before that it ran for a few hours at a temporary `*.workers.dev` address in another account; the people, sessions
and expressions of interest recorded there were copied across unchanged (the two databases were compared line by
line at the switch).

ModelScope sign-in was tried against the real service on 2026-12-08 and works: ModelScope accepts a callback address
on our own domain, and the account is recorded with username, display name and picture. With the `openid profile`
scope ModelScope does not hand over an email address, so ModelScope accounts have none on record.

GitHub sign-in was tried with a real account on 2026-12-08 as well and works; GitHub accounts are recorded with
their verified email address.

## Setting it up (once)

The service answers at **`https://auth.open-x-simulation.com`**. Most contributors are in mainland China, and the
`*.workers.dev` addresses Cloudflare hands out cannot be reached from there, so the service uses a name of our own.
Cloudflare only attaches such a name to a Worker when the domain's DNS is hosted at Cloudflare, so step 2 moves the
DNS hosting from Porkbun to Cloudflare. The domain stays registered at Porkbun, and the site and the mail forwarding
keep working as long as the records below are carried over.

All commands run in this folder. Node 22.5 or newer.

1. **Cloudflare.** Create a free account, then:

   ```bash
   npx wrangler login
   ```

2. **Move the DNS hosting.** In the Cloudflare dashboard choose *Add a domain*, enter `open-x-simulation.com`, pick
   the Free plan. Cloudflare scans the existing records; make sure exactly these eight are there, each with the proxy
   switched **off** ("DNS only", grey cloud):

   | Type | Name | Value |
   |---|---|---|
   | A | `open-x-simulation.com` | `185.199.108.153` |
   | A | `open-x-simulation.com` | `185.199.109.153` |
   | A | `open-x-simulation.com` | `185.199.110.153` |
   | A | `open-x-simulation.com` | `185.199.111.153` |
   | CNAME | `www` | `open-x-simulation.github.io` |
   | MX | `open-x-simulation.com` | `fwd1.porkbun.com`, priority 10 |
   | MX | `open-x-simulation.com` | `fwd2.porkbun.com`, priority 20 |
   | TXT | `open-x-simulation.com` | `v=spf1 include:_spf.porkbun.com ~all` |

   (These are the records Porkbun served on 2026-12-08. The four A records and the CNAME are the site on GitHub Pages;
   the MX and TXT records are the mail forwarding for `contact@`.)

   Cloudflare then shows two nameservers. Before switching, check that they already answer correctly, for example:

   ```bash
   dig +short MX open-x-simulation.com @<first-cloudflare-nameserver>
   ```

   Then, at Porkbun: domain → *Authoritative nameservers* → replace the four Porkbun ones with Cloudflare's two.
   Cloudflare sends an email when the domain is active (usually within the hour).

3. **Database.**

   ```bash
   npx wrangler d1 create oxs-auth
   ```

   Paste the `database_id` it prints into `wrangler.toml`, then create the tables:

   ```bash
   npx wrangler d1 execute oxs-auth --remote --file schema.sql
   ```

4. **Deploy.** This also creates the `auth` record and its certificate.

   ```bash
   npx wrangler deploy
   ```

5. **Register the two applications.** Each gives a client ID and a client secret. They can be created before step 4;
   the callback addresses are fixed.

   | | Where | Callback address |
   |---|---|---|
   | GitHub | the `Open-X-Simulation` organization → Settings → Developer settings → OAuth Apps → New OAuth App. Homepage: `https://open-x-simulation.com` | `https://auth.open-x-simulation.com/callback/github` |
   | ModelScope | modelscope.cn → 访问控制 → 互联应用 → create an application | `https://auth.open-x-simulation.com/callback/modelscope` |

6. **Give the service its secrets.** Each command asks for the value; nothing is written to a file.

   ```bash
   npx wrangler secret put STATE_SECRET
   ```

   (any long random string, for example the output of `openssl rand -hex 32`)

   ```bash
   npx wrangler secret put GITHUB_CLIENT_ID
   ```

   ```bash
   npx wrangler secret put GITHUB_CLIENT_SECRET
   ```

   ```bash
   npx wrangler secret put MODELSCOPE_CLIENT_ID
   ```

   ```bash
   npx wrangler secret put MODELSCOPE_CLIENT_SECRET
   ```

   A provider whose two values are missing is simply not offered, so one can go live before the other.
   Check with `curl https://auth.open-x-simulation.com/providers`.

7. **Switch the site on.** In `assets/auth.js` set `var API = 'https://auth.open-x-simulation.com';`, raise the `?v=`
   number in the three HTML files, commit and push.

Never commit a client secret, and never put one in `assets/`.

## Which Cloudflare account

Everything belongs in the project's own Cloudflare account. On the machine this is developed on, wrangler has two
logins: the default one (another account, where the first deployment was made by mistake) and a profile named
`george` for the project's account. The folder `backend/` is bound to that profile
(`npx wrangler auth activate george backend`), so every wrangler command run inside `backend/` goes to the right
account; `npx wrangler whoami` there says which. On another machine: `npx wrangler auth create <name>`, then bind
the folder the same way.

In that account: the Worker `oxs-auth` (this service) with the D1 database `oxs-auth`, and the Worker `oxs-site`
(the site, see below).

## Where the site is served from

Today: GitHub Pages, from the `main` branch (a push is live about a minute later), with the sign-in service still
answering at its first, temporary address in the other account.

Being moved to Cloudflare, so that everything is in one place, on our own domain and off `github.io`: the Worker
`oxs-site` serves the same files as static assets (settings: `site/wrangler.toml`; its files are gathered by `site/build.sh`, which takes the last commit without
`backend/`). No code runs for it, with two exceptions in `site/worker.js`:
`/` is answered with `index.html`, and the video clips answer partial requests, which Cloudflare's static hosting
does not do by itself and Safari needs. Pages are served under their exact file names (`login.html`, no redirect to
`/login`). Browsers re-check pages every time and keep everything under `assets/` for an hour.

The site is served by the Worker `oxs-site` at `open-x-simulation.com` since 2026-12-08 (`www` and plain http are
sent on to `https://open-x-simulation.com`). 

### Publishing the site

Two ways, both doing the same thing (`site/build.sh`, then `wrangler deploy` in `site/`):

- **By itself** (connected on 2026-12-11): the Worker is connected to this repository in Cloudflare (Workers & Pages → `oxs-site` →
  Settings → Builds): root directory `backend/site`, build command `bash build.sh`, deploy command
  `npx wrangler deploy`, branch `main`, builds for other branches off. Every commit that reaches `main` is then live
  a minute or two later, so whoever can push to `main` can change the site: keep `main` behind pull requests.
- **By hand**: push, then `./publish-site.sh`. Needed while the connection is off, and harmless when it is on.

The sign-in service is not published this way: it is deployed by hand (`npx wrangler deploy` in `backend/`).

To check, compare a served file with the commit:
`curl -s https://open-x-simulation.com/index.html | sha256sum` against `git show HEAD:index.html | sha256sum`.

How the move went, for the record:

1. The domain's DNS went to Cloudflare with the same records as before (DNSSEC off).
2. The sign-in service got its address, `auth.open-x-simulation.com`, and its keys. GitHub has an OAuth app of its
   own for this address (an app has a single callback address; people are recognised by their GitHub account, not
   by the app). ModelScope keeps the app it had, with the new callback, since its account identifiers may be tied to
   the app.
3. `API` in `assets/auth.js` was pointed at the new address; the data was identical on both sides at that moment.
4. The old records that pointed at GitHub (four A records, the `www` CNAME) were deleted by hand in the dashboard:
   Cloudflare does not attach a name to a Worker while such records exist, and wrangler's login may not edit DNS
   records. The names were attached seconds later.

GitHub Pages is still switched on for the repository, for one purpose: the old address
`open-x-simulation.github.io` forwards to `open-x-simulation.com`. Nobody is served pages from GitHub any more.

Cleared away on 2026-12-08, once sign-in with real GitHub and ModelScope accounts had been tried on the new
address: the Workers and the database of the first deployment in the other account, and the first GitHub app. Mail
to contact@open-x-simulation.com was tried after the move and still arrives. Not measured yet: how the site and the
sign-in respond from mainland China (see below).

Never run `wrangler pages …` inside `backend/`: with this version of wrangler it deploys the folder's Worker (the
sign-in service) under the name given, which is how a stray copy once appeared and had to be deleted.

## Reach from mainland China

Not measured yet: it can only be checked from a network inside the mainland once the service is up. What is known:
ModelScope itself is domestic; a Cloudflare address on our own domain is normally reachable but not fast; GitHub's
sign-in page is reachable only some of the time, which is why ModelScope is the sign-in most contributors in China
will use. The site itself (GitHub Pages) is in the same position as the service.

## Stages

Contributing runs in five stages, shown as a progress row on the contribute page (`portal.html`):

1. **Expression of interest**: a form per dataset (fields: `EOI_FIELDS` in `src/worker.js`; the form itself is in
   `portal.html`, its behaviour in `assets/portal.js`).
2. **Pre-submission check**, 3. **Data submission**, 4. **Data verification** and 5. **Authorship confirmation**:
   names in the progress row for now (keys `precheck`, `submission`, `verification`, `authorship`); none has a page yet.

On the site a dataset somebody brings is called a submission; the service and the database still say `eoi`.
The team can remove one from the admin page (`DELETE /admin/eois/<id>`, admins and owners). The row is deleted
and a row is written to `notices` for its owner: they see "the organising team removed your submission …" on
their pages, with the reason if one was typed, until they dismiss it (`POST /notices/<id>/read`). The notice keeps
the whole submission in its `data` (`eoi`), so one removed by mistake can be put back by hand. No email is sent:
the sign-in service has no way to send mail (the team's mail page is `mail/`).

When each stage is open is set in `wrangler.toml` (`STAGE1_OPENS`, `STAGE1_CLOSES`, ... `STAGE5_CLOSES`): dates as
`YYYY-MM-DD`, counted in UTC. A stage is open from the start of its OPENS day to the end of its CLOSES day; with no
OPENS date it shows "Not open yet", with a future one "Opens <date>", and with no CLOSES date it stays open. After
changing a date:

```bash
npx wrangler deploy
```

Expressions of interest can be filed, changed and withdrawn only while stage 1 is open.

## The admin page and who may open it

`admin.html` shows every expression of interest (with search and a CSV download) and everybody who registered. The
page itself holds nothing; the service checks on every call that the signed-in account is on the organising team,
which is the `roles` table:

- **owner**: can read everything and, on the People tab, let a registered person in as admin or take that away.
  Owners are made and unmade only here, by hand, so that no click on the page can hand the keys on or lock everybody
  out.
- **admin**: can read everything; cannot change who is on the team.

A person has to sign in to the site once before they can be given a role. To make somebody an owner (here the GitHub
account `some-login`):

```bash
npx wrangler d1 execute oxs-auth --remote --command "INSERT OR REPLACE INTO roles (user_id, role, granted_at) SELECT id, 'owner', strftime('%s','now') * 1000 FROM users WHERE provider = 'github' AND login = 'some-login'"
```

To see the team, and to take somebody off it:

```bash
npx wrangler d1 execute oxs-auth --remote --command "SELECT u.id, u.provider, u.login, r.role FROM roles r JOIN users u ON u.id = r.user_id"
```

```bash
npx wrangler d1 execute oxs-auth --remote --command "DELETE FROM roles WHERE user_id = 3"
```

## Looking at the expressions of interest

The admin page is the usual way. The same from the command line:


```bash
npx wrangler d1 execute oxs-auth --remote --command "SELECT e.id, u.provider, u.login, e.dataset_name, json_extract(e.data, '$.affiliation') AS affiliation, json_extract(e.data, '$.contact') AS contact, json_extract(e.data, '$.sim_type') AS sim_type, json_extract(e.data, '$.authors') AS authors, datetime(e.created_at / 1000, 'unixepoch') AS filed FROM eois e JOIN users u ON u.id = e.user_id ORDER BY e.id"
```

Everything a form contains (as JSON, one row per form), for example to load into a spreadsheet:

```bash
npx wrangler d1 execute oxs-auth --remote --json --command "SELECT e.id, u.provider, u.login, e.data FROM eois e JOIN users u ON u.id = e.user_id ORDER BY e.id"
```

## Looking at who registered

```bash
npx wrangler d1 execute oxs-auth --remote --command "SELECT id, provider, login, name, email, status, datetime(created_at / 1000, 'unixepoch') AS joined FROM users ORDER BY id DESC"
```

`status` is ours to use (`registered` at first). For example, to mark user 3 as approved:

```bash
npx wrangler d1 execute oxs-auth --remote --command "UPDATE users SET status = 'approved' WHERE id = 3"
```

To remove a person and their sessions:

```bash
npx wrangler d1 execute oxs-auth --remote --command "DELETE FROM users WHERE id = 3"
```

## What is stored

Per account: provider, the provider's id for the account, username, display name, email address, picture address,
status, and the times of the first and the latest sign-in. Session tokens are stored only as SHA-256 hashes and end
after 30 days. The provider's access token is used once to read the profile and is not stored.

Per account, if the person fills it in on `profile.html` (table `profiles`, all optional): name, email address,
affiliation, OpenReview ID. It fills in the forms they start afterwards and is shown to the
organising team on the admin page. Per expression of interest (table `eois`): the form as filed (`EOI_FIELDS`);
its `contact` is an email address (entries filed before 2026-12-08 may hold a phone number there).

GitHub and ModelScope accounts are kept apart: the same person signing in with both is two rows.
