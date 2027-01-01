# The email list

Harvous is moving its email list from Audienceful into its own database. Mailings will go out through Resend. Until then both lists are kept, and nothing is sent from this one.

- **Table:** `EmailContacts`, one row per address: members, and people who only get the emails. Only `subscribed` may be emailed.
- **Code:** `server/utils/email-contacts.ts`. Sign-in calls `personJoinedOrChanged` and `personLeft`, and neither knows which sign-in service is calling. Clerk's webhook calls the first; account deletion calls the second.
- **Admin:** People (`server/routes/admin-people.ts`, `spa/src/pages/AdminPeoplePage.tsx`). It edits tags and nothing else. `POST /api/migrations/import-audienceful` is the same import for a script holding the migration key.
- **Children:** People marks members a family has as a child. Decide whether they are left out before the first mailing.
- **Newsletter form:** harvous.com sends an address to `POST /api/newsletter/join`, which emails it a link (Cloudflare Email Sending, at most 60 a day). Pressing the button behind the link adds the person, tagged Newsletter. Nothing is stored before that. They are not added to Audienceful, so they get nothing until mailings go out from here.
- **The rule:** nothing automatic turns an unsubscribe or a bounce back on. Only the person can, with the newsletter form.
- **What came from Audienceful:** tags are in `tags`. Everything else it held on a person (custom fields, notes, dates, open and click rates) is in `audienceful`, as it was given.

## Writing emails

Admin › Emails (`/admin/emails`). You write in the email itself; + or / adds a quote, passage, button, Discover item, list or divider. Every email, drafts included, can be duplicated.

- **Not on yet:** nothing here can email the list. **Send test** goes only to the signed-in admin's own address (Cloudflare, 20 a day).
- **One renderer:** `src/utils/email-blocks.ts` turns the blocks into the HTML and plain text, for Review, for tests, and later for Resend. A new block needs adding there, in `EmailBuilder.tsx` and in `admin-emails.css`.
- **Header pictures:** `public/images/email/`, made from harvous.com's backgrounds by `scripts/make-email-pictures.mjs`. Never rename or delete one: sent emails load it from app.harvous.com.
- **Merge tags:** `{` or the Merge tag button. First name, church, month joined and time away (`src/data/email-tags.ts`), each with the words to use when we don't know. They work in the email, not the subject: Resend's docs cover only the email. The values go to Resend, so never add one made from what somebody wrote. Before the first mailing, each tag needs a contact property in Resend with the same name.
- **Delivery settings:** from, replies, who gets it, and when (`src/utils/email-delivery.ts`), saved with the email. `reaches()` in `server/routes/admin-emails.ts` is the one rule for who that is; the sender must use it too. Unsubscribed, bounced and children's accounts are always out. Duplicating copies all of it but the time.
- **Footer:** the unsubscribe line and mailing address are always added. Set `EMAIL_MAILING_ADDRESS` on Fly before the first mailing.
- **Saving:** each save names the version it started from, so a second tab is told instead of overwriting.
- **Table:** `server/db/manual/create-emails.sql`, through the "Database change" workflow.

## Bringing the list over

1. Done 2026-12-31: the table is in the live database.
2. In the app, **Admin › People › Audienceful › Count people**. It changes nothing. Compare the numbers with Audienceful's own, **unsubscribed above all**: its API docs don't say whether unsubscribed people are in the list it gives. If they are missing, import them from a CSV export before anything is sent.
3. **Copy everyone**, on the same card. First done 2026-12-31: 571 people, 77 of them unsubscribed.
4. Run it again right before the first mailing, since people unsubscribe in Audienceful until then.
