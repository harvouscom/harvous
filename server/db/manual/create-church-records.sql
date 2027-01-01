-- Harvous's own records about a church, on its page in the admin: notes, and invoices for one that
-- pays by invoice. Additive. Until it is applied, both read as "none yet" and saving one is refused.
-- Apply with the "Database change" workflow (Derek, 2027-01-01).

CREATE TABLE IF NOT EXISTS "ChurchAdminNotes" (
  "id" text PRIMARY KEY NOT NULL,
  "churchId" text NOT NULL,
  "body" text NOT NULL,
  "createdByUserId" text NOT NULL,
  "createdAt" timestamp with time zone NOT NULL
);
CREATE INDEX IF NOT EXISTS "ChurchAdminNotes_churchIdIndex" ON "ChurchAdminNotes" ("churchId");

CREATE TABLE IF NOT EXISTS "ChurchInvoices" (
  "id" text PRIMARY KEY NOT NULL,
  "churchId" text NOT NULL,
  "amountCents" integer NOT NULL,
  "reference" text,
  "sentAt" timestamp with time zone NOT NULL,
  "paidAt" timestamp with time zone,
  "coversUntil" timestamp with time zone,
  "createdByUserId" text NOT NULL,
  "createdAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone
);
CREATE INDEX IF NOT EXISTS "ChurchInvoices_churchIdIndex" ON "ChurchInvoices" ("churchId");
