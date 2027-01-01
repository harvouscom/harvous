# Leaving Clerk

Harvous is moving sign-in from Clerk to Better Auth, a piece at a time. Each piece is merged switched
off, so merging changes nothing for anyone using Harvous today.

| Piece | Setting | State |
|---|---|---|
| Church staff lists | `CHURCH_ROSTER=harvous` | On, set in `fly.toml` |
| Sign-in, server side (Better Auth) | `BETTER_AUTH=on` | Built, off |
| Sign-in and new account screens, the Harvous 4 opening | `VITE_BETTER_AUTH=on`, when the app is built | Built, off |
| Account settings: emails, passkeys, password, devices | same two settings | Built, off |
| Connecting an app (Claude, ChatGPT, Cursor) | `CONNECTOR_SIGN_IN=harvous` | Built, off |

## Church staff lists

Clerk organizations hold each church's staff, roles and invites. With the setting on, Harvous's own
tables do: `ChurchStaffRosters`, `ChurchStaff`, `ChurchStaffInvites`.

`server/utils/clerk-org.ts` is still the one door every caller uses. It asks
`server/utils/church-roster-store.ts` who holds a church's list. The first time a church is needed
with the setting on, its members and waiting invites are copied from Clerk in one transaction. Clerk
is not read for that church again. If Clerk can't be read, nothing is copied and the request fails as
it does today.

What staff notice: nothing, except that new invites come from Harvous and open
`/churches/team/:token` instead of Clerk's page. Invites Clerk already sent still work, through the
`organizationMembership.created` webhook. Changes made in Clerk's dashboard no longer count.

### How it was turned on (2027-01-01)

Organizations were never switched on in the live Clerk, so no staff list loaded there and no church
could be approved. Derek chose Harvous's own lists over switching them on.

1. `create-church-staff.sql` was applied with the "Database change" workflow.
2. `start-new-hope-staff.sql` started New Hope's list with Derek's live account as admin. Its
   organization only ever existed in Clerk's development instance, so there was nothing to copy.
3. `CHURCH_ROSTER = 'harvous'` was added to `fly.toml`.

Invites need `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN` on Fly. Without them an invite
fails with a message and is not saved.

Any other church that was registered before this still tries Clerk first and fails. Start its list the
same way, with its admin chosen on purpose. Check its current leaders first: a sync takes away space
access from a leader who is not on the list, unless the space was granted to them.

### Undoing it

Remove the setting. Clerk's copy is used again, without anything changed since it was turned on, and
churches approved in the meantime have no Clerk organization to return to. So undo in the first hours
or not at all.

### Left for later

- The invite email moves to Resend with the other account emails.

## Sign-in

`server/auth/` holds Harvous's own sign-in, built on Better Auth: a six-digit code by email, passkeys
and passwords. With `BETTER_AUTH` unset, `/api/auth/*` answers 404 and Clerk is the only sign-in.

How it treats the people already here:

- **They keep their id**, the `user_…` their notes are filed under, so nothing they own moves.
- **Someone still signed in through Clerk** is handed one of our sessions by
  `POST /api/auth-move/session` and notices nothing.
- **Someone signed out** enters a code sent to any address they have confirmed. If we don't know the
  address, Clerk is asked whose it is and that person is brought across first.
- **If Clerk can't be asked, the sign-in fails** and can be tried again. It never starts an empty
  account for an address that may already have one.
- **Old passwords don't come across.** A new one is set after signing in.

`server/middleware/auth.ts` accepts our session or a Clerk one, ours first. Child account management
takes ours too, when the request carries an `Authorization` header, which another site can't send.
Live updates use a two-minute token from `GET /api/auth-move/live`.

A new account always starts with an emailed code. Sessions last a year and renew with use. Limits per
address are in `better-auth.ts`; per-IP limits are loose on purpose, because a church shares one IP.

### The screens

`VITE_BETTER_AUTH=on` is read when the app is built, not while it runs. Without it a build has none of
this code. With it, `vite.config.ts` swaps `@clerk/clerk-react` for
`spa/src/lib/own-sign-in/clerk-hooks/`, which answers the same hooks from our session, so the hundred
or so files that import them stay as they are until Clerk is gone.

- `spa/src/pages/paper-sign-in/` is the whole flow: email, code, a first-time check before an empty
  account is made, a cover and a name, then how to sign in next time.
- The pages behind the sheet are the person's own notes when we have them, never a locked one. What
  someone wrote while trying Harvous shows there and moves into the account as it did before.
- The button in the email signs in by itself only in the browser that asked for it. Elsewhere it fills
  in the code and waits for a press.
- `PrototypeWelcome4` opens once for everyone with `importedFromClerkAt`. It talks about notebooks and
  the shelf, so **it must ship together with them**.
- See it without an account at `/__dev/design-system?scene=ds-31-paper-sign-in`.

### Account settings

`server/routes/own-account.ts` and `spa/src/pages/prototype/settings/own-account/`. Changing how someone
gets in needs a sign-in within the hour. Past that, the app asks for an emailed code and then finishes
what they were doing. Nobody is asked for an old password: the code replaces it.

