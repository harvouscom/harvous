-- Harvous's own church staff lists (ChurchStaff*), so staff no longer have to live in Clerk.
-- Additive, and unused until CHURCH_ROSTER=harvous is set on Fly.
-- Apply with the "Database change" workflow before turning that on.

CREATE TABLE IF NOT EXISTS "ChurchStaffRosters" (
  "orgId" text PRIMARY KEY NOT NULL,
  "source" text NOT NULL,
  "createdAt" timestamp with time zone NOT NULL
);

CREATE TABLE IF NOT EXISTS "ChurchStaff" (
  "id" text PRIMARY KEY NOT NULL,
  "orgId" text NOT NULL,
  "userId" text NOT NULL,
  "role" text DEFAULT 'org:member' NOT NULL,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS "ChurchStaff_org_user_unique" ON "ChurchStaff" ("orgId", "userId");
CREATE INDEX IF NOT EXISTS "ChurchStaff_userIdIndex" ON "ChurchStaff" ("userId");

CREATE TABLE IF NOT EXISTS "ChurchStaffInvites" (
  "id" text PRIMARY KEY NOT NULL,
  "orgId" text NOT NULL,
  "email" text NOT NULL,
  "role" text DEFAULT 'org:member' NOT NULL,
  "tokenHash" text,
  "invitedByUserId" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "acceptedByUserId" text,
  "expiresAt" timestamp with time zone NOT NULL,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS "ChurchStaffInvites_tokenHash_unique" ON "ChurchStaffInvites" ("tokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "ChurchStaffInvites_org_email_pending_unique"
  ON "ChurchStaffInvites" ("orgId", "email") WHERE "status" = 'pending';
