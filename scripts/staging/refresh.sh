#!/usr/bin/env bash
# Fills staging with a scrubbed copy of the live data, from an opened nightly
# backup (docs/BACKUPS.md, "Opening a backup"). See docs/STAGING.md.
#
# Usage: scripts/staging/refresh.sh BACKUP_DIR [ENV_FILE]
#   ENV_FILE defaults to .env.staging; its DIRECT_URL (or DATABASE_URL) is
#   the staging database. STAGING_PASSWORD, if set, is the password every
#   staging user gets; otherwise it asks for one.
#
# In one transaction it empties staging, restores the backup, locks down
# the public API roles, scrubs the data (scripts/staging/scrub.sql) and
# checks nothing personal is left. If anything fails, staging is left as it
# was. Then it applies any migrations newer than the backup.
#
# It only writes to a database that is empty or already marked as staging
# (schema staging_meta), so it refuses the live database even if
# ENV_FILE points at it by mistake.

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
. "$repo/scripts/backup/common.sh"

dir=${1:?usage: refresh.sh BACKUP_DIR [ENV_FILE]}
envfile=${2:-$repo/.env.staging}
[ -s "$dir/db.dump" ] || die "$dir/db.dump is missing; open a backup first (docs/BACKUPS.md)"
[ -s "$dir/counts-after.tsv" ] || die "$dir/counts-after.tsv is missing"
[ -f "$envfile" ] || die "$envfile not found"

setting() { grep -E "^$1=" "$envfile" | tail -1 | sed -E "s/^$1=//; s/^[\"']//; s/[\"']\$//"; }
raw=$(setting DIRECT_URL); [ -n "$raw" ] || raw=$(setting DATABASE_URL)
[ -n "$raw" ] || die "$envfile has no DIRECT_URL or DATABASE_URL"
url=$(libpq_url "$raw")
export PGSSLMODE=${PGSSLMODE:-require}

# --- Is this staging? ---------------------------------------------------------
state=$(psql "$url" -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT (SELECT count(*) FROM pg_tables WHERE schemaname = 'public') || ' ' ||
         (to_regclass('staging_meta.marker') IS NOT NULL)::text") || die "can't connect to the database in $envfile"
tables=${state% *}; marked=${state#* }
if [ "$marked" = "true" ]; then
  last=$(psql "$url" -X -A -t -c "SELECT refreshed_at || ' from the backup of ' || coalesce(backup_created, '?') FROM staging_meta.marker")
  echo "Staging was last refreshed $last."
elif [ "$tables" = "0" ]; then
  echo "The database is empty: setting it up as staging."
else
  die "this database has $tables tables but isn't marked as staging. Refusing: it may be the live database. Check $envfile."
fi

backup_created=$(grep -E '^created_utc=' "$dir/manifest.txt" 2>/dev/null | cut -d= -f2)
echo "Restoring the backup made ${backup_created:-at an unknown time}."
if [ "$marked" = "true" ] && [ "${STAGING_REFRESH_YES:-}" != "1" ]; then
  printf 'This replaces everything in staging. Type "refresh" to go on: '
  read -r answer
  [ "$answer" = "refresh" ] || die "stopped; nothing changed"
fi

# --- The staging password ------------------------------------------------------
pw=${STAGING_PASSWORD:-}
if [ -z "$pw" ]; then
  printf 'Password for every staging user (12+ characters): '
  read -rs pw; echo
fi
[ ${#pw} -ge 12 ] || die "the staging password must be at least 12 characters"
pw_hash=$(cd "$repo" && PW="$pw" node -e 'process.stdout.write(require("bcryptjs").hashSync(process.env.PW, 10))') ||
  die "couldn't hash the password (run npm install first)"
unset pw

# --- One transaction: empty, restore, lock down, scrub, mark --------------------
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# Empties public but keeps the schema, so Supabase's grants on it stay.
cat > "$work/empty.sql" <<'SQL'
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP TABLE public.%I CASCADE', r.tablename);
  END LOOP;
  FOR r IN SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname = 'public' AND t.typtype = 'e' LOOP
    EXECUTE format('DROP TYPE public.%I CASCADE', r.typname);
  END LOOP;
END $$;
SQL
pg_restore --list "$dir/db.dump" | grep -vE ' SCHEMA - public | COMMENT - SCHEMA public ' > "$work/restore.list"
pg_restore --no-owner --no-privileges --use-list="$work/restore.list" --file="$work/restore.sql" "$dir/db.dump"
cat > "$work/mark.sql" <<SQL
SET client_min_messages = warning;
CREATE SCHEMA IF NOT EXISTS staging_meta;
CREATE TABLE IF NOT EXISTS staging_meta.marker (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  note text NOT NULL,
  refreshed_at timestamptz NOT NULL,
  backup_created text
);
INSERT INTO staging_meta.marker (note, refreshed_at, backup_created)
VALUES ('Portal staging: a scrubbed copy of live data (scripts/staging/refresh.sh)', now(), :'backup_created')
ON CONFLICT (id) DO UPDATE SET refreshed_at = excluded.refreshed_at, backup_created = excluded.backup_created;
SQL

psql "$url" -X -q --single-transaction -v ON_ERROR_STOP=1 -o /dev/null \
  -v pw_hash="$pw_hash" -v backup_created="${backup_created:-unknown}" \
  -f "$work/empty.sql" -f "$work/restore.sql" \
  -f "$repo/prisma/migrations/20261027120000_enable_rls_lockdown/migration.sql" \
  -f "$here/scrub.sql" -f "$work/mark.sql" ||
  die "the refresh failed; staging is unchanged"

# --- Every row came back (sign-in lockouts are cleared on purpose) -------------
restored="$work/restored.tsv"
count_rows "$url" > "$restored"
diff <(grep -v '^LoginAttempt	' "$dir/counts-after.tsv") <(grep -v '^LoginAttempt	' "$restored") > "$work/counts.diff" ||
  { cat "$work/counts.diff" >&2; die "row counts differ from the backup"; }

# --- Bring the schema up to this code -------------------------------------------
db_url=$(setting DATABASE_URL); [ -n "$db_url" ] || db_url=$raw
(cd "$repo" && DATABASE_URL="$db_url" DIRECT_URL="$raw" PRISMA_HIDE_UPDATE_MESSAGE=1 npx prisma migrate deploy) | tail -1

echo
echo "Staging is ready: $(wc -l < "$restored" | tr -d ' ') tables. Sign in with the staging password as:"
psql "$url" -X -A -t -F ' ' -c "
  SELECT '  ' || min(email) || CASE WHEN count(*) > 1 THEN ' (and ' || count(*) - 1 || ' more ' || role || ')' ELSE '' END
  FROM public.\"User\" WHERE \"isActive\" GROUP BY role ORDER BY role"
