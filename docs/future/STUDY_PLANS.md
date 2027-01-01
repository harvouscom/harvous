# Study plans

**Status: built (Aug 2026).** This doc describes what exists. It was written because the
feature had shipped across five files and appeared in no document at all — the gap that
`CHURCH_SPACE_PLANS_AND_SERVICE_TIMES.md` and `CHURCH_STUDY_MATERIAL_LINKING.md` each
assumed the other covered.

**Sept 2026 additions (church V1):** a *church-plan* series can now be published into a
ministry channel (`POST /api/church/series/publish-thread` — the pastor picks the channel on
first publish; one channel per series, never a second pointer), and a channel's study plan can
be **copied** into a follower's Home or a group they lead
(`POST /api/church/channels/:spaceId/threads/:threadId/copy`, `server/utils/study-plan-copy.ts`)
— sequence order kept, one copy per person per plan. See [../CHURCH_V1_SCOPE.md](../CHURCH_V1_SCOPE.md).

A **study plan** is a sequence of steps a room walks together: week one, week two, week
three. It is the thing a church hands its congregation when a series is more than one
sermon.

**Not the same object as a room's plan, and the words now nearly collide.** Since Sept 2026 a
room's planner calls each of its entries a *study* (see
[SPACES_PLANNER_AND_GATHERINGS.md](./SPACES_PLANNER_AND_GATHERINGS.md)), and a new one can
declare a run length on create. That produces `ChurchServices` rows — the plan of what the room
will study, week by week. A **study plan** in this document is the `Threads` row with
`mode='sequence'` that a *series* is published into, which is what members actually walk. The
bridge between them is unchanged: group a run of plan rows under a `ChurchSeries`, then publish
the series.

---

## What it is made of

A study plan is not a new entity. It is a `Threads` row with `mode='sequence'`
(`schema.ts`), whose `sequenceNoteIds` orders the steps, and whose steps are ordinary
notes. Everything below is about how such a Thread gets built, delivered, and read.

| Concept | Row |
|---|---|
| The plan | `Threads` with `mode='sequence'` |
| Its order | `Threads.sequenceNoteIds` |
| A step | a `Notes` row, joined via `NoteThreads` |
| The series it came from | `ChurchSeries`, pointing back via `publishedThreadId` |
| Which week a step teaches | `ChurchServicePublishedNotes` |
| Who has walked how far | `ThreadProgress` |

---

## How one is made

`publishSeriesAsStudyPlan` (`server/utils/church-series-publish.ts`) turns a **series**
into a study plan. A series is a run of plan rows — eight weeks of Romans — and publishing
it mints one step note per week, in plan order, seeded with that week's passage.

Three properties worth knowing before touching it:

- **It never mints a second Thread.** `ChurchSeries.publishedThreadId` is the record that
  a series already published, and republishing appends the weeks that are missing rather
  than starting again.
- **A step claims its week.** Each published step writes a `ChurchServicePublishedNotes`
  row, and `publishedWeekIdsInThread` reads exactly those rows to decide what a republish
  should skip. That table has a second writer — see "Attached material" below — and the
  two are deliberately kept off each other's rows.
- **It pins only into a vacancy**, so publishing can never demote whatever Thread the room
  already had pinned.

---

## Where one can live

Originally shared spaces only. Ministry channels — the `type='public'` broadcast rooms
that are the documented delivery mechanism — refused sequences outright under
`CHANNELS_READ_ONLY_PILOT`.

**That flag is gone (Aug 2026).** A channel can now carry a study plan, which is what
makes the feature reach a congregation at all. Followers stay read-only **by
construction** rather than by the flag: `canAuthorInSpace` (`server/utils/space-access.ts`)
already restricts authoring in a `public` space to leader-or-owner, and a congregant who
follows a channel holds `member`.

---

## A class with a lesson a week (Jan 2027)

A plan published from a group's own dated series follows the calendar. `server/utils/class-lessons.ts`
reads each step's date back through `ChurchServicePublishedNotes`; the client decides which lesson is
current (`spa/src/lib/class-lessons.ts`), because that depends on the viewer's own day.

- The current lesson is the next one, today included, then the last one once the class is over. The
  leader's stored marker is ignored while any step has a date. To skip a week, move the dates in the planner.
- A past lesson the viewer has not opened says "Not opened yet", to them only.
- Coming up opens the lesson. Taking notes is its own row.
- A plan with no dates, a ministry channel, and a copied plan behave as before.

---

## Attached material

Separately from *being* a study plan, published material can say which service or series
it accompanies — the inversion designed in
[CHURCH_STUDY_MATERIAL_LINKING.md](./CHURCH_STUDY_MATERIAL_LINKING.md): **material claims
the service; the service does not point at a room.**

- Staff attach in the channel ("Published for"), at either grain — a week
  (`ChurchServicePublishedNotes`) or a whole run (`ChurchSeriesPublishedNotes`).
- Congregants read it as a list under "This Sunday", never one button: several ministries
  can legitimately speak to the same Sunday.
- Every claim is re-resolved on read — still present, still a live ministry channel in
  this org — so a converted or deleted room drops its rows rather than surfacing a dead
  link.

`server/utils/church-published-material.ts` owns both directions.

---

## What a member sees

`listGroupStudyThreadsForSpace` shows members only the **pinned** Thread, which is correct
for a channel: a broadcast room hands out the current study, not a library of past ones.