A removed address stays in `AuthEmailAliases` with `removedAt` set. Clerk may still list it, and
without the mark the next lookup there would put it back. Anyone can claim it again, with a code.

A profile photo is made square, stripped of its location, and kept as `profile-photos/<random>.jpg`
beside the inline note images, so it is served at `/attachments/`. Replacing it, removing it or
deleting the account deletes the file (`server/auth/own-photo.ts`).

Deleting an account is in Settings › My Notes, which already removes our sign-in along with the rest.

### Who someone is

`server/auth/people.ts` answers for the parts of the server that used to ask Clerk: admin checks, church
applications, a parent's address, the profile page and the user counts. They still ask Clerk about
anyone not brought across yet.

These still use Clerk alone, and go or change when it closes: the nightly Audienceful sync (leaves with
Audienceful), `server/routes/migrations.ts`, `server/routes/debug.ts`, and Clerk's webhook.

### Connecting an app

Claude and the other apps that use the Connector sign people in with Clerk today. With
`CONNECTOR_SIGN_IN=harvous`, new connections use our sign-in (`server/auth/connect.ts`): the app
registers itself, sends the person to `/connect`, and gets a token for an hour that it renews for 90
days. `/connect` is `spa/src/pages/paper-sign-in/ConnectApp.tsx`, in builds with `VITE_BETTER_AUTH=on`.

- **Apps already connected through Clerk may ask to connect once more.** Their token is still taken, but
  when it runs out most apps look up who signs people in and find us, where their renewal isn't known.
- The page shows an app's real icon (`server/connector/app-icons.ts`, from the app's own
  website) only when the address it returns to proves which app it is. A name proves nothing.
- The person is asked every time an app connects. An app on a computer can't prove which app it is.
- Signing out of Harvous doesn't disconnect an app. Settings › Connector does, as it does today.
- Tokens are kept as hashes. The library's routes for managing apps are closed.
- An app looks for our sign-in at `app.harvous.com/.well-known/oauth-authorization-server/api/auth`.
  The Cloudflare Worker passes that to the API, so the Worker must be deployed first.

To turn it on: apply `create-connect-tables.sql`, release the app with our sign-in, then set
`CONNECTOR_SIGN_IN=harvous` on Fly. Connect Claude, ChatGPT and Cursor once each and ask for a note.
To undo it, remove the setting. New connections go through Clerk again, and ones made meanwhile keep
working for as long as their hour lasts.

### Not ready to turn on until

1. `create-auth-tables.sql` is applied with the "Database change" workflow, and `BETTER_AUTH_SECRET`
   (32 random bytes) is on Fly. Changing that secret later signs everyone out.
2. The server setting is on before an app built with `VITE_BETTER_AUTH=on` is released.
3. A passkey, the email button and the hand-over from Clerk have been tried with a real account on a
   real phone, in the installed app too.
4. The email limit has been raised. Cloudflare Email Sending allowed 200 a day when last checked
   (2026-11-22).

### Telling members

Members are told, not asked, 30 days before the move. Clerk's copy is deleted 30 days after it. Picked by
Derek, 2027-01-01. Nothing below goes out without Derek's go.

1. Publish the privacy policies that start on that day (harvous.com), and raise `LEGAL` in
   `src/utils/legal-versions.ts` with them.
2. Count first: `npx tsx server/scripts/sign-in-move-notice.ts --on=2027-03-01`, then the same with
   `--who=parents`. It says who has no confirmed address and whose mail bounces. Reach those another way.
   **The ones with no confirmed address would also be skipped by the move itself.**
3. Send both emails with `--out` and `--send`; the script's own notes have the steps. They go through
   Cloudflare, not the mailing list, so people who unsubscribed and teenagers get them too. It refuses a
   first send less than 30 days ahead. If the daily limit stops it, run it again the next day.
4. Build the app with `VITE_SIGN_IN_MOVES_ON=2027-03-01`. Until that day every signed-in member sees a note
   once, with their address in it. `sign-in-move` in the account's seen record says when they answered.

The words are in `server/auth/move-notice.ts` and `callouts/sign-in-move-callout.ts`. If Harvous 4 also
changes what we collect from children or who gets it, the parents' email is not enough: raise
`CHILD_NOTICE_VERSION` and use `child-notice-change-email.ts`.

### Before Clerk is closed

- Bring everyone across, not only those who came back. `importClerkPerson` is safe to repeat.
- **Turn off Clerk's webhook first.** `user.deleted` deletes that person's Harvous account, so
  removing users from Clerk with the webhook on would delete their notes.
- Copy profile pictures with `savePhoto`. Until someone changes theirs, `AuthUsers.image` still points
  at Clerk's servers.

## Checking against a real database

`church-roster-store.integration.test.ts` and `church-team-invite.integration.test.ts` run only when
`ROSTER_TEST_DATABASE_URL` names a local, disposable Postgres with the schema pushed.

`server/auth/__tests__/better-auth.integration.test.ts` does the same with `AUTH_TEST_DATABASE_URL`, and so do
`connect.integration.test.ts` and `people.integration.test.ts` beside it.
