# Leaving Clerk

Harvous is moving sign-in from Clerk to Better Auth, a piece at a time. Each piece is merged switched
off, so merging changes nothing for anyone using Harvous today.

| Piece | Setting | State |
|---|---|---|
| Church staff lists | `CHURCH_ROSTER=harvous` | Built, off |
| Sign-in, server side (Better Auth) | `BETTER_AUTH=on` | Built, off |
| Sign-in, the screens | not built | Next |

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

### Turning it on

1. Apply `server/db/manual/create-church-staff.sql` with the "Database change" workflow (check, then
   apply). Without the tables the setting is ignored and a warning is logged.
2. Confirm Fly has `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN`. Without them an invite
   fails with a message and is not saved.
3. Set `CHURCH_ROSTER=harvous` on Fly. Open one church's staff page and compare it with Clerk.

### Undoing it

Remove the setting. Clerk's copy is used again, without anything changed since it was turned on, and
churches approved in the meantime have no Clerk organization to return to. So undo in the first hours
or not at all.

### Left for later

- The "Register church" picker in admin still lists Clerk organizations.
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
still takes a Clerk token only.

A new account always starts with an emailed code. Sessions last a year and renew with use. Limits per
address are in `better-auth.ts`; per-IP limits are loose on purpose, because a church shares one IP.

### Not ready to turn on until

1. The sign-in, sign-up and account settings screens use it.
2. Child account management, the Connector's sign-in and live updates accept our session. They read
   Clerk tokens directly.
3. Admin checks and scripts that ask Clerk about a user (`@clerk/backend` in `server/`) ask our tables.
4. `create-auth-tables.sql` is applied with the "Database change" workflow, and `BETTER_AUTH_SECRET`
   (32 random bytes) is on Fly. Changing that secret later signs everyone out.
5. The email limit has been raised. Cloudflare Email Sending allowed 200 a day when last checked
   (2026-11-22).

### Before Clerk is closed

- Bring everyone across, not only those who came back. `importClerkPerson` is safe to repeat.
- **Turn off Clerk's webhook first.** `user.deleted` deletes that person's Harvous account, so
  removing users from Clerk with the webhook on would delete their notes.
- Copy profile pictures. `AuthUsers.image` still points at Clerk's servers.

## Checking against a real database

`church-roster-store.integration.test.ts` and `church-team-invite.integration.test.ts` run only when
`ROSTER_TEST_DATABASE_URL` names a local, disposable Postgres with the schema pushed.

`server/auth/__tests__/better-auth.integration.test.ts` does the same with `AUTH_TEST_DATABASE_URL`.
