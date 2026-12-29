/**
 * CineFinder AI — Yuklama va stress-test skripti
 * Foydalanish: node scripts/loadtest.mjs --url http://127.0.0.1:4000/api/health --concurrency 50 --requests 500
 */

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const url = getArg('url', 'http://127.0.0.1:4000/api/health');
const concurrency = Math.max(1, Number(getArg('concurrency', '25')));
const totalRequests = Math.max(concurrency, Number(getArg('requests', '200')));

const latencies = [];
let completed = 0;
let okCount = 0;
let failCount = 0;
let status429 = 0;

async function worker(count) {
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    try {
      const res = await fetch(url);
      const ms = performance.now() - start;
      latencies.push(ms);
      if (res.status === 429) status429++;
      else if (res.ok) okCount++;
      else failCount++;
    } catch {
      failCount++;
    } finally {
      completed++;
    }
  }
}

console.log(`[LoadTest] URL: ${url}`);
console.log(`[LoadTest] Parallel oqimlar: ${concurrency}, Jami so'rovlar: ${totalRequests}`);

const startAll = performance.now();
const perWorker = Math.floor(totalRequests / concurrency);
const remainder = totalRequests % concurrency;
await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(perWorker + (i < remainder ? 1 : 0))));
const totalSec = (performance.now() - startAll) / 1000;

latencies.sort((a, b) => a - b);
const p = (pct) => (latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * pct))].toFixed(1) : '0');

console.log('\n--- NATIJALAR ---');
console.log(`Yakunlangan so'rovlar : ${completed}`);
console.log(`Muvaffaqiyatli (2xx) : ${okCount}`);
console.log(`Rate-limited (429)   : ${status429}`);
console.log(`Xatoliklar           : ${failCount}`);
console.log(`Umumiy vaqt          : ${totalSec.toFixed(2)} soniya`);
console.log(`O'tkazuvchanlik      : ${(completed / totalSec).toFixed(1)} req/s`);
console.log(`Kechikish p50        : ${p(0.5)} ms`);
console.log(`Kechikish p95        : ${p(0.95)} ms`);
console.log(`Kechikish p99        : ${p(0.99)} ms`);
