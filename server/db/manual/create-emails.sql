-- Creates Emails, what the admin writes to the email list (server/routes/admin-emails.ts).
-- Run it with the "Database change" workflow right after merging.
-- Adds one empty table. Touches nothing that exists.

CREATE TABLE IF NOT EXISTS "Emails" (
  "id" text PRIMARY KEY NOT NULL,
  "status" text NOT NULL DEFAULT 'draft',
  "subject" text NOT NULL DEFAULT '',
  "preview" text NOT NULL DEFAULT '',
  "picture" text NOT NULL,
  "body" jsonb NOT NULL,
  "delivery" jsonb NOT NULL,
  "version" integer NOT NULL DEFAULT 1,
  "sentAt" timestamp with time zone,
  "sentTo" integer,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL
);

CREATE INDEX IF NOT EXISTS "Emails_updatedAtIndex" ON "Emails" ("updatedAt");

ALTER TABLE "Emails" ENABLE ROW LEVEL SECURITY;
