#!/bin/sh
# Encrypted database backup for the off-host copy (D10-04, Phase 10 step 10.6).
# The managed database keeps its own daily backups and point-in-time recovery; this is the copy
# kept elsewhere, so that losing the host or the cloud account does not lose the shop.
#
# Settings:
#   BACKUP_DATABASE_URL     a role that reads every row: tables use forced row security, so it
#                           needs BYPASSRLS (or superuser) and read access to all tables
#   BACKUP_PASSPHRASE_FILE  file holding the encryption passphrase (kept in the secret store
#                           AND somewhere outside the cloud account: without it a backup is lost)
#   BACKUP_DIR              where the files go (a mounted bucket or a folder copied off the host)
#   AUDIT_SEAL_DIR          optional: the audit seals (D10-08), packed and encrypted alongside
#   BACKUP_KEEP_DAYS        daily copies kept (30); copies made on the 1st are kept 365 days
set -eu

: "${BACKUP_DATABASE_URL:?set BACKUP_DATABASE_URL}"
: "${BACKUP_PASSPHRASE_FILE:?set BACKUP_PASSPHRASE_FILE}"
: "${BACKUP_DIR:?set BACKUP_DIR}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
[ -s "$BACKUP_PASSPHRASE_FILE" ] || { echo "The passphrase file is empty or missing." >&2; exit 1; }

stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$BACKUP_DIR"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

encrypt() {
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
    --symmetric --cipher-algo AES256 --output "$2" "$1"
}

started=$(date +%s)
# Custom format: compressed, and pg_restore can restore all of it or single tables.
pg_dump --dbname="$BACKUP_DATABASE_URL" --format=custom --compress=6 --file="$work/db.dump"
pg_restore --list "$work/db.dump" > /dev/null # the dump can be read back
encrypt "$work/db.dump" "$work/matilda-$stamp.dump.gpg"

files="matilda-$stamp.dump.gpg"
if [ -n "${AUDIT_SEAL_DIR:-}" ] && [ -d "$AUDIT_SEAL_DIR" ]; then
  tar -czf "$work/seals.tar.gz" -C "$AUDIT_SEAL_DIR" .
  encrypt "$work/seals.tar.gz" "$work/audit-seals-$stamp.tar.gz.gpg"
  files="$files audit-seals-$stamp.tar.gz.gpg"
fi

cd "$work"
sha256sum $files > "matilda-$stamp.sha256"
for f in $files "matilda-$stamp.sha256"; do
  cp "$f" "$BACKUP_DIR/$f.part" && mv "$BACKUP_DIR/$f.part" "$BACKUP_DIR/$f"
done

# Retention: daily copies for KEEP_DAYS, the copy of the 1st of each month for a year.
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'matilda-*' -o -name 'audit-seals-*' \) -mtime +"$KEEP_DAYS" \
  ! -name '*-??????01T*' -delete
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'matilda-*' -o -name 'audit-seals-*' \) -mtime +365 -delete

size=$(du -h "$BACKUP_DIR/matilda-$stamp.dump.gpg" | cut -f1)
echo "Backup matilda-$stamp done in $(( $(date +%s) - started )) s ($size): $files"
