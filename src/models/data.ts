/**
 * Arknights API data models.
 *
 * Any field description prefixed with IDK means it's just a guess.
 *
 * There is no pydantic-equivalent runtime validation here — fields are assigned directly from
 * the raw JSON payload. `client` is threaded through every nested constructor call from the top,
 * so (unlike the python original) there's no need to patch it in after the fact.
 */

import type { CoreClient } from '../client.js';
import { BaseModel, type GameData, fixAmiyaRaw, parseTimestamp } from './base.js';

export class Avatar extends BaseModel {
    type: 'ASSISTANT' | 'ICON' | 'DEFAULT';
    id: string | null;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.type = raw.type ?? 'DEFAULT';
        this.id = raw.id ?? null;
    }
}

/** General user data. */
export class Status extends BaseModel {
    nickname: string;
    nickNumber: string;
    level: number;
    exp: number;
    socialPoint: number;
    gachaTicket: number;
    tenGachaTicket: number;
    instantFinishTicket: number;
    hggShard: number;
    lggShard: number;
    recruitLicense: number;
    progress: number;
    buyApRemainTimes: number;
    apLimitUpFlag: boolean;
    uid: string;
    flags: Record<string, boolean>;
    ap: number;
    maxAp: number;
    payDiamond: number;
    freeDiamond: number;
    diamondShard: number;
    gold: number;
    practiceTicket: number;
    lastRefreshTs: Date | null;
    lastApAddTime: Date | null;
    lastOnlineTs: Date | null;
    mainStageProgress: string | null;
    registerTs: Date | null;
    serverName: string;
    avatarId: string;
    resume: string;
    friendNumLimit: number;
    secretary: string;
    secretarySkinId: string;
    globalVoiceLan: string | null;
    avatar: Avatar | null;
    monthlySubscriptionStartTime: Date | null;
    monthlySubscriptionEndTime: Date | null;
    tipMonthlyCardExpire: Date | null;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.nickname = raw.nickName;
        this.nickNumber = String(raw.nickNumber);
        this.level = raw.level;
        this.exp = raw.exp;
        this.socialPoint = raw.socialPoint;
        this.gachaTicket = raw.gachaTicket;
        this.tenGachaTicket = raw.tenGachaTicket;
        this.instantFinishTicket = raw.instantFinishTicket;
        this.hggShard = raw.hggShard;
        this.lggShard = raw.lggShard;
        this.recruitLicense = raw.recruitLicense;
        this.progress = raw.progress;
        this.buyApRemainTimes = raw.buyApRemainTimes;
        this.apLimitUpFlag = raw.apLimitUpFlag;
        this.uid = raw.uid;
        this.flags = raw.flags;
        this.ap = raw.ap;
        this.maxAp = raw.maxAp;
        this.payDiamond = raw.payDiamond;
        this.freeDiamond = raw.freeDiamond;
        this.diamondShard = raw.diamondShard;
        this.gold = raw.gold;
        this.practiceTicket = raw.practiceTicket;
        this.lastRefreshTs = parseTimestamp(raw.lastRefreshTs);
        this.lastApAddTime = parseTimestamp(raw.lastApAddTime);
        this.lastOnlineTs = parseTimestamp(raw.lastOnlineTs);
        this.mainStageProgress = raw.mainStageProgress ?? null;
        this.registerTs = parseTimestamp(raw.registerTs);
        this.serverName = raw.serverName;
        this.avatarId = raw.avatarId;
        this.resume = raw.resume;
        this.friendNumLimit = raw.friendNumLimit;
        this.secretary = raw.secretary;
        this.secretarySkinId = raw.secretarySkinId;
        this.globalVoiceLan = raw.globalVoiceLan ?? null;
        this.avatar = raw.avatar ? new Avatar(client, raw.avatar) : null;
        this.monthlySubscriptionStartTime =
            raw.monthlySubscriptionStartTime != null ? parseTimestamp(raw.monthlySubscriptionStartTime) : null;
        this.monthlySubscriptionEndTime =
            raw.monthlySubscriptionEndTime != null ? parseTimestamp(raw.monthlySubscriptionEndTime) : null;
        this.tipMonthlyCardExpire = raw.tipMonthlyCardExpire != null ? parseTimestamp(raw.tipMonthlyCardExpire) : null;
    }

    /**
     * Current sanity, estimated from the last time the server recalculated it.
     *
     * AP regenerates at 1 per 6 minutes. This intentionally diverges from the python original, which
     * computed `lastCalculation - now` (a negative elapsed time) and therefore *subtracted* regen
     * instead of adding it — a sign bug. Here elapsed time is `now - lastCalculation`, floored to
     * whole AP and capped at maxAp so the estimate can't exceed the sanity cap.
     */
    get currentAp(): number {
        // AP above maxAp (from potions/level-ups) does not regenerate and must not be clamped down.
        if (this.ap >= this.maxAp) {
            return this.ap;
        }

        const lastRefresh = this.lastRefreshTs?.getTime() ?? 0;
        const lastAdd = this.lastApAddTime?.getTime() ?? 0;
        const lastCalculation = Math.max(lastRefresh, lastAdd);
        const sinceCalculationMs = Date.now() - lastCalculation;
        const apAddAmount = Math.floor(sinceCalculationMs / (6 * 60 * 1000));
        return Math.min(this.ap + apAddAmount, this.maxAp);
    }

    /** Basic item inventory. These are not shown in the inventory object. */
    get basicItemInventory(): Record<string, number> {
        return {
            SOCIAL_PT: this.socialPoint,
            AP_GAMEPLAY: this.ap,
            '4001': this.gold,
            '4002': this.payDiamond + this.freeDiamond,
            '4003': this.diamondShard,
            '4004': this.hggShard,
            '4005': this.lggShard,
            '5001': this.exp,
            '6001': this.practiceTicket,
            '7001': this.recruitLicense,
            '7002': this.instantFinishTicket,
            '7003': this.gachaTicket,
            '7004': this.tenGachaTicket,
        };
    }
}