`ThreadProgress` records which steps a person has opened.

> **Corrected Sep 2026.** This section used to say "there is no completion state — no
> `completedAt`, for a person or a cohort" and that "a member cannot see their own progress
> summarised", directly contradicting the *Completion* section below it in the same file.
> Both statements were true when written and neither is now. What follows is what exists.

- **Opened is not finished, and both are recorded.** `openedNoteIds` is written when a step
  is opened; `completedAt` only when the member says so. See *Completion* below for why
  neither may be derived from the other.
- **The leader reads an aggregate; the member reads themselves.** `readTogetherPulse` is
  resolved only for owner/leader, so a member's payload never carries the room's numbers at
  all. Their own row comes back to them beside it as `viewerCompletedAt` and
  `viewerOpenedNoteIds` (`GET /api/threads/:threadId/notes`), narrowed server-side to the
  steps still in the plan so the count and `sequence.total` agree.
  **"Review is never shared" is untouched by this**: it guards a person's study from *other
  people*, and reading it back to the person it belongs to was never what it was for.
- **Where it renders.** `PrototypeThreadPlanProgress` — one component, on the space hub's
  drilldown and in the Library panel's Thread view, which is the only surface a *personal*
  reading plan is ever drawn on.

Progress rows are deleted with their Thread and with an expired space
(`shared-space-lifecycle.ts`). They outlived both cleanup paths until Aug 2026.

---

## The public preview

A published plan can be shared as a public page: `/shared/thread/:shareToken` →
`GET /api/shared/thread-plan/:shareToken`.

**It is the one crack in `SHARED_THREAD_NOT_PUBLIC`,** and the gate is narrow on purpose.
An ordinary shared-space Thread can never be public, because its steps are notes members
wrote and a public URL would expose their titles without consent. A published plan is the
opposite: every step is church-authored material written to be handed out. The endpoint
therefore asks the database *"did a series publish this Thread"* rather than trusting any
request field.

What the page shows: each week's title and passage, **read from the church's plan rows**
rather than from the step notes — so a member renaming a step edits the room's copy, not
the public page. A join link appears only when the room already has a live invite; the
page never mints one.

---

## Completion — server Aug 2026, member's client Sep 2026

`POST /api/threads/:threadId/complete` (the member) and `POST /api/threads/:threadId/close`
(the leader). A contract suite — `server/routes/__tests__/study-plan-completion.test.ts` —
asserts the property the whole design rests on: **each route touches only its own column.**

> **The two halves did not ship together.** `/close` was wired to the drilldown menu in
> August; `/complete` shipped with **no client at all** and `viewerCompletedAt` was fetched,
> parsed by `useThreadNotes`, and rendered nowhere. So for a month a leader could close a run
> and nobody could say they had finished one — and because `GET /api/threads/reading-plans`
> drops completed plans, a personal reading plan could never leave Home either. The member's
> control landed Sep 2026 (`useCompleteThreadPlan`, named a month earlier by
> `useCloseThreadRun`'s own docblock, which pointed at a hook that did not exist).
>
> A client-side contract now holds the line the server contract holds:
> `spa/src/pages/prototype/__tests__/thread-plan-completion-contract.test.ts` asserts the
> progress row receives no role at all — a component that never learns whether you manage the
> Thread cannot be quietly gated on it — and that it never consults `closedAt`.


**Two completions, and they are different facts.** A person finishing their own walk through
a plan, and a leader closing the run for the room. Both exist; **neither writes the other.**

| | Who says it | Where it lives | What it means |
|---|---|---|---|
| **Individual** | the member, explicitly | `ThreadProgress.completedAt` | "I finished this" |
| **Cohort** | the room's leader | the plan Thread itself | "we're done with this study" |

Why both, and why separate:

- **Explicit, not derived.** Completion is a claim the member makes, not something inferred
  from having opened every step. `ThreadProgress` records *opened* and its docblock is careful
  not to conflate that with read; deriving completion would quietly undo that care.
- **A leader closing the run must not mark anyone complete.** Someone who fell behind did not
  finish just because the room moved on, and recording that they did would be the app telling
  them something untrue about their own study.
- **A member finishing must not close the run.** Obvious in the other direction, and the reason
  these cannot share a column.
- **"Review is never shared" is unchanged.** A member may see **their own** completion; the
  leader sees the same aggregate shape they see today. Individual completion is never exposed
  per-person to staff — that is the existing rule, and this adds no exception to it.

Still open: whether a closed run hides the plan from the room or only labels it. Labelling is
the smaller move and the one to start from.

## Personal reading plans — built Aug 2026

A personal plan is a `Threads` row with `mode='sequence'` and no `spaceId`. The server always
built them; nothing rendered them, because `useThreadNotes` was gated on a `spaceId` **the
endpoint never took** — it resolves the space itself from the Thread, so the gate guarded
nothing and cost the whole feature.

**Both surfaces.** The plan lives in the Threads list like any other thread, *and* Home
surfaces only the current step (`GET /api/threads/reading-plans` → `PrototypeHomeReadingPlan`).
The split matters — the list is where you find it, Home is where you continue it, and Home
showing the whole plan would make it a second reading list rather than an appointment. Same
division "This Sunday" draws. A completed plan drops off Home; it is not something to continue.

## Known gaps

- ~~Space plans do not reach Home~~ — **built Aug 2026** (P3). The church card plus one card per
  joined ministry with a plan, one service each, bounded to the coming week.
