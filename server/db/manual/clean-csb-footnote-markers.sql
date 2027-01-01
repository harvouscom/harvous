-- Take the footnote numbers out of the CSB text already in Postgres.
--
-- The CSB was imported before the download script learned to drop footnote markers, so its
-- verses read "through him [4] who strengthens me" with no footnote to go with the number:
-- 7,491 markers in 6,322 verses. `server/data/bibles/CSB.json` is corrected in the same change
-- as this file, but that file only seeds an empty database (`seed-bible-verses.ts` inserts and
-- never updates), so the rows that are already here need this.
--
-- It does to each verse what `stripFootnoteMarkers` (src/utils/strip-footnote-markers.ts) does,
-- and was checked against it: run on a copy of the old rows, it leaves every CSB verse equal to
-- the corrected CSB.json. The app already shows clean text without it, because every place that
-- hands out verse text passes it through that function. What this adds is a database that is
-- clean for everything else: word search that finds "through him who strengthens me", and any
-- later reader of the table.
--
-- Only the text column of CSB rows changes. No row is added or removed, and no other
-- translation is touched. Running it twice changes nothing the second time. To undo it, the old
-- text is in git: CSB.json before this change.
--
-- This file is plain ASCII on purpose. The four curly quotes it needs are written as chr(...), so
-- the result does not depend on the encoding of the connection that runs it:
--   chr(8220) and chr(8216) open a quotation, chr(8221) and chr(8217) close one.
--
-- A marker is "[4]", "[12]" or the lettered "[4a]" that opens 1 Chronicles 15:4. A run is one
-- or more markers with the spaces around them. Each run becomes nothing where a space would be
-- wrong (start or end of the verse, after an opening bracket or quote, before closing
-- punctuation) and one space everywhere else.

SELECT 'REPORT CSB verses: ' || count(*) FROM "BibleVerses" WHERE "translationId" = 'CSB';
SELECT 'REPORT CSB verses with a footnote number, before: ' || count(*)
  FROM "BibleVerses" WHERE "translationId" = 'CSB' AND "text" ~ '[[][0-9]+[a-z]?[]]';

UPDATE "BibleVerses"
SET "text" =
  regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            "text",
            -- a run that opens the verse
            '^[[:space:]]*(?:[[][0-9]+[a-z]?[]][[:space:]]*)+', '', 'g'),
          -- a run that ends it
          '[[:space:]]*(?:[[][0-9]+[a-z]?[]][[:space:]]*)+$', '', 'g'),
        -- a run straight after an opening bracket or quote
        '(?<=[([{' || chr(8220) || chr(8216) || '])[[:space:]]*(?:[[][0-9]+[a-z]?[]][[:space:]]*)+', '', 'g'),
      -- a run straight before closing punctuation
      '[[:space:]]*(?:[[][0-9]+[a-z]?[]][[:space:]]*)+(?=[]),;:.!?}' || chr(8221) || chr(8217) || '])', '', 'g'),
    -- every other run stood between two words
    '[[:space:]]*(?:[[][0-9]+[a-z]?[]][[:space:]]*)+', ' ', 'g')
WHERE "translationId" = 'CSB' AND "text" ~ '[[][0-9]+[a-z]?[]]';

-- The bracket that opens the longer ending of Mark sat at the end of 16:8, after the note that
-- the earliest manuscripts stop there. It belongs at the start of 16:9; its partner closes 16:20.
UPDATE "BibleVerses"
SET "text" = left("text", length("text") - 2)
WHERE "translationId" = 'CSB' AND "book" = 'Mark' AND "chapter" = 16 AND "verse" = 8
  AND "text" LIKE '%.] [';

UPDATE "BibleVerses"
SET "text" = '[' || "text"
WHERE "translationId" = 'CSB' AND "book" = 'Mark' AND "chapter" = 16 AND "verse" = 9
  AND "text" NOT LIKE '[%';

SELECT 'REPORT CSB verses with a footnote number, after: ' || count(*)
  FROM "BibleVerses" WHERE "translationId" = 'CSB' AND "text" ~ '[[][0-9]+[a-z]?[]]';
SELECT 'REPORT CSB verses with a square bracket, after (3 expected): ' || count(*)
  FROM "BibleVerses" WHERE "translationId" = 'CSB' AND "text" LIKE '%[%'