export class SquadSlot extends BaseModel {
    charInstId: number;
    skillIndex: number;
    currentEquip: string | null;
    tmpl: Record<string, GameData>;
    variations: Record<string, SquadSlot>;

    constructor(client: CoreClient, rawInput: any) {
        super(client);
        const { raw, variations } = fixAmiyaRaw(rawInput, (r) => new SquadSlot(client, r));

        this.charInstId = raw.charInstId;
        this.skillIndex = raw.skillIndex;
        this.currentEquip = raw.currentEquip ?? null;
        this.tmpl = raw.tmpl ?? {};
        this.variations = variations;
    }
}

export class Squads extends BaseModel {
    squadId: string;
    name: string;
    slots: Array<SquadSlot | null>;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.squadId = raw.squadId;
        this.name = raw.name;
        this.slots = (raw.slots as any[]).map((slot) => (slot ? new SquadSlot(client, slot) : null));
    }
}

export class Skill extends BaseModel {
    skillId: string;
    unlock: boolean;
    state: boolean;
    specializeLevel: number;
    completeUpgradeTime: Date | null;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.skillId = raw.skillId;
        this.unlock = raw.unlock;
        this.state = raw.state;
        this.specializeLevel = raw.specializeLevel;
        this.completeUpgradeTime = raw.completeUpgradeTime != null ? parseTimestamp(raw.completeUpgradeTime) : null;
    }

    /** Static data for this skill. */
    get static(): GameData {
        return this.client.assets.getSkill(this.skillId);
    }
}

export class Equip extends BaseModel {
    hide: boolean;
    locked: boolean;
    level: number;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.hide = raw.hide;
        this.locked = raw.locked;
        this.level = raw.level;
    }
}

export class Character extends BaseModel {
    instId: number;
    charId: string;
    favorPoint: number;
    potentialRank: number;
    mainSkillLvl: number;
    skin: string;
    level: number;
    exp: number;
    evolvePhase: number;
    defaultSkillIndex: number;
    skills: Skill[];
    voiceLan: string;
    currentEquip: string | null;
    equip: Record<string, Equip>;
    starMark: boolean;
    tmpl: Record<string, GameData>;
    variations: Record<string, Character>;

