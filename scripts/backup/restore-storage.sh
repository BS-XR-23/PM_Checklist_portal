#!/usr/bin/env bash
# Puts the Storage files (evidence and reports) from an opened backup back into a Supabase Storage
# bucket, at the paths the database expects. Only for a real restore (see
# docs/BACKUPS.md): it writes to the bucket you point it at. Existing objects
# with the same path are overwritten with the backed-up copy.
#
# Usage: SUPABASE_URL=https://<project>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
#        [SUPABASE_STORAGE_BUCKET=evidence] scripts/backup/restore-storage.sh BACKUP_DIR
# The bucket must exist (private). BACKUP_DIR is the opened backup folder.

here=$(cd "$(dirname "$0")" && pwd)
. "$here/common.sh"

dir=${1:?usage: restore-storage.sh BACKUP_DIR}
list="$dir/storage-files.tsv"
[ -f "$list" ] || die "$list is missing; is $dir an opened backup?"
total=$(wc -l < "$list" | tr -d ' ')
if [ "$total" -eq 0 ]; then
  echo "The backup has no Storage files."
  exit 0
fi
[ -n "${SUPABASE_URL:-}" ] && [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ] ||
  die "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set"

base=${SUPABASE_URL%/}
bucket=${SUPABASE_STORAGE_BUCKET:-evidence}
n=0
while IFS=$'\t' read -r key size type; do
  case "$key" in /*|*..*) die "unexpected storage key: $key" ;; esac
  src="$dir/storage/$key"
  [ -f "$src" ] || die "$key is listed but missing from the backup"
  got=$(wc -c < "$src" | tr -d ' ')
  [ "$got" = "$size" ] || die "$key: $got bytes in the backup, the database says $size"
  curl --fail --silent --show-error --retry 3 --max-time 300 -o /dev/null -X POST \
    -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
    -H "Content-Type: ${type:-application/octet-stream}" -H "x-upsert: true" \
    --data-binary "@$src" "$base/storage/v1/object/$bucket/$key" ||
    die "couldn't upload $key"
  n=$((n + 1))
done < "$list"
echo "Uploaded $n of $total files to bucket $bucket."
