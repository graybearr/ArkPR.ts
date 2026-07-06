/** Model helper tests: timestamp parsing, currentAp regen, amiya flattening. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseTimestamp, fixAmiyaRaw } from '../dist/models/base.js';
import { dataModels } from '../dist/models/index.js';

function makeStatus(fields: Record<string, unknown>): any {
    const base = {
        nickName: 'Doctor',
        nickNumber: '1',
        level: 1,
        exp: 0,
        socialPoint: 0,
        gachaTicket: 0,
        tenGachaTicket: 0,
        instantFinishTicket: 0,
        hggShard: 0,
        lggShard: 0,
        recruitLicense: 0,
        progress: 0,
        buyApRemainTimes: 0,
        apLimitUpFlag: false,
        uid: 'u',
        flags: {},
        ap: 0,
        maxAp: 135,
        payDiamond: 0,
        freeDiamond: 0,
        diamondShard: 0,
        gold: 0,
        practiceTicket: 0,
        lastRefreshTs: 0,
        lastApAddTime: 0,
        lastOnlineTs: 0,
        mainStageProgress: null,
        registerTs: 0,
        serverName: 'Terra',
        avatarId: '0',
        resume: '',
        friendNumLimit: 0,
        secretary: '',
        secretarySkinId: '',
    };
    return new dataModels.Status(null as any, { ...base, ...fields });
}

test('parseTimestamp treats 0 and -1 as unset', () => {
    assert.equal(parseTimestamp(0), null);
    assert.equal(parseTimestamp(-1), null);
});

test('parseTimestamp converts unix seconds to a Date', () => {
    const d = parseTimestamp(1700000000);
    assert.ok(d instanceof Date);
    assert.equal(d!.getTime(), 1700000000 * 1000);
});

test('currentAp adds regen (1 per 6 min) instead of subtracting it', () => {
    const oneHourAgo = Math.floor(Date.now() / 1000) - 3600;
    const status = makeStatus({ ap: 100, maxAp: 135, lastApAddTime: oneHourAgo });
    // 60 minutes / 6 = 10 AP regenerated on top of 100.
    assert.equal(status.currentAp, 110);
});

test('currentAp caps regen at maxAp', () => {
    const oneDayAgo = Math.floor(Date.now() / 1000) - 86400;
    const status = makeStatus({ ap: 130, maxAp: 135, lastApAddTime: oneDayAgo });
    assert.equal(status.currentAp, 135);
});

test('currentAp does not clamp AP already over the cap', () => {
    const oneHourAgo = Math.floor(Date.now() / 1000) - 3600;
    const status = makeStatus({ ap: 200, maxAp: 135, lastApAddTime: oneHourAgo });
    assert.equal(status.currentAp, 200);
});

test('fixAmiyaRaw returns input unchanged when there is no tmpl', () => {
    const raw = { charId: 'char_002_amiya', level: 1 };
    const { raw: out, variations } = fixAmiyaRaw(raw, (r) => r);
    assert.equal(out, raw);
    assert.deepEqual(variations, {});
});

test('fixAmiyaRaw flattens the selected form and builds variations', () => {
    const raw = {
        charId: 'char_002_amiya',
        currentTmpl: 'guard',
        tmpl: {
            caster: { skillId: 'caster_skill' },
            guard: { skillId: 'guard_skill' },
        },
    };
    const { raw: out, variations } = fixAmiyaRaw(raw, (r) => r);
    assert.equal(out.charId, 'guard');
    assert.equal(out.skillId, 'guard_skill');
    assert.deepEqual(Object.keys(variations).sort(), ['caster', 'guard']);
    assert.equal((variations.caster as any).charId, 'caster');
});