    constructor(client: CoreClient, rawInput: any) {
        super(client);
        const { raw, variations } = fixAmiyaRaw(rawInput, (r) => new Character(client, r));

        this.instId = raw.instId;
        this.charId = raw.charId;
        this.favorPoint = raw.favorPoint;
        this.potentialRank = raw.potentialRank;
        this.mainSkillLvl = raw.mainSkillLvl;
        this.skin = raw.skinId ?? raw.skin;
        this.level = raw.level;
        this.exp = raw.exp;
        this.evolvePhase = raw.evolvePhase;
        this.defaultSkillIndex = raw.defaultSkillIndex;
        this.skills = (raw.skills as any[]).map((s) => new Skill(client, s));
        this.voiceLan = raw.voiceLan;
        this.currentEquip = raw.currentEquip ?? null;
        this.equip = Object.fromEntries(Object.entries(raw.equip ?? {}).map(([id, e]) => [id, new Equip(client, e)]));
        this.starMark = raw.starMark ?? false;
        this.tmpl = raw.tmpl ?? {};
        this.variations = variations;
    }

    /** Static data for this operator. */
    get static(): GameData {
        return this.client.assets.fullCharacterTable[this.charId];
    }

    /** Trust calculated from favor_point. */
    get trust(): number {
        return this.client.assets.calculateTrustLevel(this.favorPoint);
    }
}

export class CharGroup extends BaseModel {
    favorPoint: number;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.favorPoint = raw.favorPoint;
    }

    get trust(): number {
        return this.client.assets.calculateTrustLevel(this.favorPoint);
    }
}

export class Troops extends BaseModel {
    curCharInstId: number;
    curSquadCount: number;
    squads: Record<string, Squads>;
    chars: Record<string, Character>;
    charGroup: Record<string, CharGroup>;
    charMission: Record<string, Record<string, number>>;
    addon: GameData;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.curCharInstId = raw.curCharInstId;
        this.curSquadCount = raw.curSquadCount;
        this.squads = Object.fromEntries(
            Object.entries(raw.squads ?? {}).map(([id, s]) => [id, new Squads(client, s)]),
        );
        this.chars = Object.fromEntries(
            Object.entries(raw.chars ?? {}).map(([id, c]) => [id, new Character(client, c)]),
        );
        this.charGroup = Object.fromEntries(
            Object.entries(raw.charGroup ?? {}).map(([id, c]) => [id, new CharGroup(client, c)]),
        );
        this.charMission = raw.charMission ?? {};
        this.addon = raw.addon ?? {};
    }
}

export class Skins extends BaseModel {
    characterSkins: Record<string, boolean>;
    skinTs: Record<string, Date | null>;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.characterSkins = raw.characterSkins;
        this.skinTs = Object.fromEntries(
            Object.entries(raw.skinTs ?? {}).map(([id, ts]) => [id, parseTimestamp(ts as number)]),
        );
    }
}

export class AssistChar extends BaseModel {
    charInstId: number;
    skillIndex: number;
    currentEquip: string | null;
    tmpl: Record<string, GameData>;
    variations: Record<string, AssistChar>;

    constructor(client: CoreClient, rawInput: any) {
        super(client);
        const { raw, variations } = fixAmiyaRaw(rawInput, (r) => new AssistChar(client, r));

        this.charInstId = raw.charInstId;
        this.skillIndex = raw.skillIndex;
        this.currentEquip = raw.currentEquip ?? null;
        this.tmpl = raw.tmpl ?? {};
        this.variations = variations;
    }
}

