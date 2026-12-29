#!/usr/bin/env bash
set -euo pipefail

# CineFinder AI — 1 buyruq bilan serverga o'rnatish skripti (Ubuntu 22.04/24.04)
if ! command -v docker >/dev/null 2>&1; then
  echo "[Deploy] Docker o'rnatilmoqda..."
  curl -fsSL https://get.docker.com | sh
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[Deploy] .env fayli yaratildi. Iltimos .env ni to'ldiring va qayta ishga tushiring!"
  echo "  Kerakli qiymatlar: POSTGRES_PASSWORD, DATABASE_URL, TELEGRAM_BOT_TOKEN, ADMIN_TELEGRAM_ID, GEMINI_API_KEY, PUBLIC_APP_URL"
  exit 1
fi

echo "[Deploy] Xizmatlar yig'ilmoqda va ishga tushirilmoqda..."
docker compose up -d --build
docker compose ps
echo "[Deploy] Tayyor! API tekshiruvi: http://127.0.0.1:4000/api/health/ready"
