#!/usr/bin/env bash
set -euo pipefail

# CineFinder AI — PostgreSQL backup tiklash skripti
if [ $# -lt 1 ]; then
  echo "Foydalanish: ./scripts/restore.sh <backup_file.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
CONTAINER_NAME="${PG_CONTAINER:-cinefinder-ai-postgres-1}"
DB_NAME="${POSTGRES_DB:-cinefinder_ai}"
DB_USER="${POSTGRES_USER:-cinefinder}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Xatolik: $BACKUP_FILE topilmadi"
  exit 1
fi

echo "[Restore] $BACKUP_FILE dan tiklanmoqda..."
gunzip -c "$BACKUP_FILE" | docker exec -i "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME"
echo "[Restore] Tiklash muvaffaqiyatli yakunlandi."
