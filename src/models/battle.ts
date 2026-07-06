/**
 * Arknights API battle models.
 *
 * Any field description prefixed with IDK means it's just a guess.
 */

import type { CoreClient } from '../client.js';
import { BaseModel, type GameData, fixAmiyaRaw, parseTimestamp } from './base.js';

function parseFlexibleDate(value: unknown): Date {
    if (typeof value === 'number') {
        return new Date(value * 1000);
    }
    return new Date(value as string);
}

/** Battle metadata shown for annihilation. */
export class Metadata extends BaseModel {
    standardPlayTime: number;
    gameResult: boolean;
    saveTime: Date;
    remainingCost: number;
    remainingLifePoint: number;
    killedEnemiesCnt: number;
    missedEnemiesCnt: number;
    levelId: string;
    stageId: string;
    validKilledEnemiesCnt: number;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.standardPlayTime = raw.standardPlayTime;
        this.gameResult = raw.gameResult;
        this.saveTime = parseFlexibleDate(raw.saveTime);
        this.remainingCost = raw.remainingCost;
        this.remainingLifePoint = raw.remainingLifePoint;
        this.killedEnemiesCnt = raw.killedEnemiesCnt;
        this.missedEnemiesCnt = raw.missedEnemiesCnt;
        this.levelId = raw.levelId;
        this.stageId = raw.stageId;
        this.validKilledEnemiesCnt = raw.validKilledEnemiesCnt;
    }
}

/** Character taken to the squad. */
export class Character extends BaseModel {
    charInstId: number;
    skinId: string;
    tmplId: string | null;
    skillId: string;
    skillIndex: number;
    skillLvl: number;
    level: number;
    phase: number;
    potentialRank: number;
    favorBattlePhase: number;
    isAssistChar: boolean;
    uniequipId: string;
    uniequipLevel: number;
    tmpl: Record<string, GameData>;
    variations: Record<string, Character>;

    constructor(client: CoreClient, rawInput: any) {
        super(client);
        const { raw, variations } = fixAmiyaRaw(rawInput, (r) => new Character(client, r));

        this.charInstId = raw.charInstId;
        this.skinId = raw.skinId;
        this.tmplId = raw.tmplId ?? null;
        this.skillId = raw.skillId;
        this.skillIndex = raw.skillIndex;
        this.skillLvl = raw.skillLvl;
        this.level = raw.level;
        this.phase = raw.phase;
        this.potentialRank = raw.potentialRank;
        this.favorBattlePhase = raw.favorBattlePhase;
        this.isAssistChar = raw.isAssistChar;
        this.uniequipId = raw.uniequipId;
        this.uniequipLevel = raw.uniequipLevel;
        this.tmpl = raw.tmpl ?? {};
        this.variations = variations;
    }
}

/** Object signature. */
export class Signature extends BaseModel {
    uniqueId: number;
    charId: string;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.uniqueId = raw.uniqueId;
        this.charId = raw.charId;
    }

    /** Static data for this character. */
    get static(): GameData {
        return this.client.assets.getExcel('char_table')[this.charId];
    }
}

/** Position of the character 1,1 = bottom left (cartesian). */
export class Pos extends BaseModel {
    row: number;
    col: number;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.row = raw.row;
        this.col = raw.col;
    }
}

/** Steps taken in the battle. */
export class Log extends BaseModel {
    timestamp: number;
    signiture: Signature;
    op: number;
    direction: number;
    pos: Pos;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.timestamp = raw.timestamp;
        this.signiture = new Signature(client, raw.signiture);
        this.op = raw.op;
        this.direction = raw.direction;
        this.pos = new Pos(client, raw.pos);
    }
}

/** Battle replay record. */
export class Journal extends BaseModel {
    metadata: Metadata;
    squad: Character[];
    logs: Log[];
    randomSeed: number;
    runeList: any;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.metadata = new Metadata(client, raw.metadata);
        this.squad = (raw.squad as any[]).map((c) => new Character(client, c));
        this.logs = (raw.logs as any[]).map((l) => new Log(client, l));
        this.randomSeed = raw.randomSeed;
        this.runeList = raw.runeList;
    }
}

/** Battle replay model. */
export class BattleReplay extends BaseModel {
    campaignOnlyVersion: boolean;
    timestamp: Date | null;
    journal: Journal;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.campaignOnlyVersion = raw.campaignOnlyVersion;
        this.timestamp = parseTimestamp(raw.timestamp);
        this.journal = new Journal(client, raw.journal);
    }
}
