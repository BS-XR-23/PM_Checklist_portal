#!/usr/bin/env bash
# Proves a backup can be restored: restores BACKUP_DIR/db.dump into an empty
# throwaway database and checks that every table came back with every row.
#
# Row counts are compared with the counts taken just before and just after
# the dump; a table whose count falls outside that range fails the check.
# (If people were busy in the portal during the backup a table can, rarely,
# miss the range: run the backup again.)
#
# Usage: RESTORE_DATABASE_URL=postgresql://postgres:pw@localhost:5432/postgres \
#        scripts/backup/restore-check.sh BACKUP_DIR
# Refuses any database that isn't on localhost or isn't empty, so it can
# never touch the live one.

here=$(cd "$(dirname "$0")" && pwd)
. "$here/common.sh"

dir=${1:?usage: restore-check.sh BACKUP_DIR}
[ -n "${RESTORE_DATABASE_URL:-}" ] || die "RESTORE_DATABASE_URL is not set"
url=$(libpq_url "$RESTORE_DATABASE_URL")
export PGSSLMODE=${RESTORE_PGSSLMODE:-disable}
for f in db.dump counts-before.tsv counts-after.tsv; do
  [ -s "$dir/$f" ] || die "$dir/$f is missing"
done

case "$(url_host "$url")" in
  localhost|127.0.0.1|::1|\[::1\]) ;;
  *) die "RESTORE_DATABASE_URL must point at a throwaway database on localhost" ;;
esac
objects=$(psql "$url" -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'")
[ "$objects" = "0" ] || die "the restore database isn't empty ($objects objects in public)"

# The dump grants rights to Supabase's roles (anon, authenticated, ...). Create
# any the throwaway server lacks, so the grants restore exactly as they are.
pg_restore --schema-only --file=- "$dir/db.dump" |
  grep -E '^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES|CREATE POLICY)' |
  grep -oE '(TO|FROM|FOR ROLE) ("[^"]+"|[a-z_][a-z0-9_$]*)' |
  awk '{print $NF}' | tr -d '"' | sort -u |
  while read -r role; do
    psql "$url" -X -q -v ON_ERROR_STOP=1 -v role="$role" <<'SQL'
SELECT format('CREATE ROLE %I NOLOGIN', :'role')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role') \gexec
SQL
  done

# A plain server's public schema already exists; the dump creates it again.
psql "$url" -X -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA public"
pg_restore --dbname="$url" --no-owner --exit-on-error --single-transaction "$dir/db.dump"

restored=$(mktemp)
trap 'rm -f "$restored"' EXIT
count_rows "$url" > "$restored"

# before, after and restored, joined by table name.
report=$(awk -F '\t' '
  FILENAME == ARGV[1] { before[$1] = $2 + 0; next }
  FILENAME == ARGV[2] { after[$1] = $2 + 0; next }
  { got[$1] = $2 + 0 }
  END {
    bad = 0
    for (t in after) {
      b = (t in before) ? before[t] : 0
      lo = b < after[t] ? b : after[t]
      hi = b < after[t] ? after[t] : b
      if (!(t in got))            { printf "MISSING  %s (expected %s rows)\n", t, after[t]; bad = 1 }
      else if (got[t] < lo || got[t] > hi) { printf "ROWS     %s: restored %s, expected %s to %s\n", t, got[t], lo, hi; bad = 1 }
    }
    for (t in got) if (!(t in after)) { printf "EXTRA    %s\n", t; bad = 1 }
    exit bad
  }' "$dir/counts-before.tsv" "$dir/counts-after.tsv" "$restored") || {
  echo "$report" >&2
  die "the restored database doesn't match the live one"
}

tables=$(wc -l < "$restored" | tr -d ' ')
rows=$(awk -F '\t' '{s += $2} END {print s}' "$restored")
latest=$(psql "$url" -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT migration_name FROM public._prisma_migrations
  WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 1")
{
  echo "restore_check=passed"
  echo "restored_tables=$tables"
  echo "restored_rows=$rows"
  echo "latest_migration=$latest"
} >> "$dir/manifest.txt"
echo "Restore check passed: $tables tables, $rows rows, latest migration $latest."
