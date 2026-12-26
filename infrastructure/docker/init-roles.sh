#!/bin/sh
# Runs once, when the check database is first created: the same two roles as development
# (infrastructure/postgres/bootstrap.sql), with this run's passwords.
set -e
psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres \
  -v owner_pw="$MATILDA_OWNER_PASSWORD" -v app_pw="$MATILDA_APP_PASSWORD" \
  -f /bootstrap/bootstrap.sql
