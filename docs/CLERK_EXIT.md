# Leaving Clerk

Harvous is moving sign-in from Clerk to Better Auth, a piece at a time. Each piece is merged switched
off, so merging changes nothing for anyone using Harvous today.

| Piece | Setting | State |
|---|---|---|
| Church staff lists | `CHURCH_ROSTER=harvous` | Built, off |
| Sign-in (Better Auth) | not built | Next |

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

## Checking the store against a real database

`church-roster-store.integration.test.ts` and `church-team-invite.integration.test.ts` run only when
`ROSTER_TEST_DATABASE_URL` names a local, disposable Postgres with the schema pushed.
