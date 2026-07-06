/**
 * Arknights client.
 *
 * ## Usage
 * ```ts
 * // Client for read-only public data
 * const client = new Client();
 * await client.searchPlayers("...", "", { limit: 10 });
 *
 * // Client for read-only private data
 * const auth = new YostarAuth("en");
 * await auth.loginWithEmailCode("doctor@gmail.com");
 * const client = new Client({ auth });
 * await client.getData();
 *
 * // Client for read & write (usage is potentially bannable)
 * const auth = new YostarAuth("en");
 * await auth.loginWithEmailCode("doctor@gmail.com");
 * const client = new AutomationClient({ auth });
 * await client.accountSyncData();
 * ```
 */

import { unzipSync } from 'fflate';

import * as assetsn from './assets/base.js';
import { GitAssets } from './assets/git.js';
import * as authn from './auth.js';
import * as models from './models/index.js';
import * as netn from './network.js';

export type AssetsOption = assetsn.Assets | string | false | null;

export interface CoreClientOptions {
    auth?: authn.CoreAuth;
    assets?: AssetsOption;
    network?: netn.NetworkSession;
    server?: netn.ArknightsServer;
}

/** Base arknights client. */
export class CoreClient {
    /** Authentication client. */
    auth: authn.CoreAuth;
    /** Game data client. */
    assets: assetsn.Assets;

    constructor(options: CoreClientOptions = {}) {
        this.auth = options.auth ?? new authn.GuestAuth({ network: options.network });
        if (options.network) {
            this.auth.network = options.network;
        }
        if (options.server) {
            this.auth.network.defaultServer = options.server;
        }

        const assetsOption = options.assets;
        if (assetsOption === false) {
            this.assets = new GitAssets(undefined, {
                defaultServer: this.auth.network.defaultServer,
                defaultPlatform: this.auth.network.defaultPlatform,
            });
            this.assets.loaded = true;
        } else if (assetsOption instanceof assetsn.Assets) {
            this.assets = assetsOption;
        } else {
            this.assets = new GitAssets(assetsOption ?? undefined, {
                defaultServer: this.auth.network.defaultServer,
                defaultPlatform: this.auth.network.defaultPlatform,
            });
        }
    }

    /** The network session of the client. */
    get network(): netn.NetworkSession {
        return this.auth.network;
    }

    /** The default server of the network session. */
    get server(): netn.ArknightsServer | null {
        return this.network.defaultServer;
    }

    /** Send an authenticated request to the arknights game server. Pass a type argument to type the response. */
    async request<T = any>(endpoint: string, options: netn.RequestOptions = {}): Promise<T> {
        if (this.assets && !this.assets.loaded) {
            await this.updateAssets();
        }

        return this.auth.authRequest(endpoint, options);
    }

    /** Download excel assets. */
    async updateAssets(options?: Record<string, unknown>): Promise<void> {
        await this.assets.updateAssets(options);
    }

    /** Create a client from a token. */
    static async fromToken<T extends CoreClient>(
        this: new (options?: CoreClientOptions) => T,
        channelUid: string,
        token: string,
        server: netn.ArknightsServer = 'en',
        options: { network?: netn.NetworkSession; assets?: AssetsOption } = {},
    ): Promise<T> {
        const auth = await authn.Auth.fromToken(server, channelUid, token, options.network);
        return new this({ auth, assets: options.assets });
    }

    /** @deprecated use `Client.fromToken(...)` or `new Client({ auth })` instead. */
    async loginWithToken(channelUid: string, token: string): Promise<void> {
        console.warn('client.loginWithToken is deprecated, please use Client.fromToken(...) or new Client({ auth })');
        this.auth = await authn.Auth.fromToken(this.server ?? 'en', channelUid, token, this.network);
    }
}

/** Arknights client for accessing private data. */
export class Client extends CoreClient {
    private assertPrivate(): void {
        if (!(this.auth instanceof authn.Auth)) {
            throw new Error('This client can only access public data.');
        }
        if (!this.auth.server) {
            throw new Error('Missing a default server for a private client.');
        }
    }

    /** Get user data. */
    async getRawData(): Promise<any> {
        this.assertPrivate();
        return this.request('account/syncData', { json: { platform: 1 } });
    }

    private async getSocialSortList(
        type: number,
        sortKey: string[] = ['level'],
        param: Record<string, string> = {},
        server?: netn.ArknightsServer,
    ): Promise<any> {
        const data = await this.request('social/getSortListInfo', {
            json: { type, sortKeyList: sortKey, param },
            server,
        });
        (data.result as any[]).sort((a, b) => {
            for (const key of sortKey) {
                if (a[key] !== b[key]) {
                    return a[key] > b[key] ? -1 : 1;
                }
            }
            return 0;
        });

        return data;
    }

