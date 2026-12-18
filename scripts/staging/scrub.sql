-- Scrubs a restored copy of the live database for staging. Run by
-- scripts/staging/refresh.sh inside the same transaction as the restore, so
-- unscrubbed data is never committed: if any step or check below fails,
-- the whole refresh is rolled back.
--
-- Needs the psql variable pw_hash: the bcrypt hash of the staging password
-- every user gets.
--
-- What it does (docs/STAGING.md):
--   * People: users become "<role> <n>" with <role><n>@staging.invalid and
--     the staging password; people records likewise; phone fields are
--     emptied. Their old names and emails are replaced wherever they appear
--     in text (owners, audit summaries, retro cards, notes, JSON), and so are
--     first or last names written on their own (as capitalised). Any other
--     email address becomes someone@staging.invalid, and phone numbers in
--     text become [phone]. ".invalid" addresses can never receive mail.
--   * Credentials: integrations are turned off and their secrets removed;
--     calendar feed tokens, Microsoft sign-in ids, sign-in lockouts and retro
--     links are reset.
--   * Files: uploaded evidence and generated reports are replaced by a short
--     text placeholder: they can hold anything, including signatures.
-- Then it checks that no old name, outside email address or phone number is
-- left, and fails (rolling everything back) if one is.

-- The restore's SQL turns notices off; the check at the end reports with one.
SET client_min_messages = notice;

-- New names for users: their role's label and a number, per role.
CREATE TEMP TABLE scrub_user ON COMMIT DROP AS
SELECT u.id, u.name AS old_name, lower(u.email) AS old_email,
       CASE u.role::text
         WHEN 'ADMIN' THEN 'Super Admin' WHEN 'TPM' THEN 'Admin' WHEN 'PROGRAM_MANAGER' THEN 'Management'
         WHEN 'CLIENT' THEN 'Client' WHEN 'PM' THEN 'PM' WHEN 'LIMITED' THEN 'Guest'
         WHEN 'TEAM_MEMBER' THEN 'Team member' ELSE initcap(u.role::text) END AS label,
       row_number() OVER (PARTITION BY u.role ORDER BY u."createdAt", u.id) AS n
FROM public."User" u;
ALTER TABLE scrub_user ADD COLUMN new_name text, ADD COLUMN new_email text;
UPDATE scrub_user SET new_name = label || ' ' || n,
                      new_email = lower(replace(label, ' ', '')) || n || '@staging.invalid';

-- People records: a linked user's new name and email, else "Person <n>".
CREATE TEMP TABLE scrub_person ON COMMIT DROP AS
SELECT p.id, p.name AS old_name, lower(p.email) AS old_email,
       coalesce(u.new_name, 'Person ' || row_number() OVER (ORDER BY p."createdAt", p.id)) AS new_name,
       CASE WHEN p.email IS NULL THEN NULL
            ELSE coalesce(u.new_email, 'person' || row_number() OVER (ORDER BY p."createdAt", p.id) || '@staging.invalid') END AS new_email
FROM public."Person" p LEFT JOIN scrub_user u ON u.id = p."userId";

-- Old -> new, for replacing in free text. Names shorter than 3 letters or
-- equal to a role label would replace ordinary words, so they're left out.
CREATE TEMP TABLE scrub_name ON COMMIT DROP AS
SELECT DISTINCT ON (lower(old_name)) old_name AS old, new_name AS new
FROM (SELECT old_name, new_name FROM scrub_user UNION ALL SELECT old_name, new_name FROM scrub_person) x
WHERE length(trim(old_name)) >= 3
  AND lower(trim(old_name)) NOT IN ('super admin', 'admin', 'management', 'client', 'pm', 'guest', 'team member', 'person')
