/** Automation client. Potentially bannable. */

import crypto from 'node:crypto';

import { unzipSync } from 'fflate';

import { CoreClient, type CoreClientOptions } from './client.js';
import type * as netn from './network.js';

// https://github.com/Rhine-Department-0xf/Rhine-DFramwork/blob/main/client/encryption.py

function getMd5(data: string | Buffer): string {
    return crypto.createHash('md5').update(data).digest('hex');
}

function rijndaelEncrypt(data: Buffer, key: Buffer, iv: Buffer): Buffer {
    const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
    return Buffer.concat([cipher.update(data), cipher.final()]);
}

function rijndaelDecrypt(data: Buffer, key: Buffer, iv: Buffer): Buffer {
    const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
    return Buffer.concat([decipher.update(data), decipher.final()]);
}

/** Encrypt battle data with AES. */
export function encryptBattleData(data: string, loginTime: number): string {
    const ivChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let iv = '';
    for (let i = 0; i < 16; i++) {
        iv += ivChars[Math.floor(Math.random() * ivChars.length)];
    }

    const ivBuffer = Buffer.from(iv, 'ascii');
    const keyBuffer = Buffer.from(getMd5(`pM6Umv*^hVQuB6t&${loginTime}`), 'hex');
    const encrypted = rijndaelEncrypt(Buffer.from(data, 'utf-8'), keyBuffer, ivBuffer);
    return Buffer.concat([encrypted, ivBuffer]).toString('hex').toUpperCase();
}

/** Decrypt battle data with AES. */
export function decryptBattleData(data: string, loginTime: number): any {
    const battleDataHex = data.slice(0, -32);
    const ivHex = data.slice(-32);
    const battleDataBuffer = Buffer.from(battleDataHex, 'hex');
    const ivBuffer = Buffer.from(ivHex, 'hex');
    const keyBuffer = Buffer.from(getMd5(`pM6Umv*^hVQuB6t&${loginTime}`), 'hex');
    const decrypted = rijndaelDecrypt(battleDataBuffer, keyBuffer, ivBuffer);
    return JSON.parse(decrypted.toString('utf-8'));
}

/**
 * Decrypt a battle replay to get battle_id.
 *
 * op: 0 = place, 1 = retreat, 2 = skill
 * direction: 0 = up, 1 = right 2 = down, 3 = left
 * pos: 1,1 = bottom left (cartesian)
 */
export function decryptBattleReplay(battleReplay: string): any {
    const data = Buffer.from(battleReplay, 'base64');
    const files = unzipSync(data, { filter: (file) => file.name === 'default_entry' });
    return JSON.parse(Buffer.from(files.default_entry!).toString('utf-8'));
}

/** Get battle data access for battle finish stats. */
export function getBattleDataAccess(loginTime: number, hashKey: string): string {
    return getMd5(`${hashKey}${loginTime}`).toUpperCase();
}

/** Encrypt a battle ID to get is_cheat. */
export function encryptBattleId(battleId: string): string {
    const bytes = Buffer.from(battleId, 'utf-8');
    // python builds `bytearray(i + 7 for i in ...)`, which raises if a byte exceeds 255 rather than
    // silently wrapping mod 256 like `Buffer.map` would. Preserve that so a malformed id fails loudly.
    const shifted = Buffer.alloc(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
        const value = bytes[i]! + 7;
        if (value > 0xff) {
            throw new RangeError(`byte ${value} out of range in encryptBattleId`);
        }
        shifted[i] = value;
    }
    return shifted.toString('base64');
}

/**
 * Automation client. Potentially bannable.
 *
 * Does not use any models.
 */
export class AutomationClient extends CoreClient {
    /** Player data. */
    data: any = {};
    /** Time offset in seconds. */
    timeOffset = 0;

    constructor(options: CoreClientOptions = {}) {
        super(options);
    }

    /**
     * Take a player data delta and update the player data.
     *
     * Does not implement deleted as it is often overwritten with "modified".
     */
    updatePlayerDataDelta(delta: { deleted?: unknown; modified?: Record<string, unknown> }): void {
        Object.assign(this.data, delta.modified);
    }