    /** Get detailed player info. You don't need to be friends actually. */
    async getRawFriendInfo(ids: string[], server?: netn.ArknightsServer): Promise<any> {
        return this.request('social/getFriendList', { json: { idList: ids }, server });
    }

    /** Get player info. */
    async getRawPlayerInfo(ids: string[], server?: netn.ArknightsServer): Promise<any> {
        return this.request('social/searchPlayer', { json: { idList: ids }, server });
    }

    /** Get friends. */
    async getRawFriendIds(server?: netn.ArknightsServer): Promise<any> {
        this.assertPrivate();
        return this.getSocialSortList(1, ['level', 'infoShare'], {}, server);
    }

    /** Search for a nickname. */
    async searchRawPlayerIds(
        nickname: string,
        options: { nicknumber?: string; server?: netn.ArknightsServer } = {},
    ): Promise<any> {
        return this.getSocialSortList(
            0,
            ['level'],
            { nickName: nickname, nickNumber: options.nicknumber ?? '' },
            options.server,
        );
    }

    /** Get a battle replay. */
    async getRawBattleReplay(battleType: string, stageId: string): Promise<any> {
        this.assertPrivate();
        const data = await this.request(`${battleType}/getBattleReplay`, { json: { stageId } });

        const replayData = Buffer.from(data.battleReplay, 'base64');
        const files = unzipSync(replayData, { filter: (file) => file.name === 'default_entry' });
        return JSON.parse(Buffer.from(files.default_entry!).toString('utf-8'));
    }

    /**
     * Search for players by nickname and return models.
     *
     * The `#1234` discriminator may be passed as `options.nicknumber` or embedded in the nickname
     * (e.g. `"Doctor#1234"`).
     */
    async searchPlayers(
        nickname: string,
        options: { nicknumber?: string; server?: netn.ArknightsServer; limit?: number } = {},
    ): Promise<models.Player[]> {
        let nicknumber = options.nicknumber ?? '';
        if (nickname.includes('#')) {
            [nickname, nicknumber] = nickname.split('#', 2) as [string, string];
        }

        const uidData = await this.searchRawPlayerIds(nickname, { nicknumber, server: options.server });
        const ids = (uidData.result as any[]).slice(0, options.limit).map((u) => u.uid);
        const data = await this.getRawFriendInfo(ids, options.server);
        return (data.friends as any[]).map((i) => new models.Player(this, i));
    }

    /** Get players and return a model. */
    async getPlayers(ids: string[], options: { server?: netn.ArknightsServer } = {}): Promise<models.Player[]> {
        const data = await this.getRawFriendInfo(ids, options.server);
        return (data.friends as any[]).map((i) => new models.Player(this, i));
    }

    /** Get partial players and return a model. */
    async getPartialPlayers(
        ids: string[],
        options: { server?: netn.ArknightsServer } = {},
    ): Promise<models.PartialPlayer[]> {
        const data = await this.getRawPlayerInfo(ids, options.server);
        return (data.players as any[]).map((i) => new models.PartialPlayer(this, i));
    }

    /** Get friends and return a model. */
    async getFriends(options: { server?: netn.ArknightsServer; limit?: number } = {}): Promise<models.Player[]> {
        const uidData = await this.getRawFriendIds(options.server);
        const ids = (uidData.result as any[]).slice(0, options.limit).map((u) => u.uid);
        const data = await this.getRawFriendInfo(ids, options.server);
        return (data.friends as any[]).map((i) => new models.Player(this, i));
    }

    /** Get user sync data and return a model. Use raw data for more info. */
    async getData(): Promise<models.User> {
        const data = await this.getRawData();
        return new models.User(this, data.user);
    }

    /** Get a battle replay and return a model. */
    async getBattleReplay(battleType: string, stageId: string): Promise<models.BattleReplay> {
        const data = await this.getRawBattleReplay(battleType, stageId);
        return new models.BattleReplay(this, data);
    }
}

const defaultClient = new Client();

/** Search for a player and return a model. Uses a default global client. */
export async function searchPlayers(
    nickname: string,
    options: { nicknumber?: string; server?: netn.ArknightsServer; limit?: number } = {},
): Promise<models.Player[]> {
    return defaultClient.searchPlayers(nickname, options);
}
