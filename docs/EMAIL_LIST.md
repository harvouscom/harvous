# The email list

Harvous is moving its email list from Audienceful into its own database. Mailings will go out through Resend. Until then both lists are kept, and nothing is sent from this one.

- **Table:** `EmailContacts`, one row per address: members, and people who only get the emails. Only `subscribed` may be emailed.
- **Code:** `server/utils/email-contacts.ts`. Sign-in calls `personJoinedOrChanged` and `personLeft`, and neither knows which sign-in service is calling. Clerk's webhook calls the first; account deletion calls the second.
- **The rule:** nothing automatic turns an unsubscribe or a bounce back on.
- **What came from Audienceful:** tags are in `tags`. Everything else it held on a person (custom fields, notes, dates, open and click rates) is in `audienceful`, as it was given.

## Bringing the list over

1. Run the **Database change** workflow with `create-email-contacts.sql`: `check`, then `apply`. The workflow only runs files on `main`, so this comes right after the merge. In between, the code skips the list and logs a warning.
2. `POST /api/migrations/import-audienceful` with the migration key. It only counts. Compare `audienceful.byStatus` with Audienceful's own numbers, **unsubscribed above all**: its API docs don't say whether unsubscribed people are in the list it gives. If they are missing, import them from a CSV export before anything is sent.
3. The same with `?apply=true`.
4. Run it again right before the first mailing, since people unsubscribe in Audienceful until then.