    /** Send an authenticated request to the arknights game server. Pass a type argument to type the response. */
    override async request<T = any>(
        endpoint: string,
        json: Record<string, unknown> = {},
        options: netn.RequestOptions = {},
    ): Promise<T> {
        const data = await super.request(endpoint, { ...options, json, method: 'POST' });
        this.updatePlayerDataDelta(data.playerDataDelta);
        if (data.ts) {
            this.timeOffset = data.ts - Date.now() / 1000;
        }

        return data;
    }

    /**
     * Sync player data.
     *
     * APP behavior: Called right after login.
     */
    async accountSyncData(): Promise<any> {
        const data = await super.request('account/syncData', { json: { platform: 1 } });
        this.data = data.user;
        return data;
    }

    /**
     * Sync progress status.
     *
     * I have literally no idea what modules means.
     * I personally get 1759 after launch, 95 normally and sometimes 7.
     *
     * APP behavior: Called periodically after most actions.
     */
    async accountSyncStatus(modules = 95): Promise<any> {
        const data = {
            modules,
            params: {
                '16': { goodIdMap: { LS: [], HS: [], ES: [], CASH: [], GP: ['GP_Once_1'], SOCIAL: [] } },
            },
        };
        return this.request('account/syncStatus', data);
    }

    /**
     * Claim daily login rewards.
     *
     * APP behavior: Called when claiming daily login rewards.
     */
    async userCheckIn(): Promise<any> {
        return this.request('user/checkIn');
    }

    /**
     * Claim daily or weekly mission rewards.
     *
     * type: Mission type. Either DAILY or WEEKLY.
     *
     * APP behavior: Called when batch completing daily or weekly mission rewards.
     */
    async missionAutoConfirmMissions(type: string): Promise<any> {
        return this.request('mission/autoConfirmMissions', { type });
    }

    /**
     * Sync base data.
     *
     * APP behavior: Called when entered the base.
     */
    async buildingSync(): Promise<any> {
        return this.request('building/sync');
    }

    /**
     * Get base report.
     *
     * APP behavior: Called when viewing base report in the control center.
     */
    async buildingGetAssistReport(): Promise<any> {
        return this.request('building/getAssistReport');
    }

    /**
     * Assign operators to a room.
     *
     * roomSlotId: Room slot ID to assign to.
     * charInstIdList: List of operator instance IDs to assign. -1 for an empty slot.
     *
     * APP behavior: Called when assigning operators to a room.
     */
    async buildingAssignChar(roomSlotId: string, charInstIdList: number[]): Promise<any> {
        return this.request('building/assignChar', { roomSlotId, charInstIdList });
    }

    /**
     * Claim factory products.
     *
     * roomSlotIdList: List of room slot IDs to claim.
     * supplement: Whether to supplement (restock) the materials back to the max.
     *
     * APP behavior: Called when claiming factory products.
     */
    async buildingSettleManufacture(roomSlotIdList: string[], supplement = true): Promise<any> {
        return this.request('building/settleManufacture', {
            roomSlotIdList,
            supplement: Number(supplement),
        });
    }

    /**
     * Claim trading post products.
     *
     * slotId: Room slot ID to claim.
     * orderId: Order ID to claim.
     *
     * APP behavior: Called when claiming individual trading post products.
     */
    async buildingDeliveryOrder(slotId: string, orderId: number): Promise<any> {
        return this.request('building/deliveryOrder', { slotId, orderId });
    }

    /**
     * Claim all trading post products.
     *
     * slotList: List of room slot IDs to claim.
     *
     * APP behavior: Called when claiming all trading post products.
     */
    async buildingDeliveryBatchOrder(slotList: string[]): Promise<any> {
        return this.request('building/deliveryBatchOrder', { slotList });
    }

    /**
     * Claim trust increase of all operators stationed in the base.
     *
     * APP behavior: Called when claiming trust of all operators in the base every 12h.
     */
    async buildingGainAllIntimacy(): Promise<any> {
        return this.request('building/gainAllIntimacy');
    }

