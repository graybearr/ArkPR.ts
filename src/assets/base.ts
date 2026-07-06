/**
 * Assets client.
 *
 * Getting assets either requires a unity bundle extractor or a 3rd party git repository.
 * This port only ships the git-based backend (see `git.ts`) — direct unity bundle extraction
 * (`bundle.ts`) has no practical JS equivalent and is stubbed out, see that file for details.
 */

import * as netn from '../network.js';
import type { GameData } from '../models/base.js';

export type PathLike = string;

function bisectLeft(sortedValues: number[], value: number): number {
    let lo = 0;
    let hi = sortedValues.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sortedValues[mid]! < value) {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    return lo;
}

/** Game assets client. */
export abstract class Assets {
    /** Default server. */
    defaultServer: netn.ArknightsServer;
    /** Default platform. */
    defaultPlatform: netn.ArknightsPlatform;
    /** Whether the data was loaded at any point during the code execution. */
    loaded = false;
    /** Cache of loaded excel files, keyed by server then by `gamedata/excel/{name}.json`. */
    excelCache = new Map<netn.ArknightsServer, Map<string, GameData>>();
    /** Alternative to JSON.parse, e.g. for a faster JSON parser. */
    jsonLoads: (data: Buffer | string) => any;

    constructor(
        options: {
            defaultServer?: netn.ArknightsServer | null;
            defaultPlatform?: netn.ArknightsPlatform | null;
            jsonLoads?: (data: Buffer | string) => any;
        } = {},
    ) {
        this.defaultServer = options.defaultServer ?? 'en';
        this.defaultPlatform = options.defaultPlatform ?? 'Android';
        this.jsonLoads = options.jsonLoads ?? ((data: Buffer | string) => JSON.parse(data.toString()));
    }

    /** Update game assets. Only gamedata for the default server is downloaded by default. */
    abstract updateAssets(options?: Record<string, unknown>): Promise<void>;

    /** Get an extracted asset file. If server is omitted any server is allowed with preference for default server. */
    abstract getFile(path: string, server?: netn.ArknightsServer | null): Buffer;

    /**
     * Get a parsed gamedata table by name, e.g. `getExcel("character_table")`.
     *
     * Results are cached per server. The returned object is the shared cached instance — treat it as
     * read-only.
     */
    getExcel(name: string, server?: netn.ArknightsServer | null): GameData {
        const targetServer = server ?? this.defaultServer;
        const path = `gamedata/excel/${name}.json`;

        let serverCache = this.excelCache.get(targetServer);
        if (!serverCache) {
            serverCache = new Map();
            this.excelCache.set(targetServer, serverCache);
        }

        const cached = serverCache.get(path);
        if (cached !== undefined) {
            return cached;
        }

        const data = this.jsonLoads(this.getFile(path, targetServer));
        serverCache.set(path, data);
        return data;
    }

    // helper stuff

    /** character_table but with amiya alters merged in. */
    getFullCharacterTable(server?: netn.ArknightsServer | null): GameData {
        const characterTable: GameData = { ...this.getExcel('character_table', server) };
        Object.assign(characterTable, this.getExcel('char_patch_table', server).patchChars);
        return characterTable;
    }

    /** character_table but with amiya alters merged in. */
    get fullCharacterTable(): GameData {
        return this.getFullCharacterTable();
    }

    /** Get an operator's static data by id. */
    getOperator(id: string, server?: netn.ArknightsServer | null): GameData {
        return this.getFullCharacterTable(server)[id];
    }

    /** Get an item's static data by id. */
    getItem(id: string, server?: netn.ArknightsServer | null): GameData {
        return this.getExcel('item_table', server).items[id];
    }

    /** Get a medal's static data by id. */
    getMedal(id: string, server?: netn.ArknightsServer | null): GameData {
        const data = this.getExcel('medal_table', server);
        const medal = (data.medalList as GameData[]).find((m) => m.medalId === id);
        if (!medal) {
            throw new Error(`Medal ${id} not found`);
        }
        return medal;
    }

    /** Get a medal group's static data by id. */
    getMedalGroup(id: string, server?: netn.ArknightsServer | null): GameData {
        const data = this.getExcel('medal_table', server);
        for (const groups of Object.values(data.medalTypeData as Record<string, GameData>)) {
            const found = (groups.groupData as GameData[]).find((group) => group.groupId === id);
            if (found) {
                return found;
            }
        }
        throw new Error(`Medal group ${id} not found`);
    }

    /** Get a skill's static data by id. */
    getSkill(id: string, server?: netn.ArknightsServer | null): GameData {
        return this.getExcel('skill_table', server)[id];
    }

    /** Get a module's static data by id. */
    getModule(id: string, server?: netn.ArknightsServer | null): GameData {
        return this.getExcel('uniequip_table', server).equipDict[id];
    }

    /** Calculate trust level from trust points. */
    calculateTrustLevel(trust: number): number {
        const frames = this.getExcel('favor_table').favor_frames as GameData[];
        const keyFrames = frames.map((frame) => frame.data.favor_point as number);
        return bisectLeft(keyFrames, trust);
    }
}
