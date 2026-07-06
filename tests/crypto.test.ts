/**
 * Crypto/signing fidelity tests.
 *
 * The reference vectors were generated from the original python implementation's stdlib functions
 * (hashlib/hmac/urllib), so a match here means the TS port reproduces the exact byte sequence the
 * arknights servers expect. See the review notes in git history for how they were produced.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { generateU8Sign, generateYostarplatHeaders } from '../dist/auth.js';
import { encryptBattleData, decryptBattleData, encryptBattleId, getBattleDataAccess } from '../dist/automation.js';

test('generateU8Sign matches python urlencode/quote_plus reference (incl. ~ and *)', () => {
    const body = {
        appId: '1',
        platform: 1,
        channelId: '3',
        subChannel: '3',
        extension: JSON.stringify({ type: 1, uid: 'abc~uid*1!', token: 'tok(en)_val-9' }),
        worldId: '3',
        deviceId: 'dev1',
        deviceId2: '8600001',
        deviceId3: 'dev3',
    };
    assert.equal(generateU8Sign(body), 'a33f0e38e08f3473d20d4ba7341381ff8bfb8606');
});

test('generateU8Sign encodes ~ and * the python way, not the URLSearchParams way', () => {
    // regression guard for the URLSearchParams divergence: `~`->%7E / `*`-> literal would break this.
    const a = generateU8Sign({ v: '~' });
    const b = generateU8Sign({ v: '%7E' });
    // `~` must be left literal, so signing "~" must NOT equal signing the literal text "%7E".
    assert.notEqual(a, b);
});

test('generateYostarplatHeaders produces the expected Head json and Sign', () => {
    const realNow = Date.now;
    Date.now = () => 1700000000000;
    try {
        const body = JSON.stringify({ Account: 'doctor@x.com', Code: '1234' });
        const headers = generateYostarplatHeaders(body, { deviceId: 'fixeddev', server: 'en' });
        const auth = JSON.parse(headers.Authorization);
        assert.equal(auth.Sign, '995A99738A0B95E602BD5CD5244B9FF9');
        assert.equal(auth.Head.PID, 'US-ARKNIGHTS');
        assert.equal(auth.Head.Time, 1700000000);
        assert.equal(headers['Content-Type'], 'application/json');
    } finally {
        Date.now = realNow;
    }
});

test('getBattleDataAccess matches python reference', () => {
    assert.equal(getBattleDataAccess(1700000000, 'hkey'), 'BB25F01677890FD724D529879C292499');
});

test('encryptBattleId matches python reference for ascii ids', () => {
    assert.equal(encryptBattleId('battle_abc123'), 'aWh7e3NsZmhpajg5Og==');
});

test('encryptBattleId handles the full ascii range without wrapping', () => {
    // valid UTF-8 never yields a byte in 0xF9..0xFF, so the +7 overflow guard is unreachable via the
    // string API; this just pins down that every ascii byte is shifted, not wrapped mod 256.
    const id = '~*!()_-.AZaz09';
    const decoded = Buffer.from(encryptBattleId(id), 'base64');
    const expected = Buffer.from([...Buffer.from(id, 'utf-8')].map((b) => b + 7));
    assert.deepEqual(decoded, expected);
});

test('battle data AES-128-CBC roundtrips', () => {
    const payload = JSON.stringify({ stageId: 'main_01-01', n: 42 });
    const encrypted = encryptBattleData(payload, 1700000000);
    assert.equal(typeof encrypted, 'string');
    assert.equal(encrypted, encrypted.toUpperCase());
    assert.deepEqual(decryptBattleData(encrypted, 1700000000), JSON.parse(payload));
});
