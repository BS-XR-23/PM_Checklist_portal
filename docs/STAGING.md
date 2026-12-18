# Staging

Staging is a separate Supabase project. It holds a **scrubbed copy of the
live data**: realistic projects, sprints, risks and numbers, with no real
person in it. Local development, integration tests and the CI smoke crawl
use staging. The live database is used only by the server, and read by the
nightly backup.

Staging is filled from a nightly backup by `scripts/staging/refresh.sh`. In
one transaction the script:

1. empties staging;
2. restores the backup;
3. locks out Supabase's public API roles, as the live database does;
4. scrubs the data (`scripts/staging/scrub.sql`);
5. checks that nothing personal is left.

If any step fails, everything is rolled back and staging stays as it was.

## What the scrub changes

| What | In staging |
| --- | --- |
| Users | Named by role and number: `Super Admin 1`, `PM 2`, `Guest 1`… Their email is the same without spaces, such as `pm2@staging.invalid`. Every user gets the one staging password you choose, so you can sign in as any role. |
| People records | Linked people take their user's new name; others become `Person 3`. Phone numbers are removed. |
| Names and emails in text | Wherever a real name or email appears, it is replaced. This covers owners, audit log summaries and changes, retro cards, notes, report data and JSON. Other email addresses become `someone@staging.invalid`, and phone numbers become `[phone]`. `.invalid` addresses can never receive mail. |
| Client and sales contacts | `Client contact` / `Sales contact`. Contacts on client records become `Client contact 1`, `client-contact-1@staging.invalid`, without phone numbers, and client notes are removed. |
| Integrations (Jira and others) | Turned off, with their tokens removed, so staging can't change real Jira projects. |
| Calendar feeds, Microsoft sign-in links, retro links, sign-in lockouts | Reset. |
| Uploaded evidence files, status and closing reports | Replaced by a one-line text placeholder, because they can contain anything, including signatures. |

**What stays as it is:** project names, client company names, checklists,
risks, sprints, tasks, dates, money and every other number. It's company data
rather than personal data, and it's what makes staging useful.

**Limits:** a first name typed in lowercase ("ask rahim") stays. So does the
name of someone who is neither a portal user nor a people record, such as a
client's staff member typed into a note.

## Setting up staging

You need the PostgreSQL 17 client tools (`brew install postgresql@17`) and
`npm install` done in the repo.

1. **Create the Supabase project.** Name it, for example, `pm-portal-staging`.
   Use the same region as the live project (Mumbai, `ap-south-1`) and
   Postgres 17.

   The free plan pauses a project after a week without use, and deletes it
   if nobody restores it. That is probably how the old staging was lost.
   Using staging from local development or CI keeps it active.

2. **Fill in `.env.staging`.** This file is git-ignored. Edit it yourself
   and don't paste its values anywhere.

   ```sh
   DATABASE_URL="<session pooler string, port 5432>"
   DIRECT_URL="<the same string>"
   NEXTAUTH_URL="http://localhost:3000"
   NEXTAUTH_SECRET="<output of: openssl rand -base64 32>"
   ```

   Find the pooler string under Supabase → **Connect** → *Session pooler*.

3. **Get a backup to copy from.** Either:

   - Download and open the latest nightly backup, as described in
     [BACKUPS.md](BACKUPS.md#opening-a-backup).
   - Or make one now from your computer. This only reads the live database:

     ```sh
     BACKUP_DATABASE_URL="<live session pooler string>" scripts/backup/dump.sh ~/portal-backup
     ```

4. **Fill staging:**

   ```sh
   scripts/staging/refresh.sh ~/portal-backup
   ```

   It asks for the staging password: at least 12 characters, and not your
   real password. When it finishes, it lists the logins, one per role:
   `superadmin1@staging.invalid`, `pm1@staging.invalid`, and so on.

5. **Point local development at staging.** In `.env`, set `DATABASE_URL`
   and `DIRECT_URL` to the staging values, and delete the live ones from
   your computer.

   After that, the live address lives only on the server and in the
   `BACKUP_DATABASE_URL` GitHub secret. Keep `JOBS_ENABLED="false"` and
   `SMTP_HOST=""` in `.env`.

6. **Integration tests:** run them as described in the README, under
   "Testing", with `DB_TEST_ALLOWED_REF` set to the new project's ref (the
   `postgres.<ref>` part of the address).

7. **CI:** under GitHub → Settings → Secrets → Actions, set
   `STAGING_DATABASE_URL`, `STAGING_DIRECT_URL` and `STAGING_NEXTAUTH_SECRET`
   to the staging values. The smoke crawl then runs on every push.

## Refreshing staging

Run the same command with a newer backup:

```sh
scripts/staging/refresh.sh ~/portal-backup
```

Staging is replaced completely, so it asks you to type `refresh` first.
Anything created in staging since the last refresh is lost. After the
restore, it applies any migrations that are newer than the backup.

## Safety

- **It never writes to the live database.** The script only writes to a
  database that is empty or that it marked as staging itself (the
  `staging_meta` schema). It refuses the live database even if
  `.env.staging` points at it by mistake.
- **Unscrubbed data is never saved.** The restore, the scrub and the checks
  run as one transaction. If the final check finds a real name, email address
  or phone number, the refresh fails and staging stays as it was.
- **The scrub is tested** with a stand-in copy holding names in free text,
  JSON and audit logs, client emails, phone numbers, Jira tokens and report
  files. That copy was then signed into through the real login form, and
  every page checked for leftovers.
