# Harvous HQ

The private Slack app that runs Harvous and Here's My Church from one channel. It is Koati HQ's design, rebuilt as its own Cloudflare Worker (`cloudflare/hq/`) so it depends on neither app's server or database.

## What it does

| In the channel | From | What you can do there |
|---|---|---|
| Email | `derek@harvous.com`, `hey@heresmychurch.com` | Reply in the thread to answer by email. `note:` keeps a message in Slack. Mark done, waiting or open |
| Support tickets | Harvous, every 5 minutes | Reply by email, close, reopen, add a note |
| Church requests | Harvous, every 5 minutes | Approve, decline with a note, email them, email the setup link |
| Map edits and new churches | Here's My Church, every 30 minutes | Approve, reject |
| "Still waiting" | 8 AM Central | Counts of what has waited too long. Nothing when nothing has |

`/hq` opens a menu. It also takes `tickets`, `churches`, `map` (goes through the review queue one at a time), `mail`, `problems`, `numbers` and `find words`. `/email name@church.org`, or the **New email** shortcut, starts an email.

The app also emails `derek@harvous.com` about each church request. HQ hides that email from Slack, since it posts the request itself, unless it is about a second person from a church already waiting.

Something decided in an admin page instead is noticed on the next look, and its post is redrawn.

## How it works

- `worker.ts` is the doors: Slack's three addresses (each request's signature is checked), company mail from Email Routing, and the schedule.
- `room.ts` does the work, in one Durable Object. Its SQLite (`store.ts`) keeps the mail and which post belongs to what. The apps stay the record for everything else.
- `apps.ts` is every call to the two apps. They are the same admin APIs their admin pages use, so HQ can do nothing those pages can't.
- Only people whose Slack email is in `HQ_TEAM` can press, ask or send.
- HQ never writes to anybody by itself.
- With `MAIL_COPY_TO` set, every email is also forwarded there first. If Slack can't take an email it goes to `MAIL_FALLBACK_TO`. With neither, the sender is told it didn't arrive.

## Setting it up

1. Merge. The Worker deploys and answers 404 until it has its secrets.
2. In Harvous's Slack, create an app from `cloudflare/hq/slack-manifest.json` at api.slack.com/apps, install it, and invite it to the channel. Slack checks the events address when the app is saved, so set `SLACK_SIGNING_SECRET`, `SLACK_BOT_TOKEN` and `SLACK_CHANNEL` first if it complains, then press Retry.
3. Set the secrets named in `cloudflare/hq/wrangler.jsonc`, each with `npx wrangler secret put NAME --config cloudflare/hq/wrangler.jsonc`.
4. In Email Routing for harvous.com, send `derek@harvous.com` to the `harvous-hq` Worker. Keep `MAIL_COPY_TO` set until HQ has proven itself.
5. For `hey@heresmychurch.com`, whose mail is at Hover: forward it there to `hmc@harvous.com`, and route that address to the Worker too. Replies go out from `updates@mail.heresmychurch.com` with replies going to `hey@`, until heresmychurch.com itself is set up for Email Sending.

## Tests

`npx vitest run cloudflare/hq` runs the whole Worker against a stand-in Slack, Harvous and Here's My Church. `npx tsc -p cloudflare/hq` typechecks it.
