# The email list

Harvous is moving its email list from Audienceful into its own database. Mailings go out through Resend, once the setup below is done. Until the first one, both lists are kept.

- **Table:** `EmailContacts`, one row per address: members, and people who only get the emails. Only `subscribed` may be emailed.
- **Code:** `server/utils/email-contacts.ts`. Sign-in calls `personJoinedOrChanged` and `personLeft`, and neither knows which sign-in service is calling. Clerk's webhook calls the first; account deletion calls the second.
- **Admin:** People (`server/routes/admin-people.ts`, `spa/src/pages/AdminPeoplePage.tsx`). It edits tags and nothing else. `POST /api/migrations/import-audienceful` is the same import for a script holding the migration key.
- **Children:** members a family has as a child are marked in People and never emailed.
- **Newsletter form:** harvous.com sends an address to `POST /api/newsletter/join`, which emails it a link (Cloudflare Email Sending, at most 60 a day). Pressing the button behind the link adds the person, tagged Newsletter. Nothing is stored before that. They are not added to Audienceful, so they get nothing until mailings go out from here.
- **The rule:** nothing automatic turns an unsubscribe or a bounce back on. Only the person can, with the newsletter form.
- **What came from Audienceful:** tags are in `tags`. Everything else it held on a person (custom fields, notes, dates, open and click rates) is in `audienceful`, as it was given.

## Writing emails

Admin › Emails (`/admin/emails`). You write in the email itself; + or / adds a quote, passage, button, Discover item, list or divider. Every email, drafts included, can be duplicated.

- **Send test** goes only to the signed-in admin's own address (Cloudflare, 20 a day).
- **One renderer:** `src/utils/email-blocks.ts` turns the blocks into the HTML and plain text, for Review, for tests and for Resend. A new block needs adding there, in `EmailBuilder.tsx` and in `admin-emails.css`.
- **Header pictures:** `public/images/email/`, made from harvous.com's backgrounds by `scripts/make-email-pictures.mjs`. Never rename or delete one: sent emails load it from app.harvous.com.
- **Merge tags:** `{` or the Merge tag button. First name, church, month joined and time away (`src/data/email-tags.ts`), each with the words to use when we don't know. They work in the email, not the subject: Resend's docs cover only the email. The values go to Resend, so never add one made from what somebody wrote.
- **Delivery settings:** from, replies, who gets it, and when (`src/utils/email-delivery.ts`), saved with the email. `reaches()` in `server/utils/email-audience.ts` is the one rule for who that is, for the count and for the sender. Unsubscribed, bounced and children's accounts are always out. Duplicating copies all of it but the time.
- **Footer:** the unsubscribe line and mailing address are always added. The address is `EMAIL_MAILING_ADDRESS` on Fly. It can be a home address, so keep it out of this public repository.
- **Saving:** each save names the version it started from, so a second tab is told instead of overwriting.
- **Table:** `server/db/manual/create-emails.sql`, then `add-email-sending.sql`, through the "Database change" workflow.

## Sending

Review › Send to list. `server/utils/email-sender.ts` does it, `server/utils/resend.ts` talks to Resend.

- **Steps:** draft, preparing (about a minute), scheduled, sent. Resend always gets a time at least ten minutes off, so Stop it works until then. After that it stops whatever hasn't left.
- **Once only:** approving names the version and the number of people shown. If either has changed, it asks again.
- **When it's fixed:** who gets it is settled on approval, not at the set time. Anyone who unsubscribes at Resend or deletes their account in between is still left out.
- **At Resend:** the addresses a mailing went to, and the words its merge tags needed (`fill_1`, `fill_2`). An account that is deleted is deleted there too.
- **Unsubscribes and bounces:** Resend leaves those people out of every mailing by itself, straight away. Our list asks it who they are every hour (`learnWhoStopped`), so People can be an hour behind. There is no webhook, because the free plan allows one and another product in the same account uses it. Bounces and spam reports are asked for one mailing at a time, so those other products' emails don't count here. A mailing never turns somebody back on.
- **What we learn:** opens, button presses, and how many members who had been away a week were back within a week. Totals with no names (Derek, 2027-01-01). Everybody's email has the same links in it. Who had been away is kept for that week, then dropped. Keep Resend's own open and click tracking off.

### Setting it up

1. Run `add-email-sending.sql` with the "Database change" workflow.
2. In Resend, add the domain `news.harvous.com`, and its DNS records in Cloudflare. Leave both kinds of tracking off. `RESEND_FROM` on Fly changes the address mailings come from (`hello@news.harvous.com`).
3. On Fly, set `RESEND_API_KEY`, a key with full access. Until it's there, Review says Resend isn't set up. The key covers the whole Resend account, other products included.
4. Send a first one to a tag only you have. Unsubscribe from it, and check that People says so within the hour.

### Before the first real mailing

- Count and Copy again in Admin › People (below), then turn off Audienceful's automations so nobody who unsubscribes here still hears from there.
- Update the privacy policy on harvous.com: Resend instead of Audienceful, and the totals above.

## Bringing the list over

1. Done 2026-12-31: the table is in the live database.
2. In the app, **Admin › People › Audienceful › Count people**. It changes nothing. Compare the numbers with Audienceful's own, **unsubscribed above all**: its API docs don't say whether unsubscribed people are in the list it gives. If they are missing, import them from a CSV export before anything is sent.
3. **Copy everyone**, on the same card. First done 2026-12-31: 571 people, 77 of them unsubscribed.
4. Run it again right before the first mailing, since people unsubscribe in Audienceful until then.
