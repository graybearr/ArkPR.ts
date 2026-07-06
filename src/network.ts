/**
 * Arknights network client.
 *
 * # Loading network configuration
 *
 * As you likely know from the game itself, you need to get through two screens before entering the game.
 * The first checks the game version and network configuration.
 * The client and asset version must be sent along with a channel uid and access token to the game server.
 *
 * | slug   | Example (en)                                                                    | Meaning                             |
 * | ------ | ------------------------------------------------------------------------------- | ------------------------------------ |
 * | gs     | https://gs.arknights.global:8443                                                | Game server                         |
 * | as     | https://as.arknights.global                                                     | Authentication server               |
 * | u8     | https://as.arknights.global/u8                                                  | u8* token authentication server     |
 * | hu     | https://ark-us-static-online.yo-star.com/assetbundle/official                   | Game assets                         |
 * | hv     | https://ark-us-static-online.yo-star.com/assetbundle/official/{0}/version       | Game assets & app versions          |
 * | rc     | https://ak-conf.arknights.global/config/prod/official/remote_config             | Unique server config                |
 * | an     | https://ark-us-static-online.yo-star.com/announce/{0}/announcement.meta.json    | Announcements                       |
 * | prean  | https://ark-us-static-online.yo-star.com/announce/{0}/preannouncement.meta.json | Pre-announcements on the login page |
 * | sl     | https://www.arknights.global/terms_of_service                                   | Terms of service                    |
 * | of     | https://www.arknights.global                                                    | Official webpage                    |
 * | pkgAd  | https://play.google.com/store/apps/details?id=com.YoStarEN.Arknights            | Google play store apk               |
 * | pkgIOS | https://apps.apple.com/us/app/id1464872022?mt=8                                 | IOS store apk                       |
 */

import os from 'node:os';
import path from 'node:path';

import * as errors from './errors.js';

export type ArknightsDistributor = 'yostar' | 'hypergryph' | 'bilibili' | 'longcheng';
export type ArknightsServer = 'en' | 'jp' | 'kr' | 'cn' | 'bili' | 'tw';
export type ArknightsPlatform = 'Android' | 'IOS' | 'Windows';

export type ArknightsDomain =
    'gs' | 'as' | 'u8' | 'hu' | 'hv' | 'rc' | 'an' | 'prean' | 'sl' | 'of' | 'pkgAd' | 'pkgIOS';

export const NETWORK_ROUTES: Record<ArknightsServer, string> = {
    en: 'https://ak-conf.arknights.global/config/prod/official/network_config',
    jp: 'https://ak-conf.arknights.jp/config/prod/official/network_config',
    kr: 'https://ak-conf.arknights.kr/config/prod/official/network_config',
    cn: 'https://ak-conf.hypergryph.com/config/prod/official/network_config',
    bili: 'https://ak-conf.hypergryph.com/config/prod/b/network_config',
    tw: 'https://ak-conf-tw.gryphline.com/config/prod/official/network_config',
};

export const PLATFORMS: readonly ArknightsPlatform[] = ['Android', 'IOS', 'Windows'];

// the unity version is outdated, but it doesn't seem to matter
export const DEFAULT_HEADERS: Readonly<Record<string, string>> = {
    'Content-Type': 'application/json',
    'X-Unity-Version': '2017.4.39f1',
    'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 11; KB2000 Build/RP1A.201005.001)',
    Connection: 'Keep-Alive',
};

function resolveLocalAppData(): string {
    if (process.platform === 'win32') {
        return process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    }
    if (process.platform === 'darwin') {
        return path.join(os.homedir(), 'Library', 'Application Support');
    }
    return process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share');
}

export const APPDATA_DIR = path.join(resolveLocalAppData(), 'arkprts');
export const TEMP_DIR = path.join(os.tmpdir(), 'arkprts');

export interface RawRequestOptions {
    headers?: Record<string, string>;
    handleErrors?: boolean;
    json?: unknown;
    data?: string;
}

export interface RequestOptions extends RawRequestOptions {
    server?: ArknightsServer;
    platform?: ArknightsPlatform;
    method?: string;
}

type VersionInfo = Partial<Record<'resVersion' | 'clientVersion', string>>;

/** Config-aware network session. */
export class NetworkSession {
    /** Default arknights server. */
    defaultServer: ArknightsServer | null;
    /** Default arknights platform. */
    defaultPlatform: ArknightsPlatform | null;

    /** Arknights server domain routes. */
    domains: Record<ArknightsServer, Partial<Record<ArknightsDomain, string>>>;
    /** Arknights client versions, keyed by `${server}:${platform}`. */
    versions: Map<string, VersionInfo>;

    constructor(defaultServer: ArknightsServer | null = null, defaultPlatform: ArknightsPlatform | null = null) {
        this.defaultServer = defaultServer;
        this.defaultPlatform = defaultPlatform;

        this.domains = Object.fromEntries(
            (Object.keys(NETWORK_ROUTES) as ArknightsServer[]).map((server) => [server, {}]),
        ) as Record<ArknightsServer, Partial<Record<ArknightsDomain, string>>>;

        this.versions = new Map();
        for (const server of Object.keys(NETWORK_ROUTES) as ArknightsServer[]) {
            for (const platform of PLATFORMS) {
                this.versions.set(this._versionKey(server, platform), {});
            }
        }
    }

