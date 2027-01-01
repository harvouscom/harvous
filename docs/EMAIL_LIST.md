# The email list

Harvous is moving its email list from Audienceful into its own database. Mailings will go out through Resend. Until then both lists are kept, and nothing is sent from this one.

- **Table:** `EmailContacts`, one row per address: members, and people who only get the emails. Only `subscribed` may be emailed.
- **Code:** `server/utils/email-contacts.ts`. Sign-in calls `personJoinedOrChanged` and `personLeft`, and neither knows which sign-in service is calling. Clerk's webhook calls the first; account deletion calls the second.
- **Admin:** People (`server/routes/admin-people.ts`, `spa/src/pages/AdminPeoplePage.tsx`). It edits tags and nothing else. `POST /api/migrations/import-audienceful` is the same import for a script holding the migration key.
- **Children:** People marks members a family has as a child. Decide whether they are left out before the first mailing.
- **The rule:** nothing automatic turns an unsubscribe or a bounce back on.
- **What came from Audienceful:** tags are in `tags`. Everything else it held on a person (custom fields, notes, dates, open and click rates) is in `audienceful`, as it was given.

## Bringing the list over

1. Done 2026-12-31: the table is in the live database.
2. In the app, **Admin › People › Audienceful › Count people**. It changes nothing. Compare the numbers with Audienceful's own, **unsubscribed above all**: its API docs don't say whether unsubscribed people are in the list it gives. If they are missing, import them from a CSV export before anything is sent.
3. **Copy everyone**, on the same card.
4. Run it again right before the first mailing, since people unsubscribe in Audienceful until then.
