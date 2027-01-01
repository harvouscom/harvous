# Church Org: Onboarding Runbook and Billing Follow-Ups

**Status as of v2.18.0 (August 4, 2026).** Church org is shipped and live on `main`,
gated at every entry point. Self-serve checkout is deliberately **not** wired — see
[Why billing isn't self-serve yet](#why-billing-isnt-self-serve-yet).

**V1 status (Sept 18, 2026):** see [CHURCH_V1_SCOPE.md](CHURCH_V1_SCOPE.md) for what V1 added
and left out. The invoice gap below is closed, and billing now requires `manage_billing`.

Companion docs: [BILLING_ARCHITECTURE.md](BILLING_ARCHITECTURE.md) (Polar, entitlements),
[CLERK_ARCHITECTURE.md](CLERK_ARCHITECTURE.md) (auth, organizations),
[future/PASTOR_FEATURES_ROADMAP.md](future/PASTOR_FEATURES_ROADMAP.md) (feature ladder).

---

## What shipped

| Area | State |
|---|---|
| Church registry | `Churches` table; admin-registered against a Clerk Organization, optionally linked to a Here's My Church directory record |
| Ministry channels | `Spaces` with `type='public'` + `orgId`. Staff author; congregants follow and read |
| Congregant receive | Browse + follow channels in My Church; "From your church" study feed on Home |
| Staff management | Church admins invite/remove their own staff; Clerk `organizationMembership.*` webhook reconciles membership rows |
| Role gating | Capabilities derived server-side from the Clerk org role — `publish`, `manage_staff`, `manage_billing`, `manage_templates`, `sermon_tools`, `manage_teaching_plan` |
| Org templates | `NoteTemplates.orgId` — church-provisioned starters (the sermon template rides these rails) |
| Teaching plan | `ChurchServices` — staff plan services (date, title, passage, series); congregants see the next one as "This Sunday" on Home and start a note from it. Seeing the plan needs `sermon_tools` (v2.19.0); changing it needs `manage_teaching_plan` (v2.21.0), so a teacher teaches from the plan without reshaping it. The staff read is never sponsorship-gated |
| Sponsorship | `churchIsSponsored()` — paid **or** inside a pilot window. Gates **writes only** |
| Billing | Product registry + checkout route + webhook branch exist; **Polar products are not created**, so checkout cannot complete. Billing status and checkout require `manage_billing` (admins), not just staff (Sept 2026) |

**Everything is gated.** A `Churches` row must be admin-registered; congregant surfaces
need `UserMetadata.connectedOrgId`; staff surfaces need Clerk org membership. A user with
no church sees no church UI at all.

---

## Why billing isn't self-serve yet

Onboarding a church is **necessarily manual**: the Clerk Organization is created by hand in
the Clerk dashboard, the church is registered by a Harvous admin, and a staff owner has to
be designated. Wiring Polar checkout would automate the one step in that flow that isn't the
bottleneck.

Clerk's Organizations allowance also caps self-serve independently — roughly **100 Monthly
Retained Organizations app-wide**, so churches can't be onboarded in volume regardless of
how payment works.

The billing code is complete and dormant. Turning it on is configuration, not development.

---

## Onboarding a church today

1. **Create the Clerk Organization** (Clerk dashboard). Staff and volunteers only —
   congregants are *never* Clerk org members. Hard cap of 20; pending invites count toward it.
2. **Define the custom roles** (Clerk dashboard, once per Clerk instance). Harvous ships
   gating for `org:pastor`, `org:coordinator`, and `org:teacher`, but Clerk is where the
   roles themselves exist — a role Harvous knows and Clerk does not is simply never
   reported, and `capabilitiesForChurchRole` degrades it to publish-only. Nothing breaks
   while a role is missing; it just cannot be assigned.
3. **Add the staff owner** to that org, and give them the `org:admin` role if they should
   manage the roster and billing. Custom role `org:pastor` unlocks the teaching plan and
   note templates; `org:coordinator` adds the church's own settings — timezone, default
   meeting day, and service times — because organizing the calendar sermons are scheduled
   into is that role's whole job; `org:teacher` unlocks seeing the plan and publishing, but
   not reshaping what the church teaches. None of the three gets roster or billing access.
4. **Register the church** at `/admin/churches`: link its Here's My Church record so name and
   location stay accurate, and give the email of the person who runs it (they need a Harvous
   account). Its staff list is created with them as admin. Since 2027-01-01 staff lists live in
   Harvous, so the Clerk steps above no longer apply (docs/CLERK_EXIT.md).
5. **Start the pilot** — "Start 30-day pilot" or "90 days". Without this the church is
   unsponsored and its staff cannot create anything.
6. **Create the first ministry channel.** Either the staff member does it from the My Church
   hub, or an admin does it via `POST /api/admin/churches/:churchId/spaces` with an explicit
   `ownerUserId` (validated against the Clerk roster — never the Harvous system user, so
   ownership never needs migrating later).
7. **The church invites its own staff** from the My Church hub. Acceptance reconciles
   automatically via the Clerk webhook; "Sync staff" in the hub is the fallback if a webhook
   is missed.
8. **Congregants connect themselves**: Settings → My Church → pick the church from the
   directory. That sets `connectedOrgId`. They then browse and follow channels in My Church,
   and followed channels feed Home.

---

## Turning billing on, when you want it

1. **Create two Polar products** in the same Polar organization as Plus and Connector:
   Church monthly (**$30**) and Church annual (**$216** — 40% off, the one discount
   offered to a church). Create them at these figures, not the $39/$390 this doc carried
   before v2.19 — nothing was ever sold at the old price, so there is no legacy row to keep.
2. **Set four env vars** (Netlify and local `.env`) — server ids and their `VITE_` twins:
   ```
   POLAR_CHURCH_PRODUCT_MONTHLY / POLAR_CHURCH_PRODUCT_ANNUAL
   VITE_POLAR_CHURCH_PRODUCT_MONTHLY / VITE_POLAR_CHURCH_PRODUCT_ANNUAL
   ```
3. **Verify**: as a staff member, `GET /api/church/billing?orgId=…` should return a populated
   `plans` array. Until then it returns `plans: []` and the hub shows "Contact Harvous to set
   up billing" — correct, gated behaviour, not an error.
4. **Confirm the webhook path** in Polar sandbox before going live: a church checkout carries
   `metadata.churchId`, and the webhook branch writes `Churches.billingPlan` from it. Church
   and personal money never cross — a staff member's church purchase must not mint them a
   personal Plus entitlement, and cancelling it must not revoke their own plan.

The prices live in [src/lib/billing-plans.ts](../src/lib/billing-plans.ts) as `key: 'church'`
rows with `listed: false`, so they never appear on the personal `/upgrade` page.

---

## A church that pays by invoice

At `/admin/churches`, **Mark paid (invoice)** sets `billingPlan` with `billingStatus='manual'`
(`POST /api/admin/churches/:churchId/billing`). The record then reads as paid, not as a pilot.
**Clear manual plan** undoes it. The route refuses a church that has a Polar subscription id,
because the webhook owns that row. Change a Polar-billed church in Polar.

Before this existed (until Sept 2026) the only workaround was extending the pilot window, which
left a paying church reading "pilot" forever.

---

## Watch: pilot expiry

**"New Hope Assembly of God"'s pilot ended on 2026-10-18** (extended from 2026-09-02). Extend it
before the next walk. When a pilot lapses (one policy, enforced in `church-entitlement.ts` and
`church-content.ts`):

- Staff **writes** are refused with `402 CHURCH_NOT_SPONSORED`: no new posts, channels, church
  shared spaces or staff invites.
- **Scheduled and approved posts hold.** They stay `scheduled` and are not published, and the
  five-minute tick skips them. Renewing the plan publishes them on the next tick.
- **New follows stop**, and so do **new church Review questions**. The ministry picker hides
  Follow rather than offering a button that 402s. A join link still connects people and tells
  them channels "aren't open to follow right now".
- **Everything already published stays readable**, and congregants keep their followed channels.
  Lapsing must never take a congregation's study away.
- The hub's plan row says this in one line ("Posts on hold · study stays readable"). In the
  pilot's last seven days it turns into a warning ("Posting pauses when it ends"). The admin
  list sorts lapsed and ending churches first.

Extend or end a pilot at `/admin/churches`. **Add 30 days** extends from the current end, or from today if the pilot has
already lapsed (it used to reset to today, which cut a running pilot short). `pilotUntil` is never shortened by a cancel: a
church that cancels keeps whatever remains of its window.

---

## Docs that contradicted shipped behaviour

**All handled as of Sept 18, 2026.** Each now carries a banner pointing at the current state
([CHURCH_V1_SCOPE.md](CHURCH_V1_SCOPE.md)), `future/README.md` was corrected, and the
marketing-agent skill already describes church org as live. Kept as the record of what was wrong:

- **[future/CHURCH_ORG_AND_CURRICULUM.md](future/CHURCH_ORG_AND_CURRICULUM.md)** — describes
  delivery via `InboxItems` with `sharingType='organization'` and the frozen `Members` table.
  Both are retired; delivery is broadcast spaces + `SpaceMemberships`. Also still quotes the
  old "3 shared spaces" limits, and a "Draft church tiers" line the reprice superseded.
- **[future/CHURCH_CONNECTION_SYSTEM.md](future/CHURCH_CONNECTION_SYSTEM.md)** — asserts
  "v0 is staff-only" and that congregant connect / "From your church" are dark. Both shipped.
- **[future/SHARING_AND_GROUPS_INFRASTRUCTURE.md](future/SHARING_AND_GROUPS_INFRASTRUCTURE.md)** —
  carries the full InboxItem org fan-out design with no banner saying it is historical.
- **[future/CLERK_ORGANIZATIONS_CHURCHES_CHECKLIST.md](future/CLERK_ORGANIZATIONS_CHURCHES_CHECKLIST.md)** —
  "one church per user" contradicts the locked multi-church model, and §8 still describes
  InboxItem delivery.
- **[future/README.md](future/README.md)** — says `Churches.billingPlan` and congregant connect
  are "Not yet" built.
- **`.claude/skills/marketing-agent/SKILL.md`** — "Never describe church org / curriculum as
  shipped." Now false, and it actively suppresses accurate marketing copy.

Fixed in v2.19.0 (kept here so the list reads as a changelog, not a standing debt):
`PASTOR_FEATURES_ROADMAP.md` (item 7 + the stale v0 lock), `MONETIZATION_AND_PRICING.md` §7
(the four-tier ladder is now explicitly marked superseded, and the price is current), and the
church design gallery (`sceneRegistry.ts` speculative flags and the "Not built" phase labels).

---

## Deliberately deferred

- **`ChurchConnectionRequests`** — a church-approves-the-congregant flow. Today connection is
  self-select via the Here's My Church directory, which is sufficient for concierge pilots.
- **Aggregate engagement analytics** — deliberately last. "Review is never shared" is the
  privacy line: churches see adoption counts, never note content.
- **Unlimited staff add-on** — needs Clerk's Enhanced B2B plan (~$100/mo app-wide) to exceed
  20 org members. `sync-staff` refuses rosters over the cap rather than truncating.
