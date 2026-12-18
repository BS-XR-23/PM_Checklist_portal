# Backups

Every night at 03:00 Dhaka time, GitHub Actions backs up the portal
(`.github/workflows/backup.yml`). Each run:

1. Dumps the database: every table in the `public` schema. That covers all
   portal data, the migration history, and any evidence files and reports
   still kept in the database.
2. Copies every file kept in Supabase Storage (evidence, status reports and
   closing reports), if Storage is set up. Supabase's own backups don't
   include Storage, and once Storage is set up the job "Move files to Storage"
   moves the files out of the database, so the dump no longer has them.
3. Restores the dump into a throwaway Postgres 17 inside the job, never the
   live database. It then checks that every table came back with every row.
4. Encrypts the dump, row counts and files into one file, using the backup
   **public** key.
5. Keeps that file as a workflow artifact for **30 days**.

A run that fails at any step keeps no artifact, and GitHub emails about the
failure (see [Failure emails](#failure-emails)).

**Not in the backup:** the server's `.env` and other settings, and Supabase
Auth users (the portal doesn't use them; its users are in `public`). Keep
the `.env` values in a password manager.

The scripts live in `scripts/backup/`:

| Script | What it does |
| --- | --- |
| `dump.sh` | Runs `pg_dump` and takes row counts before and after the dump. |
| `fetch-storage.sh` | Copies the Storage files and checks each file's size. |
| `restore-check.sh` | Restores into an empty database on localhost and compares row counts. |
| `encrypt.sh` | Packs everything and encrypts it with gpg. |
| `restore-storage.sh` | Puts the files back into a bucket, for a real restore. |

## One-time setup

### 1. Make the backup key pair

Do this on your own computer; you need gpg (`brew install gnupg` on a Mac,
Gpg4win on Windows).

```sh
gpg --quick-gen-key "PM Portal backups" rsa4096 encr never   # asks for a passphrase
gpg --armor --export "PM Portal backups" > backup-public.asc
gpg --armor --export-secret-keys "PM Portal backups" > backup-private.asc
```

- `backup-public.asc` goes to GitHub (step 2). It can only lock files, not
  open them.
- `backup-private.asc` and its passphrase open every backup. Store both in
  the company password manager, and give a second trusted person access.
  Then delete the file from your disk. **Never put the private key on GitHub
  or the server.** Without it, and its passphrase, the backups can't be opened
  by anyone, including you.

### 2. Add the secrets on GitHub

Go to the repository's Settings → Environments → **New environment**, name it
`backup`, and set **Deployment branches** to *Selected branches* → `main`.
This setting means only runs of `main` can read these secrets. If your plan
has no Environments, add the same names under Settings → Secrets and
variables → Actions instead.

| Secret | Value |
| --- | --- |
| `BACKUP_DATABASE_URL` | The live database's session pooler address (port **5432**), the same value as `DIRECT_URL` on the server. Options such as `?pgbouncer=true` are ignored. |
| `BACKUP_GPG_PUBLIC_KEY` | The whole contents of `backup-public.asc`, including the `BEGIN`/`END` lines. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Only if files are in Supabase Storage: the same values as on the server. |

If the bucket isn't called `evidence`, also add a **variable**
`SUPABASE_STORAGE_BUCKET`.

If files are in Storage but these two secrets are missing, the
backup fails rather than skipping the files.

### 3. Run it once

Go to Actions → **Nightly backup** → *Run workflow* on `main`. In about two
minutes the run shows a green tick. Its summary shows:

- the table and row counts;
- the latest migration;
- the file's sha256.

The artifact is listed at the bottom of the run page.

### Failure emails

GitHub emails about a failed scheduled run to whoever last changed the
`cron:` line in the workflow. Others can watch the repository (Watch → Custom
→ Actions). Check that Settings → Notifications → Actions has email turned on.

## Opening a backup

1. Download it. On the run page, click the artifact at the bottom; or use
   `gh run download <run-id>`. You get a zip that holds
   `portal-backup-<date>-run<n>.tar.gpg`.
2. Unzip it and decrypt it. You need the private key imported once with
   `gpg --import backup-private.asc`.

   ```sh
   mkdir backup && gpg --decrypt portal-backup-*.tar.gpg | tar -x -C backup
   ```

The `backup` folder now holds:

| File | Contents |
| --- | --- |
| `db.dump` | The database (pg_dump custom format). |
| `counts-before.tsv`, `counts-after.tsv` | Every table's row count. |
| `storage/` and `storage-files.tsv` | The Storage files and their list. |
| `manifest.txt` | When the backup was made, the restore check result, and the latest migration. |

## Monthly restore drill (10 minutes)

The nightly check proves each dump restores. Only a drill proves that the
private key and passphrase still work. Once a month, open the latest backup
as above. Then restore it into a scratch Postgres 17 on your computer:

```sh
docker run -d --name restore-drill -e POSTGRES_PASSWORD=drill -p 55432:5432 postgres:17
RESTORE_DATABASE_URL=postgresql://postgres:drill@localhost:55432/postgres \
  scripts/backup/restore-check.sh backup
docker rm -f restore-drill
```

The drill passes when the last line says `Restore check passed: …`. The
script refuses any database that isn't on localhost or isn't empty.

## Restoring after a disaster

Use this when the live database is lost or damaged beyond repair. Restore
into a **new** Supabase project; never restore over the live database.

1. Create a new Supabase project in the same region, running Postgres 17.
   Copy its session pooler address (port 5432) and call it `NEW` below. If you
   use Storage, create the private bucket (`evidence`).
2. Open the backup as described above.
3. Restore the database, then turn row-level security on and lock out the
   public API roles again, as the live database has:

   ```sh
   pg_restore --list backup/db.dump | grep -vE ' SCHEMA - public | COMMENT - SCHEMA public ' > restore.list
   pg_restore --dbname="$NEW" --no-owner --no-privileges --exit-on-error --single-transaction \
     --use-list=restore.list backup/db.dump
   psql "$NEW" -v ON_ERROR_STOP=1 -f prisma/migrations/20261027120000_enable_rls_lockdown/migration.sql
   ```

   The first line leaves out the `public` schema itself, which the new
   project already has. If any step fails, nothing is half-restored: the
   restore runs as one transaction.
4. Put the Storage files back, if there are any. Use the **new** project's
   values:

   ```sh
   SUPABASE_URL=https://<new-project>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<new key> \
     scripts/backup/restore-storage.sh backup
   ```

5. Check the restore. Compare `psql "$NEW" -c 'SELECT count(*) FROM "User"'`
   with the `User` line in `backup/counts-after.tsv`. Then run
   `DATABASE_URL="$NEW" DIRECT_URL="$NEW" npx prisma migrate status`; it should
   say the database schema is up to date.
6. Point the server at the new project: update `DATABASE_URL`, `DIRECT_URL`,
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in its `.env` and restart
   the portal. Then update the `backup` secrets on GitHub to the new project.
   `/api/health` reports `ok` when the app and database agree.

Anything entered after the backup was taken is lost; tell users which date
the data is from.

### Getting back a few deleted records

To get back a few deleted records without replacing everything, restore the
backup into a scratch database, as in the drill. Then copy the rows you need
across by hand. Don't restore over the live database.

## Costs and limits

- A backup is under 1 MB today. Thirty days of them stay well inside
  GitHub's free artifact storage.
- Anyone who can read the repository can download the artifacts. That is why
  they are encrypted.
- Keep the private key and its passphrase safe: they open every backup.
