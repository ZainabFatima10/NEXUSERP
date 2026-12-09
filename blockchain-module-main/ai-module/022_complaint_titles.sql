-- 022: short ticket titles for complaint lists.
-- Ticket lists show the category, this title and the severity instead of the
-- customer's full message. New tickets get an AI-written title (or one built
-- from subtype + area when the AI is unavailable). Existing tickets get the
-- built one here. Idempotent: only fills titles that are still empty.

ALTER TABLE complaints ADD COLUMN IF NOT EXISTS title VARCHAR(120);

UPDATE complaints
SET title = LEFT(
      UPPER(LEFT(TRIM(subtype), 1)) || REPLACE(SUBSTRING(TRIM(subtype) FROM 2), '/', ' or ')
      || COALESCE(' in ' || NULLIF(TRIM(area), ''), ''),
      120)
WHERE title IS NULL;
