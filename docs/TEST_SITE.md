# The private Harvous 4 test site

`next.harvous.com` runs Harvous 4 as it is built, for a few chosen people. Live Harvous stays as it is
until each piece is switched on there on purpose.

## How it stays apart

| | Live | Test site |
|---|---|---|
| Pages | Worker `harvous-app` | Worker `harvous-test-site` (`wrangler.test-site.jsonc`) |
| API | Fly `harvous` | Fly `harvous-test-site` (`fly.test-site.toml`) |
| Database | PlanetScale `harvous` | PlanetScale `harvous-test` |
| Files | R2 `harvous-*` | R2 `harvous-test-*` |
| Sign-in | Clerk | Harvous's own ([CLERK_EXIT.md](CLERK_EXIT.md)) |
| Payments | Polar | none, or Polar's sandbox |

`server/test-site.ts` refuses to start if the database is the live one, if a live key is present, or if
the door isn't set up. Email goes only to people who have come through the door, plus codes someone asks
for themselves, because the copied groups have real members in them.

## The door

Cloudflare Access stands in front of every page: an email, a code, then in for a month. Its list of
addresses is the list of testers. The Worker and the API each check Access's signature as well
(`shared/test-site-door.ts`), because `workers.dev` and `fly.dev` addresses go around Access. Without
`ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` nothing opens.

It is separate from signing in to Harvous, so that a first visit, a shared page and signing in can all be
tested signed out.

## What testers see

Their own notes, groups and churches, copied from live (Derek, 2027-01-01). `scripts/test-site-copy/rules.ts`
lists every table as copied or left behind; a test fails when a new table is in neither. Other members'
notes are never copied, nor anything about a child. Nothing flows back to live.

To add a tester: add the address in Access and to the `TEST_SITE_PEOPLE` secret, then run "Copy testers to
the test site". It adds what is missing and leaves everything already there alone. It uses the address
on their Harvous account.

Not copied, so expect gaps: files in Resources, and church staff other than whoever started the church.

## One codebase

Harvous 4 screens are merged to `main` behind a build setting that is off, as the sign-in was, and the
test site is a build of `main` with it on. There is no long-lived branch to fall behind. A live build has
none of the code.

Database changes for Harvous 4 only add. The test site gets them from the schema on each deploy; live
gets them with "Database change" when a piece is released.

## Setting it up

1. PlanetScale: database `harvous-test`, us-east-1, one PS-5 server.
2. Cloudflare: R2 buckets `harvous-test-note-attachments`, `harvous-test-library-files` and
   `harvous-test-user-exports`, with an R2 token that reaches only those.
3. Cloudflare Zero Trust, free plan: one-time PIN sign-in, and a self-hosted application for
   `next.harvous.com` with a one month session and a policy allowing the testers' addresses.
4. Fly: app `harvous-test-site`, and a deploy token for that app only.
5. GitHub secrets `TEST_SITE_DATABASE_URL` (the direct address, port 5432), `TEST_SITE_FLY_API_TOKEN`, `TEST_SITE_R2_TOKEN`,
   `TEST_SITE_EMAIL_TOKEN` (Cloudflare, "Email Sending: Edit") and `TEST_SITE_PEOPLE`; variables
   `TEST_SITE_ACCESS_TEAM_DOMAIN` and `TEST_SITE_ACCESS_AUD`. The deploy makes every other setting from
   these and gives them to Fly (`scripts/test-site-settings.mjs`). To test the admin, set
   `HARVOUS_ADMIN_USER_IDS` on the Fly app.
6. Run "Deploy the Harvous 4 test site", then "Copy testers to the test site". The deploy ends by
   checking that no address opens without a pass.

Check on a real phone, installed to the Home Screen: coming in through the door, and coming back after
the month is up (revoke the session in Access to see it).

## The Harvous 4 screens

They live in `spa/src/pages/harvous4/` on `main`, behind `HARVOUS_4` (`src/lib/harvous-4.ts`). It is set when
the app is built with `VITE_HARVOUS_4=on`, which only `scripts/build-test-site.mjs` does, so a live build has
none of their code. To see them locally: `VITE_HARVOUS_4=on npm run dev:all`.

The font is set once, as `--h4-font` in `harvous-4.css`.