    /**
     * Accelerate a room with drones.
     *
     * slotId: Room slot ID to accelerate.
     * cost: Amount of drones to use.
     *
     * APP behavior: Called when using drones.
     */
    async buildingAccelerateSolution(slotId: string, cost: number): Promise<any> {
        return this.request('building/accelerateSolution', { slotId, cost });
    }

    /**
     * View clues gifted to your base by your friends.
     *
     * APP behavior: Called when opening the gifted clue box in the meeting room.
     */
    async buildingGetClueBox(): Promise<any> {
        return this.request('building/getClueBox');
    }

    /**
     * Get a daily clue.
     *
     * APP behavior: Called when claiming the daily clue in the meeting room.
     */
    async buildingGetDailyClue(): Promise<any> {
        return this.request('building/getDailyClue');
    }

    /**
     * Claim clues gifted to your base by your friends.
     *
     * clues: List of clue IDs to claim.
     *
     * APP behavior: Called when claiming clues from the gifted clue box.
     */
    async buildingReceiveClueToStock(clues: string[]): Promise<any> {
        return this.request('building/receiveClueToStock', { clues });
    }

    /**
     * Put a clue on the board or swap to the clue if there already is one.
     *
     * clueId: Clue ID to put on the board.
     *
     * APP behavior: Called when putting a clue on the board.
     */
    async buildingPutClueToTheBoard(clueId: string): Promise<any> {
        return this.request('building/putClueToTheBoard', { clueId });
    }

    /**
     * Take a clue from the board.
     *
     * type: Clue type as a string. For example RHODES.
     *
     * APP behavior: Called when taking a clue from the board.
     */
    async buildingTakeClueFromBoard(type: string): Promise<any> {
        return this.request('building/takeClueFromBoard', { type });
    }

    /**
     * Visit a friend's base.
     *
     * friendId: Friend's ID.
     *
     * APP behavior: Called when visiting a friend's base.
     */
    async buildingVisitBuilding(friendId: string): Promise<any> {
        return this.request('building/visitBuilding', { friendId });
    }

    /**
     * Get a list of friends able to receive clues.
     *
     * APP behavior: Called when viewing the clue board in the meeting room.
     */
    async buildingGetClueFriendList(_idList: string[]): Promise<any> {
        return this.request('building/getClueFriendList');
    }

    /**
     * Send a clue to a friend.
     *
     * friendId: Friend's ID.
     * clueId: Clue ID to send.
     *
     * APP behavior: Called when sending a clue to a friend.
     */
    async buildingSendClue(friendId: string, clueId: string): Promise<any> {
        return this.request('building/sendClue', { friendId, clueId });
    }

    /**
     * Start a clue exchange.
     *
     * APP behavior: Called when starting a clue exchange in the meeting room after gathering all clues.
     */
    async buildingStartInfoShare(): Promise<any> {
        return this.request('building/startInfoShare');
    }

    /**
     * Get rewards from a clue exchange and such.
     *
     * type: Array of booleans. No idea what they correspond to. I got [0, 1]
     *
     * APP behavior: Called when entering the base.
     */
    async buildingGetMeetingroomReward(type: number[]): Promise<any> {
        return this.request('building/getMeetingroomReward', { type });
    }

    /**
     * Get a list of friends by ID.
     *
     * APP behavior: Called after any request for friend IDs.
     */
    async socialGetFriendList(idList: string[]): Promise<any> {
        return this.request('social/getFriendList', { idList });
    }

    /**
     * Claim daily social shop points.
     *
     * APP behavior: Called when claiming the daily social shop points.
     */
    async socialReceiveSocialPoint(): Promise<any> {
        return this.request('social/receiveSocialPoint');
    }

    /**
     * Get the social shop product list.
     *
     * APP behavior: Called when entering the social shop.
     */
    async shopGetSocialGoodList(): Promise<any> {
        return this.request('shop/getSocialGoodList');
    }

    /**
     * Buy a social shop product.
     *
     * goodId: Product ID.
     * count: Probably amount to buy. This should always be 1.
     *
     * APP behavior: Called when buying a social shop product.
     */
    async shopBuySocialGood(goodId: string, count = 1): Promise<any> {
        return this.request('shop/buySocialGood', { goodId, count });
    }

