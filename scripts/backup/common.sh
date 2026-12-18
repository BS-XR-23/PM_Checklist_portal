# Shared helpers for the backup scripts. Sourced, not run.

set -euo pipefail

die() { echo "error: $*" >&2; exit 1; }

# Prisma connection strings carry options libpq rejects (pgbouncer=true,
# connection_limit=...). Drop the whole query string; SSL is set through
# PGSSLMODE instead (require unless the caller says otherwise).
libpq_url() {
  printf '%s' "${1%%\?*}"
}

# The host part of a postgres:// URL.
url_host() {
  local rest=${1#*://}
  local auth=${rest%%/*}
  local host=${auth##*@}
  host=${host%%:*}
  printf '%s' "$host"
}

# Every table in the public schema with its exact row count, tab separated,
# sorted by name. Usage: count_rows URL > file
count_rows() {
  psql "$1" -X -A -t -F $'\t' -v ON_ERROR_STOP=1 -c "
    SELECT table_name,
           (xpath('/row/c/text()',
                  query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text::bigint
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name COLLATE \"C\";"
}
