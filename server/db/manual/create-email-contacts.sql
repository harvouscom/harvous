-- Creates EmailContacts, the Harvous email list (server/utils/email-contacts.ts).
-- Run it with the "Database change" workflow right after merging.
-- Adds one empty table. Touches nothing that exists.

CREATE TABLE IF NOT EXISTS "EmailContacts" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "userId" text,
  "firstName" text,
  "lastName" text,
  "status" text NOT NULL,
  "statusChangedAt" timestamp with time zone NOT NULL,
  "emailVerified" boolean,
  "source" text NOT NULL,
  "signupAttribution" jsonb,
  "tags" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "audienceful" jsonb,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "EmailContacts_email_unique" ON "EmailContacts" ("email");
CREATE UNIQUE INDEX IF NOT EXISTS "EmailContacts_userId_unique" ON "EmailContacts" ("userId");

ALTER TABLE "EmailContacts" ENABLE ROW LEVEL SECURITY;
