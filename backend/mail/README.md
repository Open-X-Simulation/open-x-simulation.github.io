# The mail desk

`mail.html` (from the admin page: *Mail*) lets the organising team write to contributors and answer what comes in, all as
`contact@open-x-simulation.com`. The Worker `oxs-mail` does the work, with Resend, and a D1 database of its own.

- **Only the team.** `backend/site/worker.js` hands out the page and its script only to owners and admins, and this service asks
  the sign-in service again on every call. The one open address is `/hook`, where Resend reports; it checks the signature.
- **Sending.** What was previewed is what is sent, once per person. Group emails only go to addresses in our own database (accounts,
  contacts and authors of submissions), at most 90 a day; the rest follows by itself the next day (UTC). Bounces and complaints
  take an address off group emails.
- **Receiving.** The MX records of the domain stay with Porkbun, which forwards `contact@` to the team's Gmail. A Gmail filter
  forwards a copy to `contact@in.open-x-simulation.com`, which Resend receives. Gmail keeps the original. Letters are shown as plain
  text, attachments are not kept, and everything is deleted after 180 days.

## Setting it up

1. `npx wrangler d1 create oxs-mail`, put the id into `wrangler.toml`, then `npx wrangler d1 execute oxs-mail --remote --file schema.sql`
2. `npx wrangler deploy`, here, and only then publish the site.
3. Sending: `npx wrangler secret put RESEND_API_KEY --name oxs-mail` (a key with *Sending access*).
4. Reports: in Resend a webhook to `https://mailer.open-x-simulation.com/hook` for delivered, bounced, complained, failed, suppressed and
   received; its signing secret becomes `RESEND_HOOK_SECRET`.
5. Receiving: in Resend the domain `in.open-x-simulation.com` with *Receiving* on and its MX record **on that subdomain only**; a key with
   *Full access* becomes `RESEND_READ_KEY` (Resend has nothing smaller that can read). In Gmail add the forwarding address; its
   confirmation arrives in the inbox of the page; then a filter `to:contact@open-x-simulation.com` → forward.

To stop all sending at once: `SENDING = "off"` in `wrangler.toml` and deploy. Never put a key into the repository.

Tests: `node backend/mail/test/run.mjs`. To look at it: `node backend/test/dev-server.mjs` (nothing is emailed).
