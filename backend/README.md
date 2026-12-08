# OXS sign-in service

The site is static, so it cannot keep a secret. This small service (a Cloudflare Worker with a D1 database) is the one
place that holds the OAuth client secrets. It lets contributors sign in with **GitHub** or **ModelScope** and records
who registered.

- `src/worker.js`: the service
- `schema.sql`: its three tables (`users`, `sessions`, `grants`)
- `wrangler.toml`: deployment settings
- `test/run.mjs`: tests, with stand-ins for both providers (`node backend/test/run.mjs`)
- `test/dev-server.mjs`: site + service + stand-in providers on this machine (`node backend/test/dev-server.mjs`)

This folder is kept out of the published site by `_config.yml` at the top of the repository.

## Status

Not deployed. Until it is, `API` in `assets/auth.js` stays empty and the login page shows its buttons disabled with
"Currently unavailable".

The GitHub half follows GitHub's documented OAuth web flow. The ModelScope half is written from the configuration
ModelScope publishes at <https://www.modelscope.cn/.well-known/openid-configuration>; it has not yet been run against
the real service, and whether ModelScope accepts a callback address outside its own Studio domains is only known once
the application is created there (step 4).

## Setting it up (once)

All commands run in this folder. Node 22.5 or newer.

1. **Cloudflare.** Create a free account, then:

   ```bash
   npx wrangler login
   ```

2. **Database.**

   ```bash
   npx wrangler d1 create oxs-auth
   ```

   Paste the `database_id` it prints into `wrangler.toml`, then create the tables:

   ```bash
   npx wrangler d1 execute oxs-auth --remote --file schema.sql
   ```

3. **Deploy.**

   ```bash
   npx wrangler deploy
   ```

   It prints the service's address, `https://oxs-auth.<your-subdomain>.workers.dev`. Call it `<service>` below.

4. **Register the two applications.** Each gives a client ID and a client secret.

   | | Where | Callback address |
   |---|---|---|
   | GitHub | the `Open-X-Simulation` organization → Settings → Developer settings → OAuth Apps → New OAuth App. Homepage: `https://open-x-simulation.com` | `<service>/callback/github` |
   | ModelScope | modelscope.cn → 访问控制 → 互联应用 → create an application | `<service>/callback/modelscope` |

5. **Give the service its secrets.** Each command asks for the value; nothing is written to a file.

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

   A provider whose two values are missing is simply not offered, so GitHub can go live before ModelScope.
   Check with `curl <service>/providers`.

6. **Switch the site on.** In `assets/auth.js` set `var API = '<service>';`, raise the `?v=` number in the three HTML
   files, commit and push.

Never commit a client secret, and never put one in `assets/`.

## The service's address

`*.workers.dev` works at once but cannot be reached from mainland China, which matters because ModelScope sign-in is
there for contributors in China. A name of our own, such as `auth.open-x-simulation.com`, avoids that, but Cloudflare
only attaches one to a Worker when the domain's DNS is hosted at Cloudflare; today it is at Porkbun. Moving it means
changing the nameservers at Porkbun after copying every existing record (including the mail records) to Cloudflare.

If the address changes, change it in three places: the callback address of each application (step 4) and `API` in
`assets/auth.js`.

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

GitHub and ModelScope accounts are kept apart: the same person signing in with both is two rows.