    /**
     * Sync recruitment data.
     *
     * APP behavior: Called when entering the recruitment page.
     */
    async gachaSyncNormalGacha(): Promise<any> {
        return this.request('gacha/syncNormalGacha');
    }

    /**
     * Refresh recruitment tags.
     *
     * slotId: Recruitment slot ID.
     *
     * APP behavior: Called when refreshing recruitment tags.
     */
    async gachaRefreshTags(slotId: number): Promise<any> {
        return this.request('gacha/refreshTags', { slotId });
    }

    /**
     * Start a recruitment.
     *
     * slotId: Recruitment slot ID.
     * tagList: List of tag IDs to use.
     * duration: Recruitment duration in seconds.
     * specialTagId: Unknown, always -1.
     *
     * APP behavior: Called when starting a recruitment.
     */
    async gachaNormalGacha(slotId: number, tagList: number[], duration: number, specialTagId = -1): Promise<any> {
        return this.request('gacha/normalGacha', { slotId, tagList, specialTagId, duration });
    }

    /**
     * Finish a recruitment.
     *
     * slotId: Recruitment slot ID.
     *
     * APP behavior: Called when finishing a recruitment.
     */
    async gachaFinishNormalGacha(slotId: number): Promise<any> {
        return this.request('gacha/finishNormalGacha', { slotId });
    }

    /**
     * Get a replay of a stage.
     *
     * Needs to be decrypted with decryptBattleReplay.
     *
     * stageId: Stage ID.
     *
     * APP behavior: Called when entering the squad selection screen with auto-deploy enabled.
     */
    async battleGetBattleReplay(battleType: string, stageId: string): Promise<any> {
        return this.request(`${battleType}/getBattleReplay`, { stageId });
    }

    /**
     * Start a stage.
     *
     * stageId: Stage ID.
     * squad: List of operators to deploy. Requires charInstId, currentEquip and skillIndex.
     * usePracticeTicket: Whether to use a practice ticket.
     * isReplay: Whether auto-deploy is being used.
     * pry: Unknown, always false.
     * isRetro: Unknown, always false.
     * assistFriend: Unknown. null for no support.
     *
     * APP behavior: Called when starting a stage.
     */
    async battleStart(
        battleType: string,
        stageId: string,
        squad: Array<Record<string, unknown>>,
        options: {
            usePracticeTicket?: boolean;
            isReplay?: boolean;
            pry?: boolean;
            isRetro?: boolean;
            assistFriend?: unknown;
        } = {},
    ): Promise<any> {
        const {
            usePracticeTicket = false,
            isReplay = true,
            pry = false,
            isRetro = false,
            assistFriend = null,
        } = options;
        return this.request(`${battleType}/battleStart`, {
            stageId,
            squad,
            usePracticeTicket: Number(usePracticeTicket),
            isReplay: Number(isReplay),
            pry: Number(pry),
            isRetro: Number(isRetro),
            assistFriend,
        });
    }

    /**
     * Finish a stage. This is where you are most likely to get banned.
     *
     * stageId: Stage ID.
     * completeTime: Time taken to complete the stage in seconds.
     * isCheat: Encrypted battle id.
     * stats: Unknown, always empty object.
     * data: Encrypted battle data.
     */
    async battleFinish(
        battleType: string,
        stageId: string,
        completeTime: number,
        isCheat: string,
        stats: Record<string, unknown>,
        data: string,
    ): Promise<any> {
        return this.request(`${battleType}/battleFinish`, {
            battleData: { stageId, completeTime, isCheat, stats },
            data,
        });
    }

    /**
     * Use a proxy to instantly do a battle.
     *
     * battleType: Type of stage being done. Likely CampaignV2 (annihilation).
     * stageId: Stage ID.
     * itemId: Item used to instantly do the battle. EXTERMINATION_AGENT.
     * instId: Item instance ID. Ideally the one that expires earlier.
     */
    async battleSweep(battleType: string, stageId: string, itemId: string, instId: number): Promise<any> {
        return this.request(`${battleType}/battleSweep`, { stageId, itemId, itemInstId: instId });
    }
}
