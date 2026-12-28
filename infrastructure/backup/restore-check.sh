#!/bin/sh
# Restores an encrypted backup into a clean database and checks it (D10-04 restore drill, Phase 10
# step 10.6). Prints how long it took and what the restored database holds.
#
#   restore-check.sh <backup-dir> <stamp>        e.g. restore-check.sh /backups 20261228T020000Z
#
# Settings:
#   RESTORE_ADMIN_URL       a superuser on a SEPARATE, clean server (never the live one)
#   BACKUP_PASSPHRASE_FILE  the passphrase the backup was made with
#   RESTORE_DB              database name to restore into (matilda_restore_check); dropped first
#   KEEP_RESTORE=1          keep the restored database afterwards (to point a test API at it)
set -eu

dir="${1:?backup folder}"
stamp="${2:?backup stamp, e.g. 20261228T020000Z}"
: "${RESTORE_ADMIN_URL:?set RESTORE_ADMIN_URL}"
: "${BACKUP_PASSPHRASE_FILE:?set BACKUP_PASSPHRASE_FILE}"
db="${RESTORE_DB:-matilda_restore_check}"
case "$db" in *[!a-z0-9_]*) echo "RESTORE_DB: lower-case letters, digits and _ only" >&2; exit 1 ;; esac

started=$(date +%s)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

echo "1. Checking the files against their checksums"
(cd "$dir" && sha256sum --check --quiet "matilda-$stamp.sha256")

echo "2. Decrypting"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
  --decrypt --output "$work/db.dump" "$dir/matilda-$stamp.dump.gpg"

echo "3. Restoring into $db"
# The two roles the schema and its grants refer to; real passwords are set when the server goes live.
psql "$RESTORE_ADMIN_URL" -v ON_ERROR_STOP=1 -q <<SQL
SELECT 'CREATE ROLE matilda_owner NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'matilda_owner') \gexec
SELECT 'CREATE ROLE matilda_app NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'matilda_app') \gexec
DROP DATABASE IF EXISTS $db WITH (FORCE);
CREATE DATABASE $db OWNER matilda_owner;
SQL
target=$(printf '%s' "$RESTORE_ADMIN_URL" | sed -E "s#/[^/?]*(\?|$)#/$db\1#")
pg_restore --dbname="$target" --exit-on-error --jobs=4 "$work/db.dump"

echo "4. What the restored database holds"
psql "$target" -v ON_ERROR_STOP=1 -q -A -F ' ' -t <<'SQL'
SELECT 'migrations applied: ' || count(*) || ', last: ' || max(migration_name)
  FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;
SELECT 'migrations unfinished: ' || count(*) FROM _prisma_migrations WHERE finished_at IS NULL;
SELECT t || ': ' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I', t), false, true, '')))[1]::text
  FROM unnest(ARRAY['brand', 'product', 'customer', 'customer_order', 'payment', 'audit_log']) AS t
 WHERE to_regclass(format('%I', t)) IS NOT NULL;
SELECT 'newest audit entry: ' || coalesce(max(occurred_at)::text, 'none') FROM audit_log;
SQL

if [ -f "$dir/audit-seals-$stamp.tar.gz.gpg" ]; then
  mkdir -p "$work/seals"
  gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
    --decrypt "$dir/audit-seals-$stamp.tar.gz.gpg" | tar -xzf - -C "$work/seals"
  echo "   audit seals in the backup: $(ls "$work/seals" | grep -c '\.seal\.json$') days"
fi

if [ "${KEEP_RESTORE:-}" != "1" ]; then
  psql "$RESTORE_ADMIN_URL" -q -c "DROP DATABASE $db WITH (FORCE);"
fi
echo "Restore check passed in $(( $(date +%s) - started )) s."