ORDER BY lower(old_name), new_name;
ALTER TABLE scrub_name ADD COLUMN pattern text;
UPDATE scrub_name SET pattern = '\m' || regexp_replace(old, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '\M';

-- Parts of names, for a first or last name written on its own ("ask Rahim").
-- Matched as written (capitalised), 4+ letters, leaving out titles such as
-- "Md." and words that are also role labels.
CREATE TEMP TABLE scrub_part ON COMMIT DROP AS
SELECT DISTINCT ON (part) part AS old, new_name AS new
FROM (SELECT regexp_split_to_table(trim(old_name), '\s+') AS part, new_name
      FROM (SELECT old_name, new_name FROM scrub_user UNION ALL SELECT old_name, new_name FROM scrub_person) x) y
WHERE length(regexp_replace(part, '\W', '', 'g')) >= 4
  AND part ~ '^[[:upper:]]'
  AND lower(regexp_replace(part, '\W', '', 'g')) NOT IN ('mohammad', 'mohammed', 'muhammad', 'mohammod', 'sheikh', 'engr', 'super', 'admin', 'management', 'client', 'guest', 'team', 'member', 'person')
ORDER BY part, new_name;
ALTER TABLE scrub_part ADD COLUMN pattern text;
UPDATE scrub_part SET pattern = '\m' || regexp_replace(old, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '\M';

CREATE TEMP TABLE scrub_email ON COMMIT DROP AS
SELECT DISTINCT ON (old_email) old_email AS old, new_email AS new
FROM (SELECT old_email, new_email FROM scrub_user UNION ALL SELECT old_email, new_email FROM scrub_person) x
WHERE old_email IS NOT NULL AND new_email IS NOT NULL
ORDER BY old_email, new_email;

CREATE FUNCTION pg_temp.scrub_text(t text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF t IS NULL OR t = '' THEN RETURN t; END IF;
  -- Known emails first (to their staging address), then any other address.
  FOR r IN SELECT old, new FROM scrub_email LOOP
    IF position(r.old IN lower(t)) > 0 THEN
      t := regexp_replace(t, regexp_replace(r.old, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g'), r.new, 'gi');
    END IF;
  END LOOP;
  t := regexp_replace(t, '[A-Za-z0-9._%+-]+@(?!staging\.invalid\M)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}', 'someone@staging.invalid', 'g');
  -- Phone numbers: international (+ and 9 or more digits) and Bangladeshi mobiles.
  t := regexp_replace(t, '\+\d[\d ().-]{7,}\d', '[phone]', 'g');
  t := regexp_replace(t, '\m01[3-9]\d{2}[ -]?\d{3}[ -]?\d{3}\M', '[phone]', 'g');
  -- Longest names first, so "Ann Lee Khan" goes before "Ann Lee".
  FOR r IN SELECT pattern, new FROM scrub_name ORDER BY length(old) DESC LOOP
    t := regexp_replace(t, r.pattern, r.new, 'gi');
  END LOOP;
  FOR r IN SELECT pattern, new FROM scrub_part ORDER BY length(old) DESC LOOP
    t := regexp_replace(t, r.pattern, r.new, 'g');
  END LOOP;
  RETURN t;
END $$;

-- Text that holds no names: ids, hashes and tokens (reset below).
CREATE TEMP TABLE scrub_skip (table_name text, column_name text) ON COMMIT DROP;
INSERT INTO scrub_skip VALUES
  ('User', 'passwordHash'), ('User', 'calendarToken'), ('User', 'microsoftOid'),
  ('ProjectIntegration', 'secret'), ('ProjectIntegration', 'tokenHash'),
  ('Retro', 'token'), ('RetroCard', 'authorKey'), ('RetroVote', 'voterKey'), ('RetroRating', 'voterKey');

-- Every text, JSON and text-array column in the portal's tables.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT col.table_name, col.column_name, col.data_type, col.udt_name
    FROM information_schema.columns col
    JOIN information_schema.tables tab ON tab.table_schema = col.table_schema AND tab.table_name = col.table_name AND tab.table_type = 'BASE TABLE'
    WHERE col.table_schema = 'public'
      AND col.table_name <> '_prisma_migrations'
      AND (col.data_type IN ('text', 'character varying', 'json', 'jsonb') OR col.udt_name IN ('_text', '_varchar'))
      AND col.column_name <> 'id'
      AND NOT EXISTS (SELECT 1 FROM scrub_skip s WHERE s.table_name = col.table_name AND s.column_name = col.column_name)
  LOOP
    IF c.data_type IN ('json', 'jsonb') THEN
      EXECUTE format('UPDATE public.%I SET %I = pg_temp.scrub_text(%I::text)::%s WHERE %I IS NOT NULL',
                     c.table_name, c.column_name, c.column_name, c.data_type, c.column_name);
    ELSIF c.udt_name IN ('_text', '_varchar') THEN
      EXECUTE format('UPDATE public.%I SET %I = ARRAY(SELECT pg_temp.scrub_text(x) FROM unnest(%I) WITH ORDINALITY AS a(x, i) ORDER BY i) WHERE %I IS NOT NULL',
                     c.table_name, c.column_name, c.column_name, c.column_name);
    ELSE
      EXECUTE format('UPDATE public.%I SET %I = pg_temp.scrub_text(%I) WHERE %I IS NOT NULL AND %I <> pg_temp.scrub_text(%I)',
                     c.table_name, c.column_name, c.column_name, c.column_name, c.column_name, c.column_name);
    END IF;
  END LOOP;
END $$;

-- People.
UPDATE public."User" u
SET name = s.new_name, email = s.new_email, "passwordHash" = :'pw_hash', "calendarToken" = NULL, "microsoftOid" = NULL
FROM scrub_user s WHERE s.id = u.id;
UPDATE public."Person" p SET name = s.new_name, email = s.new_email, phone = NULL
FROM scrub_person s WHERE s.id = p.id;
-- Client and sales contacts aren't portal users, so their names aren't known.
UPDATE public."MilestonePayment" SET "clientSignoff" = 'Client contact' WHERE "clientSignoff" IS NOT NULL AND "clientSignoff" <> '';
UPDATE public."ChangeRequest" SET "clientSignoff" = 'Client contact' WHERE "clientSignoff" IS NOT NULL AND "clientSignoff" <> '';
UPDATE public."PresalesProject" SET "salesContact" = 'Sales contact' WHERE "salesContact" IS NOT NULL AND "salesContact" <> '';
-- Client records (migration 20261224120000_client_record): contacts are
-- people at the client, so they're renamed, and the notes (free text that
-- can name anyone) are removed. A backup taken before that migration has no
-- such tables.
DO $$
BEGIN
  IF to_regclass('public."ClientContact"') IS NOT NULL THEN
    UPDATE public."ClientContact" c
    SET name = 'Client contact ' || n.rn, email = CASE WHEN c.email IS NULL THEN NULL ELSE 'client-contact-' || n.rn || '@staging.invalid' END, phone = NULL
    FROM (SELECT id, row_number() OVER (ORDER BY "createdAt", id) AS rn FROM public."ClientContact") n
    WHERE n.id = c.id;
    UPDATE public."Client" SET notes = NULL;
  END IF;
END $$;

-- Credentials.
UPDATE public."ProjectIntegration" SET enabled = false, secret = NULL, "tokenHash" = NULL;
-- New random retro links (gen_random_uuid is built in and cryptographically random).
UPDATE public."Retro" SET token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
DELETE FROM public."LoginAttempt";

-- Files.
UPDATE public."EvidenceFile"
SET bytes = convert_to('This file was removed from the staging copy.', 'UTF8'),
    size = octet_length(convert_to('This file was removed from the staging copy.', 'UTF8')),
    "contentType" = 'text/plain; charset=utf-8', storage = 'db', "storageKey" = NULL,
    "fileName" = 'file-' || right(id, 6) || '.txt';
UPDATE public."StatusReport" SET docx = convert_to('This report was removed from the staging copy.', 'UTF8');
UPDATE public."ClosingReport" SET docx = convert_to('This report was removed from the staging copy.', 'UTF8');
-- Reports kept in Storage (migration 20261223120000_report_file_storage):
-- the placeholder above is now the copy, in the database. A backup taken
-- before that migration has no such columns.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'StatusReport' AND column_name = 'storageKey') THEN
    UPDATE public."StatusReport" SET storage = 'db', "storageKey" = NULL, size = NULL;
    UPDATE public."ClosingReport" SET storage = 'db', "storageKey" = NULL, size = NULL;
  END IF;
END $$;

-- Checks: fail (and roll everything back) if anything personal is left.
DO $$
DECLARE c record; n bigint; total bigint := 0; where_found text := '';
BEGIN
  IF EXISTS (SELECT 1 FROM public."User" WHERE email NOT LIKE '%@staging.invalid') THEN
    RAISE EXCEPTION 'scrub check: a user still has a real email address';
  END IF;
  IF EXISTS (SELECT 1 FROM public."ProjectIntegration" WHERE enabled OR secret IS NOT NULL) THEN
    RAISE EXCEPTION 'scrub check: an integration is still on or has a secret';
  END IF;
  FOR c IN
    SELECT col.table_name, col.column_name, col.data_type
    FROM information_schema.columns col
    JOIN information_schema.tables tab ON tab.table_schema = col.table_schema AND tab.table_name = col.table_name AND tab.table_type = 'BASE TABLE'
    WHERE col.table_schema = 'public' AND col.table_name <> '_prisma_migrations'
      AND (col.data_type IN ('text', 'character varying', 'json', 'jsonb') OR col.udt_name IN ('_text', '_varchar'))
      AND NOT EXISTS (SELECT 1 FROM scrub_skip s WHERE s.table_name = col.table_name AND s.column_name = col.column_name)
  LOOP
    EXECUTE format($q$
      SELECT count(*) FROM public.%I t
      WHERE t.%I IS NOT NULL AND (
        t.%I::text ~* '[A-Za-z0-9._%%+-]+@(?!staging\.invalid\M)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
        OR t.%I::text ~ '\+\d[\d ().-]{7,}\d' OR t.%I::text ~ '\m01[3-9]\d{2}[ -]?\d{3}[ -]?\d{3}\M'
        OR EXISTS (SELECT 1 FROM scrub_name s WHERE t.%I::text ~* s.pattern)
        OR EXISTS (SELECT 1 FROM scrub_part s WHERE t.%I::text ~ s.pattern))$q$,
      c.table_name, c.column_name, c.column_name, c.column_name, c.column_name, c.column_name, c.column_name) INTO n;
    IF n > 0 THEN
      total := total + n;
      where_found := where_found || format(' %s.%s (%s)', c.table_name, c.column_name, n);
    END IF;
  END LOOP;
  IF total > 0 THEN
    RAISE EXCEPTION 'scrub check: % values still hold a real name, email address or phone number:%', total, where_found;
  END IF;
  RAISE NOTICE 'scrub check passed: % users, % people, % names, % name parts and % emails replaced',
    (SELECT count(*) FROM scrub_user), (SELECT count(*) FROM scrub_person),
    (SELECT count(*) FROM scrub_name), (SELECT count(*) FROM scrub_part), (SELECT count(*) FROM scrub_email);
END $$;
