# Harvous HQ

The private Slack app that runs Harvous and Here's My Church, each from its own channel: `#hq` and `#hmc`. It is Koati HQ's design, rebuilt as its own Cloudflare Worker (`cloudflare/hq/`) so it depends on neither app's server or database.

## What it does

| In `#hq`, or `#hmc` for Here's My Church | From | What you can do there |
|---|---|---|
| Email | `derek@harvous.com`, `hey@heresmychurch.com` | Reply in the thread to answer by email. `note:` keeps a message in Slack. Mark done, waiting or open |
| Support tickets | Harvous, at once | Reply by email, close, reopen, add a note |
| Church requests | Harvous, at once | Approve, decline with a note, email them, email the setup link |
| Map edits and new churches | Here's My Church, every 30 minutes | Approve, correct first, reject, undo, check their website, compare duplicates |
| "Still waiting" | 8 AM Central | Counts of what has waited too long. Nothing when nothing has |

`/hq` opens a menu. It also takes `tickets`, `churches`, `map` (goes through the review queue one at a time), `mail`, `problems`, `numbers` and `find words`. In `#hmc`, `/hq` opens the map's own menu and `/hq` with a church's name looks it up.

### Reviewing the map

Everything the review page does, and some it doesn't:

- **Find:** `/hq map grace austin` from anywhere, or `/hq grace austin` in `#hmc`. A church's details show every field, its history and its page.
- **Edit:** any church on the map. Only what changed is sent, and a church that somebody else changed meanwhile isn't overwritten.
- **Add:** `/hq map add`. It asks first when a church like it is already there.
- **Correct first:** "Edit first" on an edit, or "Fix first" on a new church, changes the words before they are approved.
- **Take off and put back:** with a reason. `/hq map hidden` lists what is off the map.
- **Undo:** on what was approved, and on each change made from Slack, which is posted in `#hmc` with who made it.

`/email name@church.org`, or the **New email** shortcut, starts an email.

The app also emails `derek@harvous.com` about each church request. HQ hides that email from Slack, since it posts the request itself, unless it is about a second person from a church already waiting.

Slack and the admin keep each other current:

- **Changed in Harvous** (a new ticket or request, or one handled in the admin): the API tells the Worker at `/harvous/changed`, signed with `HARVOUS_ADMIN_SECRET`, and it reads the list again and redraws the post. `HQ_ORIGIN` in `fly.toml` says where the Worker is. It still looks every 5 minutes, for anything that missed.
- **Handled in Slack:** the press goes through the admin API, which nudges every open admin page over live updates (the `admin` topic, `src/hooks/useAdminLive.ts`). A page waits while somebody is typing in it or has a question open.
- Both say only what kind of thing changed (`server/utils/admin-changed.ts`). Changes to Here's My Church's map are still noticed on the next look.

## How it works

- `worker.ts` is the doors: Slack's three addresses (each request's signature is checked), company mail from Email Routing, and the schedule.
- `review.ts` is reviewing the map, and `mapposts.ts` how it looks. Its forms answer Slack at once and fill in when the map has.
- `room.ts` does the rest of the work, in one Durable Object. Its SQLite (`store.ts`) keeps the mail and which post belongs to what. The apps stay the record for everything else.
- `apps.ts` is every call to the two apps. Harvous's are the admin APIs its admin pages use. Here's My Church's go through a private entrypoint of its API Worker (`HqReview`), which only this Cloudflare account's Workers can reach, so there is no key to keep. That entrypoint must be deployed before an HQ that uses it.
- Only people whose Slack email is in `HQ_TEAM` can press, ask or send.
- HQ never writes to anybody by itself.
- With `MAIL_COPY_TO` set, every email is also forwarded there first. If Slack can't take an email it goes to `MAIL_FALLBACK_TO`. With neither, the sender is told it didn't arrive.

## Setting it up

1. Merge. The Worker deploys and answers 404 until it has its secrets.
2. In Harvous's Slack, create an app from `cloudflare/hq/slack-manifest.json` at api.slack.com/apps, install it, and invite it to the channel. Slack checks the events address when the app is saved, so set `SLACK_SIGNING_SECRET`, `SLACK_BOT_TOKEN` and `SLACK_CHANNEL` first if it complains, then press Retry.
3. For a channel of its own, put the channel's id in `HMC_CHANNEL` in `cloudflare/hq/wrangler.jsonc` and invite HQ there. Without it, the map goes to the main channel.
4. Set the secrets named in `cloudflare/hq/wrangler.jsonc`, each with `npx wrangler secret put NAME --config cloudflare/hq/wrangler.jsonc`.
5. In Email Routing for harvous.com, send `derek@harvous.com` to the `harvous-hq` Worker. Keep `MAIL_COPY_TO` set until HQ has proven itself.
6. For `hey@heresmychurch.com`, whose mail is at Hover: forward it there to `hmc@harvous.com`, and route that address to the Worker too. Replies go out from `updates@mail.heresmychurch.com` with replies going to `hey@`, until heresmychurch.com itself is set up for Email Sending.

## Tests

`npx vitest run cloudflare/hq` runs the whole Worker against a stand-in Slack, Harvous and Here's My Church. `npx tsc -p cloudflare/hq` typechecks it.
