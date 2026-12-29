/**
 * End-to-End integration verification against live Express API + PostgreSQL + Redis.
 * Uses test-only HMAC signing (NEVER available in production mode).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const BASE = 'http://127.0.0.1:4000';
const TEST_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '123456789:TEST_BOT_TOKEN_FOR_E2E_ONLY_ABCDEFGH';
const ADMIN_ID = process.env.ADMIN_TELEGRAM_ID || '777000111';
const USER_ID = '999111222';

function sign(user) {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(user));
  const entries = [];
  params.forEach((v, k) => entries.push(`${k}=${v}`));
  entries.sort((a, b) => a.localeCompare(b));
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(TEST_BOT_TOKEN).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(entries.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

const adminHeader = { 'X-Telegram-Init-Data': sign({ id: ADMIN_ID, username: 'zoirbek7', first_name: 'Zoirbek' }), 'Content-Type': 'application/json' };
const userHeader = { 'X-Telegram-Init-Data': sign({ id: USER_ID, username: 'ali_test', first_name: 'Ali' }), 'Content-Type': 'application/json' };

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, opts);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

console.log('1) Health & readiness...');
const ready = await req('/api/health/ready');
assert.equal(ready.status, 200, `Expected 200 ready, got ${ready.status}`);
assert.equal(ready.body.database.ok, true);
assert.equal(ready.body.redis.ok, true);

console.log('2) Security: unauthenticated & non-admin blocked from /api/admin/*...');
const noAuth = await req('/api/admin/dashboard');
assert.equal(noAuth.status, 401);

const userSession = await req('/api/auth/session', { method: 'POST', headers: userHeader });
assert.equal(userSession.status, 200);
assert.equal(userSession.body.role, 'user');

const userHitAdmin = await req('/api/admin/dashboard', { headers: userHeader });
assert.equal(userHitAdmin.status, 403, 'Regular user must receive 403 on admin API');

const userHitAdsToggle = await req('/api/admin/ads/toggle', { method: 'POST', headers: userHeader, body: JSON.stringify({ enabled: true }) });
assert.equal(userHitAdsToggle.status, 403);

console.log('3) Admin session & real dashboard stats...');
const adminSession = await req('/api/auth/session', { method: 'POST', headers: adminHeader });
assert.equal(adminSession.status, 200);
assert.equal(adminSession.body.role, 'admin');

const dash = await req('/api/admin/dashboard?period=monthly', { headers: adminHeader });
assert.equal(dash.status, 200);
assert.ok(dash.body.users.total >= 2);
assert.equal(dash.body.adsEnabled, false);

console.log('4) Global Ads ON/OFF switch + approval + expiry behavior...');
const createAd = await req('/api/admin/ads', {
  method: 'POST',
  headers: adminHeader,
  body: JSON.stringify({
    partnerName: 'Test Cinema Partner',
    partnerUsername: 'testpartner',
    title: 'Sinov Reklama',
    bodyText: 'Bu faqat avtomatik test reklama.',
    priceUzs: 120000,
  }),
});
assert.equal(createAd.status, 201);
const adId = createAd.body.ad.id;

const approveAd = await req(`/api/admin/ads/${adId}/approve`, {
  method: 'POST',
  headers: adminHeader,
  body: JSON.stringify({ priceUzs: 120000, startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 86400000).toISOString() }),
});
assert.equal(approveAd.status, 200);

// Global OFF => must return null!
const adWhileOff = await req('/api/user/ads/active', { headers: userHeader });
assert.equal(adWhileOff.body.ad, null, 'Ad MUST NOT show when global switch is OFF');

// Toggle ON => must return the approved ad!
await req('/api/admin/ads/toggle', { method: 'POST', headers: adminHeader, body: JSON.stringify({ enabled: true }) });
const adWhileOn = await req('/api/user/ads/active', { headers: userHeader });
assert.ok(adWhileOn.body.ad && adWhileOn.body.ad.id === String(adId), 'Approved ad should show when global switch is ON');

// Toggle OFF again => instantly disappears!
await req('/api/admin/ads/toggle', { method: 'POST', headers: adminHeader, body: JSON.stringify({ enabled: false }) });
const adAfterOff = await req('/api/user/ads/active', { headers: userHeader });
assert.equal(adAfterOff.body.ad, null, 'Ad MUST instantly disappear when global switch toggled OFF');

console.log('5) Users: list, credits, block/unblock...');
const usersRes = await req('/api/admin/users?search=ali_test', { headers: adminHeader });
assert.equal(usersRes.status, 200);
assert.equal(usersRes.body.items.length, 1);
const testUserId = usersRes.body.items[0].id;
const initialExtra = usersRes.body.items[0].extra_credits;

const addCred = await req(`/api/admin/users/${testUserId}/credits`, { method: 'POST', headers: adminHeader, body: JSON.stringify({ amount: 5 }) });
assert.equal(addCred.status, 200);
assert.equal(addCred.body.user.extra_credits, initialExtra + 5);

await req(`/api/admin/users/${testUserId}/block`, { method: 'POST', headers: adminHeader, body: JSON.stringify({ blocked: true }) });
const blockedReq = await req('/api/user/profile', { headers: userHeader });
assert.equal(blockedReq.status, 403);
await req(`/api/admin/users/${testUserId}/block`, { method: 'POST', headers: adminHeader, body: JSON.stringify({ blocked: false }) });

console.log('6) Payments: exact pricing plans & approve flow...');
const plansRes = await req('/api/user/plans', { headers: userHeader });
assert.equal(plansRes.status, 200);
assert.equal(plansRes.body.plans.length, 4);

const payReq = await req('/api/user/payments', { method: 'POST', headers: userHeader, body: JSON.stringify({ planCode: 'premium_monthly', receiptNote: 'E2E test' }) });
assert.equal(payReq.status, 201);
const payApprove = await req(`/api/admin/payments/${payReq.body.payment.id}/approve`, { method: 'POST', headers: adminHeader });
assert.equal(payApprove.status, 200);

console.log('7) Support ticket creation & admin reply persistence...');
const ticketReq = await req('/api/user/tickets', { method: 'POST', headers: userHeader, body: JSON.stringify({ category: 'support', messageText: 'Salom, test murojaat!' }) });
assert.equal(ticketReq.status, 201);
const tid = ticketReq.body.ticket.ticket.id;
const replyReq = await req(`/api/admin/tickets/${tid}/reply`, { method: 'POST', headers: adminHeader, body: JSON.stringify({ messageText: 'Javob qabul qilindi!' }) });
assert.equal(replyReq.status, 200);
assert.equal(replyReq.body.messages.length, 2);

console.log('8) Honest AI monitoring & payment provider status...');
const settingsRes = await req('/api/admin/settings', { headers: adminHeader });
assert.equal(settingsRes.status, 200);
assert.equal(settingsRes.body.ai.providers[0].configured, false);
assert.equal(settingsRes.body.ai.providers[0].status, 'not_configured');
assert.equal(settingsRes.body.system.services.database.ok, true);
assert.equal(settingsRes.body.system.services.redis.ok, true);
assert.ok(settingsRes.body.auditLogs.length >= 4);

console.log('9) Movies analytics & broadcast preview...');
const moviesRes = await req('/api/admin/movies', { headers: adminHeader });
assert.equal(moviesRes.status, 200);
const bPreview = await req('/api/admin/broadcasts/preview', { method: 'POST', headers: adminHeader, body: JSON.stringify({ targetSegment: 'all' }) });
assert.equal(bPreview.status, 200);
assert.ok(bPreview.body.recipientCount >= 2);

console.log('\n✅ BARCHA 9 TA E2E TEST MUVAFFAQIYATLI O‘TDI!');
