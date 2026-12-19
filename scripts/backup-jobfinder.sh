#!/usr/bin/env bash
set -euo pipefail

ROOT="${JOBFINDER_ROOT:?Define JOBFINDER_ROOT}"
DATA_DIR="${DATA_DIR:?Define DATA_DIR}"
NODE24="${NODE24:?Define NODE24}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"

cd "$ROOT"
"$NODE24" apps/server/dist/backup.main.js

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="$DATA_DIR/backups/profile-$STAMP"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

if [[ -f "$DATA_DIR/cv/profile.json" ]]; then
  cp -p "$DATA_DIR/cv/profile.json" "$BACKUP_DIR/profile.json"
  chmod 600 "$BACKUP_DIR/profile.json"
fi
if [[ -f "$DATA_DIR/cv/photo.jpg" ]]; then
  cp -p "$DATA_DIR/cv/photo.jpg" "$BACKUP_DIR/photo.jpg"
  chmod 600 "$BACKUP_DIR/photo.jpg"
fi

# Retention runs only after a new database backup and profile snapshot completed.
mapfile -t OLD_DB < <(find "$DATA_DIR/backups" -mindepth 1 -maxdepth 1 -type d -name '????-??-*' -mtime "+$RETENTION_DAYS" | sort)
if [[ ${#OLD_DB[@]} -gt 1 ]]; then
  rm -rf -- "${OLD_DB[@]:0:${#OLD_DB[@]}-1}"
fi
mapfile -t OLD_PROFILE < <(find "$DATA_DIR/backups" -mindepth 1 -maxdepth 1 -type d -name 'profile-*' -mtime "+$RETENTION_DAYS" | sort)
if [[ ${#OLD_PROFILE[@]} -gt 1 ]]; then
  rm -rf -- "${OLD_PROFILE[@]:0:${#OLD_PROFILE[@]}-1}"
fi
