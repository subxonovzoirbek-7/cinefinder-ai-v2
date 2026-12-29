# CineFinder AI — Telegram Mini App & Maxfiy Admin Panel

**CineFinder AI** — skrinshot, video yoki kino voqeasi tasviri orqali filmlarni sun’iy intellekt yordamida topuvchi Telegram Mini App va Telegram Bot platformasi.

**Admin Panel alohida sayt emas** — u CineFinder AI Telegram Mini App ichida maxsus maxfiy admin rejimida ishlaydi va **faqat `@zoirbek7` (serverda belgilangan `ADMIN_TELEGRAM_ID`)** uchun ochiladi.

---

## Brend va Logotip

Logotip fayllari [frontend/public/brand](file:///home/antigravity/cinefinder-ai/frontend/public/brand) papkasida joylashgan:
- `cinefinder-icon.svg` — Ilova ikonasi va Telegram bot avatari uchun (kino kadr burchaklari + qidiruv linzasi + play prizmasi + AI uchquni).
- `cinefinder-wordmark.svg` — Mini App va brend materiallari uchun gorizontal logotip.

---

## Xavfsizlik Arxitekturasi

1. **Telegram `initData` HMAC-SHA256 tekshiruvi** ([telegramAuth.ts](file:///home/antigravity/cinefinder-ai/backend/src/security/telegramAuth.ts)): har bir API so‘rovda `X-Telegram-Init-Data` imzosi serverda `WebAppData` + `TELEGRAM_BOT_TOKEN` orqali `crypto.timingSafeEqual` bilan tekshiriladi va `auth_date` muddati nazorat qilinadi.
2. **Admin maxfiyligi**: Oddiy foydalanuvchilar Admin menyusi, tugmalari yoki statistikalarini ko‘rmaydi. Barcha `/api/admin/*` endpointlari `requireAdmin` middleware bilan himoyalangan (ruxsatsiz so‘rovlar `401` / `403` qaytaradi).
3. **Audit jurnali**: Har bir admin amali `admin_audit_logs` jadvalida saqlanadi.
4. **Rate-limiting**: Redis asosida so‘rovlar cheklanadi (spam va ortiqcha yuklamadan himoya).
5. **Maxfiy kalitlar**: `TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL` faqat serverdagi `.env` muhitida saqlanadi, frontend kodiga yozilmaydi.

---

## Admin Panelning 8 ta Bo‘limi

1. **Bosh sahifa** — Real PostgreSQL statistikasi, kunlik/haftalik/oylik/umumiy filtr, 6 ta asosiy KPI karta, qidiruv turlari (rasm/video/voqea), eng mashhur kinolar, daromad va o‘sish grafiklari.
2. **Foydalanuvchilar** — Telegram ID / username bo‘yicha qidirish, tarif va qolgan limitni ko‘rish, qo‘shimcha qidiruv qo‘shish, bloklash/blokdan chiqarish, qidiruv tarixini ko‘rish.
3. **Kino qidiruvlari** — Eng ko‘p qidirilgan kinolar (posterlar bilan), topilgan/topilmagan tahlil, sana va qidiruv turi filtrlari.
4. **Premium va to‘lovlar** — Tariflar (`Bepul: kuniga 5`, `5 ta qo‘shimcha: 5 000 so‘m`, `10 ta qo‘shimcha: 10 000 so‘m`, `Premium: oyiga 50 000 so‘m / kuniga 55 ta`), to‘lovlarni tasdiqlash/rad etish, Premium berish/bekor qilish.
5. **Kelgan murojaatlar** — Foydalanuvchi va hamkorlardan kelgan murojaatlarni ko‘rish, yozishmalar tarixi va Telegram Bot API orqali javob yuborish.
6. **Xabarnomalar (Broadcast)** — Matn, rasm, video va tugmali xabarlarni Barcha / Premium / Bepul auditoriyaga navbat va tezlik cheklovi (rate-limit) bilan yuborish, oldindan ko‘rish va jonli jarayon kuzatuvi.
7. **Reklama boshqaruvi** — Katta global **ON / OFF** kaliti (bazada + Redis keshda saqlanadi va bir zumda bot hamda Mini App’ni boshqaradi), buyurtmalarni ko‘rish, media preview, narx belgilash, tasdiqlash/rad etish, muddat tugagach avtomatik to‘xtatish va daromad hisobi.
8. **Sozlamalar va Monitoring** — Gemini API va zaxira AI provayderlar holati, xatolar, javob vaqti, limit ogohlantirishlari, server CPU/RAM/Disk, PostgreSQL, Redis, navbatlar uzunligi, vaqtinchalik fayllarni tozalash va audit jurnali.

---

## Halollik va Kengaytirish Eslatmalari

- **Soxta statistika yo‘q**: Barcha ko‘rsatkichlar haqiqiy PostgreSQL bazasidan olinadi; ma’lumot bo‘lmaganida `0` va bo‘sh holat ko‘rsatiladi.
- **To‘lov provayderi**: Hozirda avtomatik to‘lov provayderi (Click/Payme/Uzum) ulanmagan va ishlayotgandek ko‘rsatilmaydi. Arxitektura tayyorlangan; hozirda to‘lovlar admin tomonidan qo‘lda tasdiqlanadi.
- **Zaxira AI**: Faqat haqiqatan sozlangan va tegishli turdagi (rasm/video/matn) vazifani qo‘llab-quvvatlaydigan provayder ishlatiladi.
- **50 000+ obunachiga kengayish**: Arxitektura PostgreSQL indekslari, Redis kesh va BullMQ navbatlari bilan qurilgan. Biroq 50 000 obunachi yuklamasi yetarli server resurslari va haqiqiy yuklama sinovlari (`scripts/loadtest.mjs`) bilan tasdiqlanmaguncha kafolatlangan deb hisoblanmaydi.

---

## Serverga Joylashtirish (Docker Compose)

```bash
cp .env.example .env
# .env ichida TELEGRAM_BOT_TOKEN, ADMIN_TELEGRAM_ID, GEMINI_API_KEY va POSTGRES_PASSWORD ni to'ldiring
docker compose up -d --build
```

Xizmatlar:
- `postgres` — PostgreSQL 16 (avtomatik migratsiya `api` ishga tushishida bajariladi)
- `redis` — Redis 7 (kesh, rate-limiting va BullMQ navbatlari)
- `api` — Express API serveri (`:4000`)
- `worker` — BullMQ fonda ishlovchi jarayon (broadcast, reklama muddati tugatish, media tozalash)
- `bot` — Telegram Bot (`/start`, qidiruv, murojaatlar, reklama ON/OFF)
- `web` — Nginx orqali xizmat qiluvchi React Telegram Mini App (`:8080`)

## Backup va Yuklama Sinovi

```bash
# Zaxira nusxa olish
chmod +x scripts/backup.sh scripts/restore.sh
./scripts/backup.sh

# Tiklash
./scripts/restore.sh ./backups/cinefinder_YYYYMMDD_HHMMSS.sql.gz

# Yuklama sinovi (stress-test)
node scripts/loadtest.mjs --url http://127.0.0.1:4000/api/health --concurrency 50 --requests 500
```
