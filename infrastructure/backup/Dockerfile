# The backup and restore-check tools (Phase 10 step 10.6): the PostgreSQL 17 client tools and gpg.
#   docker build -t matilda-backup infrastructure/backup
FROM postgres:17-alpine
RUN apk add --no-cache gnupg coreutils
COPY backup.sh restore-check.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/restore-check.sh
USER postgres
ENTRYPOINT []
CMD ["backup.sh"]
