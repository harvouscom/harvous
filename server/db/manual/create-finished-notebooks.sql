-- Notebooks a person has finished (Harvous 4), so they stay finished on every device.
-- Additive: one new, empty table that nothing in the live app reads yet.
-- Apply with the "Database change" workflow before merging the code that uses it.

CREATE TABLE IF NOT EXISTS "FinishedNotebooks" (
  "userId" text NOT NULL,
  "notebookId" text NOT NULL,
  "finishedAt" timestamp with time zone NOT NULL,
  CONSTRAINT "FinishedNotebooks_userId_notebookId_pk" PRIMARY KEY ("userId", "notebookId")
);

ALTER TABLE "FinishedNotebooks" ENABLE ROW LEVEL SECURITY;