    /** No-op. Kept for API parity with the python aiohttp-backed session, which needs explicit closing. */
    async close(): Promise<void> {}

    private _versionKey(server: ArknightsServer, platform: ArknightsPlatform): string {
        return `${server}:${platform}`;
    }

    getVersion(server: ArknightsServer, platform: ArknightsPlatform): VersionInfo {
        return this.versions.get(this._versionKey(server, platform)) ?? {};
    }

    private _setVersion(server: ArknightsServer, platform: ArknightsPlatform, data: VersionInfo): void {
        this.versions.set(this._versionKey(server, platform), { ...this.getVersion(server, platform), ...data });
    }

    /** Send a request to an arbitrary endpoint. */
    async rawRequest(method: string, url: string, options: RawRequestOptions = {}): Promise<any> {
        const { headers, handleErrors = true, json, data } = options;
        const finalHeaders = { ...DEFAULT_HEADERS, ...headers };

        let body: string | undefined;
        if (json !== undefined) {
            body = JSON.stringify(json);
        } else if (data !== undefined) {
            body = data;
        }

        const resp = await fetch(url, { method, headers: finalHeaders, body });
        const text = await resp.text();

        let parsed: any;
        try {
            parsed = text.length ? JSON.parse(text) : undefined;
        } catch {
            if (!resp.ok) {
                throw new Error(`HTTP ${resp.status} ${resp.statusText} for ${url}`);
            }
            throw new errors.InvalidContentTypeError(text);
        }

        if (handleErrors) {
            if (parsed?.error) {
                throw new errors.GameServerError(parsed);
            }
            if (resp.status !== 200) {
                throw new errors.InvalidStatusError(resp.status, parsed);
            }
        }

        return parsed;
    }

    /** Send a request to an arknights server. Pass a type argument to type the JSON response. */
    async request<T = any>(
        domain: ArknightsDomain | string,
        endpoint?: string | null,
        options: RequestOptions = {},
    ): Promise<T> {
        const { server: serverOption, platform, method: methodOption, handleErrors = true, ...rawOptions } = options;
        const server = serverOption ?? this.defaultServer ?? undefined;

        let url: string;
        if (domain.includes('http')) {
            url = domain;
        } else {
            if (server === undefined) {
                throw new Error('No default server set.');
            }
            if (!(server in this.domains)) {
                throw new Error(`Invalid server ${JSON.stringify(server)}`);
            }
            if (Object.keys(this.domains[server]).length === 0) {
                await this.loadNetworkConfig(server);
            }
            const domainUrl = this.domains[server][domain as ArknightsDomain];
            if (domainUrl === undefined) {
                throw new Error(`Invalid domain ${JSON.stringify(domain)}`);
            }

            url = domainUrl;
        }

        if (url.includes('{0}')) {
            url = url.replace('{0}', platform ?? this.defaultPlatform ?? 'Android');
        }
        if (endpoint) {
            url = url + '/' + endpoint;
        }

        const method =
            methodOption ?? (rawOptions.json !== undefined || rawOptions.data !== undefined ? 'POST' : 'GET');

        const data = await this.rawRequest(method, url, { ...rawOptions, handleErrors });

        if (handleErrors && data && 'result' in data && typeof data.result === 'number' && data.result !== 0) {
            if ('captcha' in data) {
                throw new errors.GeetestError(data);
            }

            throw new errors.ArkPrtsError(data);
        }

        return data;
    }

    /** Load the network configuration. */
    async loadNetworkConfig(server?: ArknightsServer | 'all' | null): Promise<void> {
        const target = server ?? this.defaultServer ?? 'all';
        if (target === 'all') {
            await Promise.all((Object.keys(NETWORK_ROUTES) as ArknightsServer[]).map((s) => this.loadNetworkConfig(s)));
            return;
        }

        const data = await this.request(NETWORK_ROUTES[target]);
        const content = JSON.parse(data.content);
        this.domains[target] = { ...this.domains[target], ...content.configs[content.funcVer].network };
    }

    /** Load the version configuration. */
    async loadVersionConfig(
        server?: ArknightsServer | 'all' | null,
        platform?: ArknightsPlatform | 'all' | null,
    ): Promise<void> {
        const targetServer = server ?? this.defaultServer ?? 'all';
        if (targetServer === 'all') {
            await Promise.all(
                (Object.keys(NETWORK_ROUTES) as ArknightsServer[]).map((s) => this.loadVersionConfig(s, platform)),
            );
            return;
        }

        const targetPlatform = platform ?? this.defaultPlatform ?? 'all';
        if (targetPlatform === 'all') {
            await Promise.all(PLATFORMS.map((p) => this.loadVersionConfig(targetServer, p)));
            return;
        }

        const data = await this.request('hv', undefined, { server: targetServer, platform: targetPlatform });
        this._setVersion(targetServer, targetPlatform, data);
    }
}
