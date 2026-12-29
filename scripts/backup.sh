#!/usr/bin/env bash
set -euo pipefail

# CineFinder AI — PostgreSQL avtomatik backup skripti
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
CONTAINER_NAME="${PG_CONTAINER:-cinefinder-ai-postgres-1}"
DB_NAME="${POSTGRES_DB:-cinefinder_ai}"
DB_USER="${POSTGRES_USER:-cinefinder}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
TARGET="${BACKUP_DIR}/cinefinder_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

echo "[Backup] PostgreSQL zaxira nusxasi olinmoqda -> $TARGET"
docker exec "$CONTAINER_NAME" pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$TARGET"

echo "[Backup] Eski backup fayllari tozalanmoqda (>${RETENTION_DAYS} kun)..."
find "$BACKUP_DIR" -name "cinefinder_*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete

echo "[Backup] Muvaffaqiyatli yakunlandi: $(du -h "$TARGET" | cut -f1)"
