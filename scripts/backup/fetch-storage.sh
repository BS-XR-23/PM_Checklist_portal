#!/usr/bin/env bash
# Copies the files kept in Supabase Storage (evidence, status reports and
# closing reports) into OUT_DIR/storage/,
# at the same paths they have in the bucket. Supabase's own backups don't
# include Storage, so without this a restore would bring back the file rows
# but not the files. Files kept in the database are already in db.dump.
#
# Only the files the database still refers to are copied, and each one's
# size is checked against the database. Any failure stops the backup.
#
# Usage: BACKUP_DATABASE_URL=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
#        [SUPABASE_STORAGE_BUCKET=evidence] scripts/backup/fetch-storage.sh OUT_DIR
# Without SUPABASE_URL it does nothing; it fails if the database has files in
# Storage but the Storage settings are missing.

here=$(cd "$(dirname "$0")" && pwd)
. "$here/common.sh"

out=${1:?usage: fetch-storage.sh OUT_DIR}
[ -n "${BACKUP_DATABASE_URL:-}" ] || die "BACKUP_DATABASE_URL is not set"
export PGSSLMODE=${PGSSLMODE:-require}
url=$(libpq_url "$BACKUP_DATABASE_URL")

list="$out/storage-files.tsv"
mkdir -p "$out"
# Reports moved to Storage with the 20261223120000_report_file_storage
# migration; a database without it has only evidence there.
reports=$(psql "$url" -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT count(*) FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'StatusReport' AND column_name = 'storageKey';")
report_rows=""
if [ "$reports" = "1" ]; then
  for t in StatusReport ClosingReport; do
    report_rows="$report_rows UNION ALL SELECT \"storageKey\", size, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      FROM public.\"$t\" WHERE storage = 'supabase' AND \"storageKey\" IS NOT NULL"
  done
fi
psql "$url" -X -A -t -F $'\t' -v ON_ERROR_STOP=1 -c "
  SELECT * FROM (
    SELECT \"storageKey\", size, \"contentType\" FROM public.\"EvidenceFile\"
    WHERE storage = 'supabase' AND \"storageKey\" IS NOT NULL
    $report_rows
  ) f ORDER BY \"storageKey\" COLLATE \"C\";" > "$list"
total=$(wc -l < "$list" | tr -d ' ')
echo "storage_files=$total" >> "$out/manifest.txt"

if [ "$total" -eq 0 ]; then
  echo "No files in Supabase Storage."
  exit 0
fi
[ -n "${SUPABASE_URL:-}" ] && [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ] ||
  die "$total files are in Supabase Storage, but SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set"

base=${SUPABASE_URL%/}
bucket=${SUPABASE_STORAGE_BUCKET:-evidence}
n=0
while IFS=$'\t' read -r key size _type; do
  # Keys are <projectId>/<fileId>/<encoded name>; refuse anything that could
  # write outside the folder.
  case "$key" in /*|*..*) die "unexpected storage key: $key" ;; esac
  dest="$out/storage/$key"
  mkdir -p "$(dirname "$dest")"
  curl --fail --silent --show-error --retry 3 --max-time 300 \
    -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
    -o "$dest" "$base/storage/v1/object/authenticated/$bucket/$key" ||
    die "couldn't download $key"
  got=$(wc -c < "$dest" | tr -d ' ')
  [ "$got" = "$size" ] || die "$key: downloaded $got bytes, the database says $size"
  n=$((n + 1))
done < "$list"
echo "Copied $n files from Storage."
