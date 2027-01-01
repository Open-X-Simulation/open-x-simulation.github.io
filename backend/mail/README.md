# The mail desk

`mail.html` (from the admin page: *Mail*) lets the organising team write to contributors and answer what comes in, all as
`contact@open-x-simulation.com`. The Worker `oxs-mail` does the work, with Resend, and a D1 database of its own.

- **Only the team.** `backend/site/worker.js` hands out the page and its script only to owners and admins, and this service asks
  the sign-in service again on every call. The one open address is `/hook`, where Resend reports; it checks the signature.
- **Sending.** What was previewed is what is sent, once per person. Group emails only go to addresses in our own database (accounts,
  contacts and authors of submissions), at most 80 a day; the rest follows by itself the next day (UTC). Bounces and complaints
  take an address off group emails.
- **Receiving.** Porkbun forwards `contact@` into our Inbox at Resend (one address can forward to several mailboxes, so what it forwards to today
  stays). No MX record changes. Every five minutes the Worker reads the conversations that moved, and keeps their list and words here; originals and
  attachments stay at Resend and are fetched on demand, always as a download. Nothing is deleted by itself. Letters Resend takes for spam are shown too.
- **Whom an answer goes to** (`src/whom.js`). The From line of the letter decides, never the envelope. If anything does not fit, a person has to choose,
  and the service refuses an answer without that. Until `FORWARDING_CHECKED = "on"` this holds for every letter. Answers go out like all our emails, to
  exactly the address shown. Resend's own "reply" is not used: it chooses the address by itself.
- **Trouble is said, not hidden**: on the page if the Inbox was not read for 20 minutes, a conversation cannot be read, the key is refused, a letter came
  in above the allowance, or a file is not handed out.

## Limits

- Resend's free plan: 3 inboxes, and 100 emails a day / 3,000 a month, sent and received together. What comes in above that may not be handed out
  (`email_above_quota`). Group emails stop at 80 a day, less what came in.
- Porkbun: 20 forwards per domain. Its API counts an address together with one mailbox as a forward. No limit on the size of a letter is documented.
- Resend says conversations and their attachments in an Inbox are kept until deleted. But the Inbox API gives only name and size of an attachment; the
  download is part of the API for received emails, whose data is kept for 30 days. Whether it still works after that is **not documented**.

## Setting it up

1. `npx wrangler d1 create oxs-mail`, put the id into `wrangler.toml`, then `npx wrangler d1 execute oxs-mail --remote --file schema.sql`
2. `npx wrangler deploy`, here, and only then publish the site.
3. Sending: `npx wrangler secret put RESEND_API_KEY --name oxs-mail` (a key with *Sending access*).

Receiving, on top of that. Each step can be undone by itself; sending goes on throughout:

| | Step | Check | To undo |
| - | - | - | - |
| 1 | Note the version that runs (`npx wrangler deployments list`). Run `schema.sql` again: it only adds tables and indexes | sending page as before | not needed: the old version ignores them |
| 2 | Deploy with `RECEIVING = "off"`, then publish the site | the inbox says it is not switched on | `npx wrangler rollback <version>`, and revert the commit of the page |
| 3 | At Resend: create the Inbox `contact@` with *forwarding*; leave its agent without instructions | it shows a receiving address | leave it: deleting an Inbox deletes its conversations for good |
| 4 | At Resend a key with *Full access*: `npx wrangler secret put RESEND_READ_KEY --name oxs-mail`. Then `RECEIVING = "on"`, deploy | empty and up to date | `RECEIVING = "off"`, deploy; delete the key |
| 5 | Send one letter with an attachment straight to the receiving address | it is there, the file is the same, byte for byte | |
| 6 | At Porkbun **add** the receiving address as a further destination of `contact@`; do not touch the one that is there. Stop if it wants to change DNS | one letter to `contact@` from outside, with a Reply-To elsewhere: it arrives in both places, with the right sender and Reply-To | remove only that destination |
| 7 | Only after letters from several providers were right: `FORWARDING_CHECKED = "on"`, deploy | | back to `"off"` |
| 8 | After 31 days: download the attachment of step 5 again, and correct the note on the page and here | | |

Going back to the version before the Inbox: its clock deletes letters from the list here after 180 days; they stay at Resend.

Optional, for "delivered" and "bounced", and letters within seconds: in Resend a webhook to `https://mailer.open-x-simulation.com/hook` for
`email.delivered`, `bounced`, `complained`, `failed`, `suppressed` and `inbox.email.received`; its signing secret becomes `RESEND_HOOK_SECRET`.

To stop all sending at once: `SENDING = "off"` in `wrangler.toml` and deploy. Never put a key into the repository.

Tests: `node backend/mail/test/run.mjs` and `node backend/mail/test/inbox.mjs`. To look at it: `node backend/test/dev-server.mjs` (nothing is emailed).
