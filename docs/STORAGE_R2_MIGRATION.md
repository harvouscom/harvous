# Phase C: Supabase Storage → Cloudflare R2

**Status: done. Live on R2 since 2026-12-26; Supabase closed 2026-12-31 and its code removed.** Kept as a record: the copy and rewrite code, its workflow and the Supabase half of `object-storage.ts` no longer exist. All 5,004 files were copied. The
`note-attachments` bucket turned out never to have been created in Supabase, so there were no images
to copy and no saved addresses to rewrite. Drafted 2026-08-27. Part of [INFRA_ENDGAME.md](INFRA_ENDGAME.md).
Prerequisite: [Phase A](CLOUDFLARE_MIGRATION.md) complete — public attachment
URLs move behind `app.harvous.com`, which requires the Worker.

Moves the three Supabase Storage buckets to R2. Two are easy (private,
server-mediated). One is the hardest data problem in the whole endgame:
`note-attachments` URLs are **baked into saved note HTML**.

---

## Bucket inventory (verified 2026-08-27)

| Bucket | Access | Server helper | The catch |
|---|---|---|---|
| `note-attachments` | public | `server/utils/note-inline-image-upload.ts` (`NOTE_ATTACHMENTS_BUCKET`) | absolute `{SUPABASE_URL}/storage/v1/object/public/note-attachments/...` URLs embedded in stored note content |
| `library-files` | private, signed URLs | `server/utils/library-file-upload.ts` (`LIBRARY_FILES_BUCKET`) | none — clients only ever see short-lived signed URLs the server mints |
| `user-exports` | private | `server/utils/user-export-backup-store.ts` (`USER_EXPORTS_BUCKET`); keys `<userId>/<date>.<ext>` | none — never served to users; written by the nightly backup (`/api/admin/backup-exports` via `backup-user-exports.yml`) |

Bucket/policy SQL lives in `supabase/storage-note-attachments.sql` and
`supabase/storage-library-files.sql` — R2 has no RLS; the equivalent is "private
bucket + server-only credentials", which is what the private buckets already
assume in practice (the helpers use the service client).

## How it works

| Piece | Where |
|---|---|
| Which store to use, and the rules while there are two | `server/utils/object-storage.ts` |
| R2 requests (S3 API, signed with `aws4fetch`) | `server/utils/r2-client.ts` |
| Public images at `app.harvous.com/attachments/<key>` | `serveAttachment` in `cloudflare/worker.ts` |
| Old image address to new | `src/utils/note-attachment-url.ts` |
| Copy, and rewrite of saved addresses | `server/utils/storage-migration.ts`, run from the "Storage migration to R2" GitHub workflow |

Setting `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` on Fly is the switch.
After it, files are written to, read from and deleted in R2 only (since 2026-12-31; until then Supabase
was read and deleted from too).

Buckets are `harvous-note-attachments`, `harvous-library-files` and `harvous-user-exports`: the
Cloudflare account is shared with other projects. All three are private. Images are public only
through the Worker.

### Decisions

- **`updatedAt` is not bumped by the rewrite.** It is the sort key of everyone's notes and the sync
  watermark, and nobody edited anything. The cost is that a device keeps an old address in its offline
  copy until it next loads the note, which matters only once Supabase is closed.
- **Version numbers do not change**, and the current version's content is rewritten with the note's,
  so a device holding the old copy saves without a 409. If it saves an old address back, running the
  rewrite again fixes it.
- **Every text and JSON column is searched**, not a list of the ones known to hold note HTML.
- **Locked notes** are ciphertext, so the server cannot rewrite them. The browser does it on decrypt.
  That mapping has to outlive the migration.

## Runbook

1. Create the three buckets (location hint: Eastern North America) and an R2 API token with Object
   Read & Write on those three only.
2. On `harvous-library-files`, set a CORS rule: origins `https://app.harvous.com` and
   `https://new.harvous.com`, methods GET and HEAD, header `range`, exposing `content-range`,
   `content-length` and `accept-ranges`. The PDF and text previews fetch the signed URL from the page.
3. Bind the image bucket to the Worker, at the top level **and** in `env.staging` (environments do
   not inherit bindings), and deploy. Not before step 1: a deploy naming a missing bucket fails.
   `"r2_buckets": [{ "binding": "ATTACHMENTS", "bucket_name": "harvous-note-attachments" }]`
4. Set the three secrets on Fly. New uploads now go to R2. Check: paste an image into a note, open it
   signed out through a shared link, upload and open a PDF in Resources.
5. Run the workflow: `copy` without apply, then with it, until `remaining` is 0 for all three.
6. Run it again with `rewrite`, without apply, read the table and row counts, then with it.
7. **Changed 2026-12-31.** Supabase Storage went read-only with its database on 2026-12-28, so nothing
   there can have changed since the last report (5,004 files, all in R2, no old addresses in notes). A
   second `copy` and `rewrite` is not needed. `object-storage.ts` uses only R2 now, because a delete that
   also had to reach Supabase failed the nightly backup.
8. When Supabase is closed, delete the Supabase half of `object-storage.ts`, the workflow, its endpoint and `storage-migration.ts`. Keep
   `note-attachment-url.ts` for locked notes.

Rollback, up to step 8: before step 6, unset the three secrets, and files uploaded to R2 since the
switch stay readable only as images. After step 6, keep the Worker binding in place as well, since
saved notes now point at it.
