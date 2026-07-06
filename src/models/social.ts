/**
 * Arknights API social models.
 *
 * Any field description prefixed with IDK means it's just a guess.
 */

import type { CoreClient } from '../client.js';
import { Avatar, Equip as UniEquip, Skill } from './data.js';
import { BaseModel, type GameData, fixAmiyaRaw, parseTimestamp } from './base.js';

export { Avatar, UniEquip };

/** Publicly visible operator info. */
export class AssistChar extends BaseModel {
    charId: string;
    skinId: string;
    skills: Skill[];
    mainSkillLvl: number;
    skillIndex: number;
    evolvePhase: number;
    favorPoint: number;
    potentialRank: number;
    level: number;
    crisisRecord: Record<string, number>;
    crisisV2Record: Record<string, number>;
    currentEquip: string | null;
    equip: Record<string, UniEquip>;
    tmpl: Record<string, GameData>;
    variations: Record<string, AssistChar>;

    constructor(client: CoreClient, rawInput: any) {
        super(client);
        const { raw, variations } = fixAmiyaRaw(rawInput, (r) => new AssistChar(client, r));

        this.charId = raw.charId;
        this.skinId = raw.skinId;
        this.skills = (raw.skills as any[]).map((s) => new Skill(client, s));
        this.mainSkillLvl = raw.mainSkillLvl;
        this.skillIndex = raw.skillIndex;
        this.evolvePhase = raw.evolvePhase;
        this.favorPoint = raw.favorPoint;
        this.potentialRank = raw.potentialRank;
        this.level = raw.level;
        this.crisisRecord = raw.crisisRecord;
        this.crisisV2Record = raw.crisisV2Record;
        this.currentEquip = raw.currentEquip ?? null;
        this.equip = Object.fromEntries(
            Object.entries(raw.equip ?? {}).map(([id, e]) => [id, new UniEquip(client, e)]),
        );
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

/** A single medal on a board. */
export class PlacedMedal extends BaseModel {
    id: string;
    pos: [number, number];

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.id = raw.id;
        this.pos = raw.pos;
    }

    /** Static data for this medal. */
    get static(): GameData {
        return this.client.assets.getMedal(this.id);
    }
}

/** Custom medal board layout. */
export class MedalBoardCustom extends BaseModel {
    layout: PlacedMedal[];

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.layout = (raw.layout as any[]).map((m) => new PlacedMedal(client, m));
    }
}

/** Template medal board layout. */
export class MedalBoardTemplate extends BaseModel {
    groupId: string;
    medalList: string[];

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.groupId = raw.groupId;
        this.medalList = raw.medalList;
    }

    /** Static data for this medal board. */
    get static(): GameData {
        const groups = this.client.assets.getExcel('medal_table').medalTypeData.activityMedal.groupData as GameData[];
        const found = groups.find((group) => group.groupId === this.groupId);
        if (!found) {
            throw new Error(`Medal board template group ${this.groupId} not found`);
        }
        return found;
    }
}

/** Medal board info. */
export class MedalBoard extends BaseModel {
    type: 'CUSTOM' | 'TEMPLATE' | 'EMPTY';
    custom: MedalBoardCustom | null;
    template: MedalBoardTemplate | null;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.type = raw.type;
        this.custom = raw.custom ? new MedalBoardCustom(client, raw.custom) : null;
        this.template = raw.template ? new MedalBoardTemplate(client, raw.template) : null;
    }
}

/** Partial player info from search. */
export class PartialPlayer extends BaseModel {
    nickname: string;
    nickNumber: string;
    uid: string;
    friendNumLimit: number;
    serverName: string;
    level: number;
    avatarId: string;
    avatar: Avatar | null;
    assistCharList: Array<AssistChar | null>;
    lastOnlineTime: Date | null;
    medalBoard: MedalBoard;

    constructor(client: CoreClient, raw: any) {
        super(client);
        this.nickname = raw.nickName;
        this.nickNumber = raw.nickNumber;
        this.uid = raw.uid;
        this.friendNumLimit = raw.friendNumLimit;
        this.serverName = raw.serverName;
        this.level = raw.level;
        this.avatarId = raw.avatarId;
        this.avatar = raw.avatar ? new Avatar(client, raw.avatar) : null;
        this.assistCharList = (raw.assistCharList as any[]).map((c) => (c ? new AssistChar(client, c) : null));
        this.lastOnlineTime = parseTimestamp(raw.lastOnlineTime);
        this.medalBoard = new MedalBoard(client, raw.medalBoard);
    }
}

/** Player info. */
export class Player extends PartialPlayer {
    registerTs: Date | null;
    mainStageProgress: string | null;
    charCnt: number;
    furnCnt: number;
    secretary: string;
    secretarySkinId: string;
    resume: string;
    teamV2: Record<string, number>;
    board: string[];
    infoShare: Date | null;
    recentVisited: boolean;
    infoShareVisited: number | null;

    constructor(client: CoreClient, raw: any) {
        super(client, raw);
        this.registerTs = parseTimestamp(raw.registerTs);
        this.mainStageProgress = raw.mainStageProgress ?? null;
        this.charCnt = raw.charCnt;
        this.furnCnt = raw.furnCnt;
        this.secretary = raw.secretary;
        this.secretarySkinId = raw.secretarySkinId;
        this.resume = raw.resume;
        this.teamV2 = raw.teamV2;
        this.board = raw.board;
        this.infoShare = raw.infoShare != null ? parseTimestamp(raw.infoShare) : null;
        this.recentVisited = raw.recentVisited;
        this.infoShareVisited = raw.infoShareVisited ?? null;
    }
}
