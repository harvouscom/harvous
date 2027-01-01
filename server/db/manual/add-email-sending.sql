-- Adds to Emails what sending needs (server/utils/email-sender.ts).
-- Run it with the "Database change" workflow right after merging: until then Admin › Emails says
-- it isn't set up. Adds columns to one table. Changes nothing that exists.

ALTER TABLE "Emails" ADD COLUMN IF NOT EXISTS "sendAt" timestamp with time zone;
ALTER TABLE "Emails" ADD COLUMN IF NOT EXISTS "sending" jsonb;
ALTER TABLE "Emails" ADD COLUMN IF NOT EXISTS "opens" integer NOT NULL DEFAULT 0;
ALTER TABLE "Emails" ADD COLUMN IF NOT EXISTS "presses" integer NOT NULL DEFAULT 0;
ALTER TABLE "Emails" ADD COLUMN IF NOT EXISTS "away" integer;
ALTER TABLE "Emails" ADD COLUMN IF NOT EXISTS "cameBack" integer;
