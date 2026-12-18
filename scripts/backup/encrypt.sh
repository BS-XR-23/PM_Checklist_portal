#!/usr/bin/env bash
# Packs BACKUP_DIR into one tar file and encrypts it to the backup public key,
# so only the holder of the private key (kept offline, never on GitHub) can
# open it. Writes OUT_FILE (.tar.gpg) and deletes nothing.
#
# Usage: BACKUP_GPG_PUBLIC_KEY="$(cat backup-public.asc)" \
#        scripts/backup/encrypt.sh BACKUP_DIR OUT_FILE
# To open: gpg --decrypt FILE.tar.gpg | tar -x   (see docs/BACKUPS.md)

here=$(cd "$(dirname "$0")" && pwd)
. "$here/common.sh"

dir=${1:?usage: encrypt.sh BACKUP_DIR OUT_FILE}
outfile=${2:?usage: encrypt.sh BACKUP_DIR OUT_FILE}
[ -n "${BACKUP_GPG_PUBLIC_KEY:-}" ] || die "BACKUP_GPG_PUBLIC_KEY is not set"
[ -s "$dir/db.dump" ] || die "$dir/db.dump is missing"
[ ! -e "$outfile" ] || die "$outfile already exists"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export GNUPGHOME="$work/gnupg"
mkdir -m 700 "$GNUPGHOME"
printf '%s\n' "$BACKUP_GPG_PUBLIC_KEY" > "$work/public.asc"

# Exactly one encryption key, and no private key by mistake.
gpg --batch --quiet --import "$work/public.asc" 2>/dev/null || die "BACKUP_GPG_PUBLIC_KEY isn't a valid gpg public key"
[ -z "$(gpg --batch --list-secret-keys 2>/dev/null)" ] || die "BACKUP_GPG_PUBLIC_KEY contains a PRIVATE key; remove that secret and add the public key only"
fpr=$(gpg --batch --with-colons --list-keys | awk -F: '$1 == "fpr" {print $10; exit}')
[ -n "$fpr" ] || die "no key found in BACKUP_GPG_PUBLIC_KEY"
echo "Encrypting to key $fpr"

tar -C "$dir" -cf "$work/backup.tar" .
# db.dump is already compressed.
gpg --batch --yes --trust-model always --compress-algo none \
  --recipient "$fpr" --output "$outfile" --encrypt "$work/backup.tar"

# The file must name our key as its only recipient.
recipients=$(gpg --batch --list-packets "$outfile" 2>/dev/null | grep -c '^:pubkey enc packet' || true)
[ "$recipients" = "1" ] || die "the encrypted file has $recipients recipients, expected 1"
echo "Wrote $outfile ($(wc -c < "$outfile" | tr -d ' ') bytes, sha256 $( (command -v sha256sum >/dev/null && sha256sum "$outfile" || shasum -a 256 "$outfile") | cut -d" " -f1))"
