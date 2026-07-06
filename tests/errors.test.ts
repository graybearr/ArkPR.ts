/** Error hierarchy and message tests. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    BaseArkprtsError,
    NotLoggedInError,
    ArkPrtsError,
    GameServerError,
    GeetestError,
    InvalidStatusError,
    InvalidContentTypeError,
} from '../dist/errors.js';

test('NotLoggedInError carries its default message and error chain', () => {
    const e = new NotLoggedInError();
    assert.ok(e instanceof BaseArkprtsError);
    assert.ok(e instanceof Error);
    assert.equal(e.message, 'Not logged in.');
    assert.equal(e.name, 'NotLoggedInError');
});

test('ArkPrtsError embeds result code and payload in the message', () => {
    const e = new ArkPrtsError({ result: 1, foo: 'bar' });
    assert.ok(e instanceof BaseArkprtsError);
    assert.match(e.message, /^\[1\] /);
    assert.match(e.message, /"foo":"bar"/);
    assert.deepEqual(e.data, { result: 1, foo: 'bar' });
});

test('GameServerError extracts fields with defaults and parses info json', () => {
    const e = new GameServerError({
        error: 'boom',
        statusCode: 403,
        code: 7,
        msg: 'nope',
        info: JSON.stringify({ retry: false }),
    });
    assert.ok(e instanceof ArkPrtsError);
    assert.equal(e.error, 'boom');
    assert.equal(e.statusCode, 403);
    assert.equal(e.code, 7);
    assert.equal(e.msg, 'nope');
    assert.deepEqual(e.info, { retry: false });
});

test('GameServerError applies defaults when optional fields are missing', () => {
    const e = new GameServerError({ error: 'x' });
    assert.equal(e.statusCode, 400);
    assert.equal(e.code, 0);
    assert.equal(e.msg, '');
    assert.deepEqual(e.info, {});
});

test('GeetestError pulls challenge and gt out of the captcha payload', () => {
    const e = new GeetestError({ result: 1, captcha: { challenge: 'c1', gt: 'g1' } });
    assert.equal(e.challenge, 'c1');
    assert.equal(e.gt, 'g1');
});

test('InvalidStatusError prefixes the message with the status', () => {
    const e = new InvalidStatusError(502, { result: 5 });
    assert.equal(e.status, 502);
    assert.match(e.message, /^\[502\] /);
});

test('InvalidContentTypeError keeps the raw content', () => {
    const e = new InvalidContentTypeError('<html>oops</html>');
    assert.equal(e.content, '<html>oops</html>');
    assert.equal(e.message, 'Invalid content type.');
});
