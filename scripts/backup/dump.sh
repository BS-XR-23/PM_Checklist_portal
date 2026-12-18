#!/usr/bin/env bash
# Dumps the portal's database (the public schema: every table the app uses,
# including _prisma_migrations and the report files kept as bytes) into
# OUT_DIR/db.dump, in pg_dump's custom format.
#
# Also writes the row count of every table just before and just after the
# dump (counts-before.tsv, counts-after.tsv), which restore-check.sh uses to
# prove the dump holds every row.
#
# Usage: BACKUP_DATABASE_URL=postgresql://... scripts/backup/dump.sh OUT_DIR
# Needs pg_dump and psql at least as new as the server (17).

here=$(cd "$(dirname "$0")" && pwd)
. "$here/common.sh"

out=${1:?usage: dump.sh OUT_DIR}
[ -n "${BACKUP_DATABASE_URL:-}" ] || die "BACKUP_DATABASE_URL is not set"
export PGSSLMODE=${PGSSLMODE:-require}
url=$(libpq_url "$BACKUP_DATABASE_URL")

mkdir -p "$out"
[ ! -e "$out/db.dump" ] || die "$out/db.dump already exists"

server=$(psql "$url" -X -A -t -v ON_ERROR_STOP=1 -c "SHOW server_version")
echo "Server: PostgreSQL $server; $(pg_dump --version)"

count_rows "$url" > "$out/counts-before.tsv"
pg_dump "$url" --schema=public --format=custom --file="$out/db.dump"
count_rows "$url" > "$out/counts-after.tsv"

tables=$(wc -l < "$out/counts-after.tsv" | tr -d ' ')
[ "$tables" -gt 0 ] || die "no tables found in the public schema"
{
  echo "created_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "server_version=$server"
  echo "tables=$tables"
  echo "db_dump_bytes=$(wc -c < "$out/db.dump" | tr -d ' ')"
} > "$out/manifest.txt"
echo "Dumped $tables tables ($(wc -c < "$out/db.dump" | tr -d ' ') bytes)."
