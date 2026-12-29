import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { signTelegramInitDataForTest, verifyTelegramInitData } from '../src/security/telegramAuth.js';
import { BOT_START_MESSAGE } from '../src/services/telegramBotService.js';

const TEST_TOKEN = '123456789:TEST_BOT_TOKEN_FOR_VERIFICATION_ONLY_ABCDEFG';
const ADMIN_ID = '777000111';
const USER_ID = '888222333';

describe('Telegram Mini App initData Verification', () => {
  it('accepts validly signed admin initData and grants isAdmin=true only to ADMIN_TELEGRAM_ID', () => {
    const signed = signTelegramInitDataForTest(
      { id: ADMIN_ID, username: 'zoirbek7', first_name: 'Zoirbek' },
      TEST_TOKEN
    );
    const res = verifyTelegramInitData(signed, { botToken: TEST_TOKEN, expectedAdminId: ADMIN_ID });
    assert.equal(res.valid, true);
    assert.equal(res.isAdmin, true);
    assert.equal(res.user?.username, 'zoirbek7');
  });

  it('accepts validly signed regular user initData with isAdmin=false', () => {
    const signed = signTelegramInitDataForTest(
      { id: USER_ID, username: 'regular_user', first_name: 'Ali' },
      TEST_TOKEN
    );
    const res = verifyTelegramInitData(signed, { botToken: TEST_TOKEN, expectedAdminId: ADMIN_ID });
    assert.equal(res.valid, true);
    assert.equal(res.isAdmin, false);
    assert.equal(res.user?.id, USER_ID);
  });

  it('rejects tampered initData signature', () => {
    const signed = signTelegramInitDataForTest(
      { id: USER_ID, username: 'hacker', first_name: 'Evil' },
      TEST_TOKEN
    );
    const tampered = signed.replace(USER_ID, ADMIN_ID);
    const res = verifyTelegramInitData(tampered, { botToken: TEST_TOKEN, expectedAdminId: ADMIN_ID });
    assert.equal(res.valid, false);
    assert.equal(res.isAdmin, false);
    assert.equal(res.reason, 'invalid_signature');
  });

  it('rejects expired initData', () => {
    const oldDate = Math.floor(Date.now() / 1000) - 100_000;
    const signed = signTelegramInitDataForTest(
      { id: ADMIN_ID, username: 'zoirbek7', first_name: 'Zoirbek' },
      TEST_TOKEN,
      oldDate
    );
    const res = verifyTelegramInitData(signed, {
      botToken: TEST_TOKEN,
      expectedAdminId: ADMIN_ID,
      maxAgeSeconds: 3600,
    });
    assert.equal(res.valid, false);
    assert.equal(res.reason, 'expired');
  });

  it('rejects missing initData', () => {
    const res = verifyTelegramInitData('', { botToken: TEST_TOKEN, expectedAdminId: ADMIN_ID });
    assert.equal(res.valid, false);
    assert.equal(res.reason, 'missing');
  });
});

describe('Bot start welcome message', () => {
  it('matches exact requested Uzbek welcome text', () => {
    assert.equal(
      BOT_START_MESSAGE,
      `🎬 CineFinder AI'ga xush kelibsiz!\n\nXohlagan kinongizni bizning botimizda topishingiz mumkin! 😊\n\nKino skrinshoti, videosi yoki voqeasini yuboring — sun’iy intellekt sizga kinoni topishga yordam beradi.`
    );
  });
});