export class Social extends BaseModel {
    assistCharList: Array<AssistChar | null>;
    yesterdayReward: GameData;
    yCrisisSs: string;
    yCrisisV2Ss: string;
    medalBoard: GameData;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.assistCharList = (raw.assistCharList as any[]).map((c) => (c ? new AssistChar(client, c) : null));
        this.yesterdayReward = raw.yesterdayReward;
        this.yCrisisSs = raw.yCrisisSs;
        this.yCrisisV2Ss = raw.yCrisisV2Ss;
        this.medalBoard = raw.medalBoard ?? {};
    }
}

export class ConsumableExpire extends BaseModel {
    ts: Date | null;
    count: number;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.ts = raw.ts != null ? parseTimestamp(raw.ts) : null;
        this.count = raw.count;
    }
}

export class Stage extends BaseModel {
    stageId: string;
    completeTimes: number;
    startTimes: number;
    practiceTimes: number;
    state: number;
    hasBattleReplay: number;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.stageId = raw.stageId;
        this.completeTimes = raw.completeTimes;
        this.startTimes = raw.startTimes;
        this.practiceTimes = raw.practiceTimes;
        this.state = raw.state;
        this.hasBattleReplay = raw.hasBattleReplay;
    }
}

export class Dungeon extends BaseModel {
    stages: Record<string, Stage>;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.stages = Object.fromEntries(Object.entries(raw.stages ?? {}).map(([id, s]) => [id, new Stage(client, s)]));
    }
}

export class GachaNewbee extends BaseModel {
    openFlag: number;
    cnt: number;
    poolId: string;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.openFlag = raw.openFlag;
        this.cnt = raw.cnt;
        this.poolId = raw.poolId;
    }
}

export class GachaNormal extends BaseModel {
    cnt: number;
    maxCnt: number;
    rarity: number;
    avail: boolean;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.cnt = raw.cnt;
        this.maxCnt = raw.maxCnt;
        this.rarity = raw.rarity;
        this.avail = raw.avail;
    }
}

export class GachaLimit extends BaseModel {
    leastFree: number;
    poolCnt: number | null;
    recruitedFreeChar: boolean | null;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.leastFree = raw.leastFree;
        this.poolCnt = raw.poolCnt ?? null;
        this.recruitedFreeChar = raw.recruitedFreeChar ?? null;
    }
}

export class GachaFesClassic extends BaseModel {
    upChar: Record<string, string[]>;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.upChar = raw.upChar;
    }
}

export class Gacha extends BaseModel {
    newbee: GachaNewbee;
    normal: Record<string, GachaNormal>;
    limit: Record<string, GachaLimit>;
    fesClassic: Record<string, GachaFesClassic>;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.newbee = new GachaNewbee(client, raw.newbee);
        this.normal = Object.fromEntries(
            Object.entries(raw.normal ?? {}).map(([id, g]) => [id, new GachaNormal(client, g)]),
        );
        this.limit = Object.fromEntries(
            Object.entries(raw.limit ?? {}).map(([id, g]) => [id, new GachaLimit(client, g)]),
        );
        this.fesClassic = Object.fromEntries(
            Object.entries(raw.fesClassic ?? {}).map(([id, g]) => [id, new GachaFesClassic(client, g)]),
        );
    }
}

/** User sync data. Not fully modeled. */
export class User extends BaseModel {
    status: Status;
    troop: Troops;
    skin: Skins;
    social: Social;
    consumable: Record<string, Record<string, ConsumableExpire>>;
    inventory: Record<string, number>;
    dungeon: Dungeon;
    gacha: Gacha;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.status = new Status(client, raw.status);
        this.troop = new Troops(client, raw.troop);
        this.skin = new Skins(client, raw.skin);
        this.social = new Social(client, raw.social);
        this.consumable = Object.fromEntries(
            Object.entries(raw.consumable ?? {}).map(([itemId, byIndex]) => [
                itemId,
                Object.fromEntries(
                    Object.entries(byIndex as Record<string, any>).map(([idx, c]) => [
                        idx,
                        new ConsumableExpire(client, c),
                    ]),
                ),
            ]),
        );
        this.inventory = raw.inventory;
        this.dungeon = new Dungeon(client, raw.dungeon);
        this.gacha = new Gacha(client, raw.gacha);
    }
}
