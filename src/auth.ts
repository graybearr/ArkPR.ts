/**
 * Arknights authentication client.
 *
 * See the original python docstring (arkprts/auth.py) for the full authentication flow write-up.
 * Short version: exchange a channel-specific login for a channel uid + token, then trade that for
 * an arknights uid + u8 token, then trade that for a session secret. Every subsequent request needs
 * `secret` + an incrementing `seqnum` + `uid`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as readline from 'node:readline/promises';

import * as errors from './errors.js';
import * as netn from './network.js';

export interface RawAuthMapping {
    server: netn.ArknightsServer;
    channelUid: string;
    token: string;
}

const YOSTAR_DOMAINS: Record<'en' | 'jp' | 'kr', string> = {
    en: 'https://en-sdk-api.yostarplat.com',
    jp: 'https://jp-sdk-api.yostarplat.com',
    kr: 'https://jp-sdk-api.yostarplat.com',
};

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function promptStdin(query: string): Promise<string> {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
        return await rl.question(query);
    } finally {
        rl.close();
    }
}

/** Create a random device id triple. */
export function createRandomDeviceIds(): [string, string, string] {
    const digits = '0123456789';
    let deviceId2 = '86';
    for (let i = 0; i < 13; i++) {
        deviceId2 += digits[Math.floor(Math.random() * digits.length)];
    }

    const uuid1 = crypto.randomUUID().replace(/-/g, '');
    const uuid3 = crypto.randomUUID().replace(/-/g, '');
    return [uuid1, deviceId2, uuid3];
}

/**
 * Percent-encode a string the way python's `urllib.parse.quote_plus` does.
 *
 * This is NOT the same as `URLSearchParams`/`encodeURIComponent`: quote_plus leaves the RFC 3986
 * unreserved set (`A-Za-z0-9_.-~`) untouched, encodes a space as `+`, and percent-encodes
 * everything else with uppercase hex. The u8 sign is an HMAC over this exact byte sequence, so any
 * divergence (notably `~` and `*`) would produce a different signature than the game server expects.
 */
function quotePlus(value: string): string {
    let out = '';
    const bytes = Buffer.from(value, 'utf-8');
    for (const b of bytes) {
        if (
            (b >= 0x41 && b <= 0x5a) || // A-Z
            (b >= 0x61 && b <= 0x7a) || // a-z
            (b >= 0x30 && b <= 0x39) || // 0-9
            b === 0x5f || // _
            b === 0x2e || // .
            b === 0x2d || // -
            b === 0x7e // ~
        ) {
            out += String.fromCharCode(b);
        } else if (b === 0x20) {
            out += '+';
        } else {
            out += '%' + b.toString(16).toUpperCase().padStart(2, '0');
        }
    }
    return out;
}

/** u8 auth sign. */
export function generateU8Sign(data: Record<string, unknown>): string {
    // mirrors python `urlencode(sorted(data.items()))`: sort by key, quote_plus both key and value.
    const query = Object.keys(data)
        .sort()
        .map((key) => `${quotePlus(key)}=${quotePlus(String(data[key]))}`)
        .join('&');

    return crypto
        .createHmac('sha1', Buffer.from('91240f70c09a08a6bc72af1a5c8d4670'))
        .update(query)
        .digest('hex')
        .toLowerCase();
}

/** Generate headers for yostarplat.com endpoints. */
export function generateYostarplatHeaders(
    body: string,
    options: {
        uid?: string;
        token?: string;
        deviceId?: string;
        server?: 'en' | 'jp' | 'kr';
    } = {},
): { Authorization: string; 'Content-Type': string } {
    const { uid = '', token = '', deviceId, server = 'en' } = options;

    // https://github.com/thesadru/ArkPRTS/issues/10#issuecomment-2800475478
    const linkedHashMap = {
        PID: server === 'en' ? 'US-ARKNIGHTS' : server === 'jp' ? 'JP-AK' : 'KR-ARKNIGHTS',
        Channel: 'googleplay',
        Platform: 'android',
        Version: '4.10.0',
        GVersionNo: '2000112',
        GBuildNo: '',
        Lang: server === 'en' ? 'en' : server === 'jp' ? 'jp' : 'ko',
        DeviceID: deviceId ?? crypto.randomUUID(),
        DeviceModel: 'F9',
        UID: uid,
        Token: token,
        Time: Math.floor(Date.now() / 1000),
    };
    const jsonString = JSON.stringify(linkedHashMap);
    const md5Hash = crypto
        .createHash('md5')
        .update(jsonString + body + '886c085e4a8d30a703367b120dd8353948405ec2')
        .digest('hex')
        .toUpperCase();

    const headerAuth = { Head: linkedHashMap, Sign: md5Hash };

    return { Authorization: JSON.stringify(headerAuth), 'Content-Type': 'application/json' };
}

class AsyncLock {
    private _locked = false;
    private _waiters: Array<() => void> = [];

    get locked(): boolean {
        return this._locked;
    }

    async acquire(): Promise<void> {
        if (!this._locked) {
            this._locked = true;
            return;
        }

        return new Promise<void>((resolve) => {
            this._waiters.push(() => {
                this._locked = true;
                resolve();
            });
        });
    }

    release(): void {
        const next = this._waiters.shift();
        if (next) {
            next();
        } else {
            this._locked = false;
        }
    }
}

/** An already authenticated session. */
export class AuthSession {
    server: netn.ArknightsServer;
    uid: string;
    secret: string;
    seqnum: number;
    private readonly lock = new AsyncLock();

    constructor(server: netn.ArknightsServer, uid: string, secret = '', seqnum = 1) {
        this.server = server;
        this.uid = uid;
        this.secret = secret;
        this.seqnum = seqnum;
    }

    /** Whether the session is currently making a request. */
    get isLocked(): boolean {
        return this.lock.locked;
    }

    /** Acquire the lock, bump seqnum, and return the auth headers for the next request. */
    async enter(): Promise<Record<string, string>> {
        await this.lock.acquire();
        this.seqnum += 1;
        return { secret: this.secret, seqnum: String(this.seqnum), uid: this.uid };
    }

    /** Release the lock. */
    exit(): void {
        this.lock.release();
    }

    /** Run `fn` while holding the session lock, passing it the request headers. */
    async withHeaders<T>(fn: (headers: Record<string, string>) => Promise<T>): Promise<T> {
        const headers = await this.enter();
        try {
            return await fn(headers);
        } finally {
            this.exit();
        }
    }
}

/** Authentication client typing protocol. Look for implementations for more specific auth methods. */
export interface CoreAuth {
    network: netn.NetworkSession;
    authRequest(endpoint: string, options?: netn.RequestOptions): Promise<any>;
}

const CHANNEL_IDS: Partial<Record<netn.ArknightsServer, string>> = {
    cn: '1',
    bili: '2',
    en: '3',
    jp: '3',
    kr: '3',
};

const NETWORK_VERSIONS: Partial<Record<netn.ArknightsServer, string>> = {
    cn: '5',
    bili: '5',
    en: '1',
    jp: '1',
    kr: '1',
};

/** Authentication client for single sessions. */
export class Auth implements CoreAuth {
    server: netn.ArknightsServer;
    network: netn.NetworkSession;
    deviceIds: [string, string, string];
    session: AuthSession;

    constructor(server?: netn.ArknightsServer | null, network?: netn.NetworkSession) {
        const resolvedServer = server ?? network?.defaultServer ?? 'en';
        this.server = resolvedServer;
        this.network = network ?? new netn.NetworkSession(resolvedServer);
        this.session = new AuthSession(this.server, '');
        this.deviceIds = createRandomDeviceIds();
    }

    /** Find and create an appropriate auth client. */
    static create(server?: netn.ArknightsServer | null, network?: netn.NetworkSession): Auth {
        if (server === 'en' || server === 'jp' || server === 'kr') {
            return new YostarAuth(server, network);
        }
        if (server === 'cn') {
            throw new Error('Hypergryph authentication is not implemented.');
        }
        if (server === 'bili') {
            return new BilibiliAuth(server, network);
        }
        if (server === 'tw') {
            return new LongchengAuth(server, network);
        }

        return new Auth(server, network);
    }

    get uid(): string {
        return this.session.uid;
    }

    get secret(): string {
        return this.session.secret;
    }

    get seqnum(): number {
        return this.session.seqnum;
    }

    /** Send a request to an arknights server. */
    async request(
        domain: netn.ArknightsDomain | string,
        endpoint?: string | null,
        options: netn.RequestOptions = {},
    ): Promise<any> {
        if (options.server && options.server !== this.server) {
            throw new Error(`Single-session client is bound to ${JSON.stringify(this.server)} server.`);
        }

        return this.network.request(domain, endpoint, { ...options, server: this.server });
    }

    /** Send an authenticated request to the arknights game server. */
    async authRequest(endpoint: string, options: netn.RequestOptions = {}): Promise<any> {
        if (options.server && options.server !== this.server) {
            throw new Error(`Single-session client is bound to ${JSON.stringify(this.server)} server.`);
        }

        if (!this.session.uid) {
            throw new errors.NotLoggedInError();
        }

        return this.session.withHeaders((headers) =>
            this.request('gs', endpoint, { ...options, headers, server: this.server }),
        );
    }

    protected async getU8Token(channelUid: string, accessToken: string): Promise<[string, string]> {
        const channelId = CHANNEL_IDS[this.server];
        if (channelId === undefined) {
            throw new Error(`No u8 channel id mapping for server ${this.server}`);
        }

        const extension =
            channelId === '3'
                ? { type: 1, uid: channelUid, token: accessToken }
                : { uid: channelUid, access_token: accessToken };

        const body: Record<string, unknown> = {
            appId: '1',
            platform: 1,
            channelId,
            subChannel: channelId,
            extension: JSON.stringify(extension),
            worldId: channelId,
            deviceId: this.deviceIds[0],
            deviceId2: this.deviceIds[1],
            deviceId3: this.deviceIds[2],
        };
        body.sign = generateU8Sign(body);

        const data = await this.request('u8', 'user/v1/getToken', { json: body });
        const uid: string = data.uid;
        const token: string = data.token;
        this.session.uid = uid;
        return [uid, token];
    }

    protected async getSecret(uid: string, u8Token: string): Promise<string> {
        const platform: netn.ArknightsPlatform = 'Android';
        if (Object.keys(this.network.getVersion(this.server, platform)).length === 0) {
            await this.network.loadVersionConfig(this.server, platform);
        }

        const networkVersion = NETWORK_VERSIONS[this.server];
        if (networkVersion === undefined) {
            throw new Error(`No network version mapping for server ${this.server}`);
        }

        const version = this.network.getVersion(this.server, platform);
        const body = {
            platform: 1,
            networkVersion,
            assetsVersion: version.resVersion,
            clientVersion: version.clientVersion,
            token: u8Token,
            uid,
            deviceId: this.deviceIds[0],
            deviceId2: this.deviceIds[1],
            deviceId3: this.deviceIds[2],
        };
        const headers = { secret: '', seqnum: '1', uid };
        const data = await this.request('gs', 'account/login', { json: body, headers });
        const secret: string = data.secret;
        this.session.secret = secret;
        return secret;
    }

    /** Login with a channel uid and token. Overridden per auth method. */
    async loginWithToken(_channelUid: string, _token: string): Promise<void> {
        throw new Error('loginWithToken is not implemented for this auth type.');
    }

    /** Create a client from a token. */
    static async fromToken(
        server: netn.ArknightsServer,
        channelUid: string,
        token: string,
        network?: netn.NetworkSession,
    ): Promise<Auth> {
        const auth = Auth.create(server, network);
        await auth.loginWithToken(channelUid, token);
        return auth;
    }

    /** Create an auth from an already ongoing session. */
    static async fromSession(
        server: netn.ArknightsServer,
        options: { uid: string; secret: string; seqnum: string | number; network: netn.NetworkSession },
    ): Promise<Auth> {
        const auth = Auth.create(server, options.network);
        auth.session = new AuthSession(server, options.uid, options.secret, Number(options.seqnum));
        return auth;
    }
}

/** Authentication client for global (yostar) accounts. */
export class YostarAuth extends Auth {
    declare server: 'en' | 'jp' | 'kr';

    constructor(server: 'en' | 'jp' | 'kr' = 'en', network?: netn.NetworkSession) {
        super(server, network);
    }

    /** Send a request to a yostarplat endpoint. */
    async requestYostarplat(endpoint: string, data: Record<string, unknown>, deviceId?: string): Promise<any> {
        const body = JSON.stringify(data);
        const result = await this.request(YOSTAR_DOMAINS[this.server], endpoint, {
            data: body,
            headers: generateYostarplatHeaders(body, { deviceId, server: this.server }),
        });

        if (result.Code !== 200) {
            throw new errors.BaseArkprtsError(JSON.stringify(result));
        }

        return result;
    }

    /** Request to log in with a yostar account. */
    async sendEmailCode(email: string): Promise<void> {
        const body = { Account: email, Randstr: '', Ticket: '' };
        await this.requestYostarplat('yostar/send-code', body);
    }

    private async submitEmailCode(email: string, code: string): Promise<string> {
        const body = { Account: email, Code: code };
        const data = await this.requestYostarplat('yostar/get-auth', body);
        return data.Data.Token;
    }

    private async getYostarToken(email: string, emailToken: string): Promise<[string, string]> {
        const body = {
            CheckAccount: 0,
            Geetest: { CaptchaID: null, CaptchaOutput: null, GenTime: null, LotNumber: null, PassToken: null },
            OpenID: email,
            Secret: '',
            Token: emailToken,
            Type: 'yostar',
            UserName: email,
        };
        const data = await this.requestYostarplat('user/login', body);
        return [data.Data.UserInfo.ID, data.Data.UserInfo.Token];
    }

    /** Create a new guest account. */
    async createGuestAccount(username = 'Doctor'): Promise<[string, string]> {
        const deviceId = crypto.randomUUID();
        const body = {
            CheckAccount: 0,
            Geetest: { CaptchaID: null, CaptchaOutput: null, GenTime: null, LotNumber: null, PassToken: null },
            OpenID: deviceId,
            Secret: '',
            Token: '',
            Type: 'device',
            UserName: username,
        };
        const data = await this.requestYostarplat('user/login', body, deviceId);
        return [data.Data.UserInfo.ID, data.Data.UserInfo.Token];
    }

    private async bindNickname(nickname: string): Promise<void> {
        await this.authRequest('user/bindNickName', { json: { nickName: nickname } });
    }

    /** Login with a yostar token. */
    override async loginWithToken(yostarUid: string, yostarToken: string): Promise<void> {
        const [uid, u8Token] = await this.getU8Token(yostarUid, yostarToken);
        await this.getSecret(uid, u8Token);
    }

    /** Get a token from a yostar account. */
    async getTokenFromEmailCode(
        email?: string,
        code?: string,
        options: { stdin?: boolean } = {},
    ): Promise<[string, string]> {
        const { stdin = false } = options;

        if (!email) {
            if (!stdin) {
                throw new TypeError('Email not provided but stdin is disabled.');
            }
            email = await promptStdin('Enter email:');
        }

        if (!code) {
            await this.sendEmailCode(email);
            if (!stdin) {
                return ['', ''];
            }

            console.log(`Code sent to ${email}.`);
            code = await promptStdin('Enter code: ');
        }

        const yostarToken = await this.submitEmailCode(email, code);
        return this.getYostarToken(email, yostarToken);
    }

    /** Login with a yostar account. Uses stdin by default. */
    async loginWithEmailCode(
        email?: string,
        code?: string,
        options: { stdin?: boolean } = {},
    ): Promise<[string, string]> {
        const { stdin = true } = options;
        const [channelUid, token] = await this.getTokenFromEmailCode(email, code, { stdin });
        await this.loginWithToken(channelUid, token);

        if (stdin) {
            console.log(`Yostar UID: ${channelUid} Token: ${token}`);
            console.log(`Usage: loginWithToken("${channelUid}", "${token}")`);
        }

        return [channelUid, token];
    }

    /** Login as guest and return tokens. */
    async loginAsGuest(nickname?: string): Promise<[string, string]> {
        const [channelUid, yostarToken] = await this.createGuestAccount(nickname ?? 'Doctor');
        await this.loginWithToken(channelUid, yostarToken);
        await this.bindNickname(nickname ?? 'Doctor');
        return [channelUid, yostarToken];
    }
}

function randomHexSegment(n: number): string {
    const byteLen = Math.round(n / 2);
    return crypto.randomBytes(byteLen).toString('hex').slice(0, n);
}

function generateBdId(): string {
    return [8, 4, 4, 4, 12, 8, 4, 4, 4, 3].map(randomHexSegment).join('-');
}

/** Authentication client for bilibili accounts. */
export class BilibiliAuth extends Auth {
    declare server: 'bili';

    /** Bilibili pkcs1 openssl key for arknights. */
    private cipherKey = '';
    /** Extra text to go at the start of the password. */
    private passwordHash = '';

    constructor(server: 'bili' = 'bili', network?: netn.NetworkSession) {
        super(server, network);
    }

    private static signBody(body: Record<string, string>): string {
        const sortedValues = Object.keys(body)
            .sort()
            .map((key) => body[key])
            .join('');
        return crypto
            .createHash('md5')
            .update(sortedValues + '8783abfb533544c59e598cddc933d1bf')
            .digest('hex');
    }

    private signPassword(password: string): string {
        const buffer = Buffer.from(this.passwordHash + password, 'utf-8');
        const encrypted = crypto.publicEncrypt(
            { key: this.cipherKey, padding: crypto.constants.RSA_PKCS1_PADDING },
            buffer,
        );
        return encrypted.toString('base64');
    }

    private async loadCipher(): Promise<void> {
        const body: Record<string, string> = {
            merchant_id: '328',
            game_id: '952',
            server_id: '1178',
            version: '3',
            timestamp: String(Math.floor(Date.now() / 1000)),
            cipher_type: 'bili_login_rsa',
        };
        body.sign = BilibiliAuth.signBody(body);

        const resp = await fetch('https://line1-sdk-center-login-sh.biligame.net/api/external/issue/cipher/v3', {
            method: 'POST',
            body: new URLSearchParams(body),
        });
        const data: any = await resp.json();

        this.cipherKey = data.cipher_key;
        this.passwordHash = data.hash;
    }

    private async getAccessKey(username: string, password: string, bdId?: string): Promise<[string, string]> {
        await this.loadCipher();

        const body: Record<string, string> = {
            merchant_id: '328',
            game_id: '952',
            server_id: '1178',
            version: '3',
            timestamp: String(Math.floor(Date.now() / 1000)),
            bd_id: bdId ?? generateBdId(),
            user_id: username,
            pwd: this.signPassword(password),
        };
        body.sign = BilibiliAuth.signBody(body);

        const resp = await fetch('https://line1-sdk-center-login-sh.biligame.net/api/external/login/v3', {
            method: 'POST',
            body: new URLSearchParams(body),
        });
        const data: any = await resp.json();

        return [data.uid, data.access_key];
    }

    /** Login with an access key. */
    override async loginWithToken(channelUid: string, accessToken: string): Promise<void> {
        const [uid, u8Token] = await this.getU8Token(channelUid, accessToken);
        await this.getSecret(uid, u8Token);
    }

    /** Get a token from a bilibili account. */
    async getTokenFromPassword(
        username?: string,
        password?: string,
        options: { bdId?: string; stdin?: boolean } = {},
    ): Promise<[string, string]> {
        const { bdId, stdin = false } = options;

        if (!username || !password) {
            if (!stdin) {
                throw new TypeError('Password not provided but stdin is disabled.');
            }

            username = await promptStdin('Enter username: ');
            password = await promptStdin('Enter password: ');
        }

        return this.getAccessKey(username, password, bdId);
    }

    /** Login with a bilibili account. */
    async login(
        username?: string,
        password?: string,
        options: { bdId?: string; stdin?: boolean } = {},
    ): Promise<[string, string]> {
        const { bdId, stdin = true } = options;
        const [channelUid, accessToken] = await this.getTokenFromPassword(username, password, { bdId, stdin });
        await this.loginWithToken(channelUid, accessToken);

        if (stdin) {
            console.log(`Channel UID: ${channelUid} Access key: ${accessToken}`);
            console.log(`Usage: loginWithToken("${channelUid}", "${accessToken}")`);
        }

        return [channelUid, accessToken];
    }
}

/** Authentication client for taiwan accounts. */
export class LongchengAuth extends Auth {
    declare server: 'tw';

    constructor(server: 'tw' = 'tw', network?: netn.NetworkSession) {
        super(server, network);
    }

    /** Login with an access token. */
    override async loginWithToken(channelUid: string, accessToken: string): Promise<void> {
        const [uid, u8Token] = await this.getU8Token(channelUid, accessToken);
        await this.getSecret(uid, u8Token);
    }
}

/** Authentication client for multiple sessions. */
export class MultiAuth implements CoreAuth {
    network: netn.NetworkSession;
    /** Maximum number of concurrent sessions per server. May be exceeded if many are created at once. */
    maxSessions: number;
    sessions: AuthSession[] = [];

    constructor(maxSessions = 6, network?: netn.NetworkSession) {
        this.network = network ?? new netn.NetworkSession();
        this.maxSessions = maxSessions;
    }

    protected getFreeSession(server: netn.ArknightsServer): AuthSession | undefined {
        return this.sessions.find((session) => session.server === server && !session.isLocked);
    }

    private async waitForFreeSession(server: netn.ArknightsServer): Promise<AuthSession> {
        for (;;) {
            await sleep(100);
            const session = this.getFreeSession(server);
            if (session) {
                return session;
            }
        }
    }

    protected async createNewSession(_server: netn.ArknightsServer): Promise<AuthSession> {
        throw new Error('No method for creating new sessions specified.');
    }

    /** Send a request to an arknights server. */
    async request(
        domain: netn.ArknightsDomain | string,
        endpoint?: string | null,
        options: netn.RequestOptions = {},
    ): Promise<any> {
        return this.network.request(domain, endpoint, options);
    }

    /** Send an authenticated request to the arknights game server. */
    async authRequest(endpoint: string, options: netn.RequestOptions = {}): Promise<any> {
        const server = options.server ?? this.network.defaultServer ?? undefined;
        if (!server) {
            throw new Error('No default server set.');
        }

        let session = this.getFreeSession(server);
        if (!session && this.sessions.filter((s) => s.server === server).length >= this.maxSessions) {
            session = await this.waitForFreeSession(server);
        }
        if (!session) {
            session = await this.createNewSession(server);
            this.sessions.push(session);
        }

        return session.withHeaders((headers) => this.request('gs', endpoint, { ...options, headers, server }));
    }

    /** Add a session to the list of sessions. */
    addSession(session: AuthSession | Auth | MultiAuth): void {
        if (session instanceof AuthSession) {
            this.sessions.push(session);
        } else if (session instanceof Auth) {
            this.sessions.push(session.session);
        } else if (session instanceof MultiAuth) {
            this.sessions.push(...session.sessions);
        } else {
            throw new TypeError('Invalid session type');
        }
    }
}

/** Authentication client for dynamically generating guest accounts. */
export class GuestAuth extends MultiAuth {
    /** Location of stored guest authentication. `null` disables caching. */
    cachePath: string | null;
    /** Upcoming accounts that are yet to be loaded. */
    upcomingAuth: RawAuthMapping[];

    constructor(
        options: {
            maxSessions?: number;
            /** Cache location: a path, a preloaded credential list, or `false` to disable caching. */
            cache?: string | RawAuthMapping[] | false | null;
            network?: netn.NetworkSession;
        } = {},
    ) {
        const { maxSessions = 6, cache, network } = options;
        super(maxSessions, network);

        this.upcomingAuth = [];
        if (cache === false) {
            this.cachePath = null;
        } else if (typeof cache === 'string') {
            this.cachePath = path.resolve(cache.startsWith('~') ? path.join(os.homedir(), cache.slice(1)) : cache);
        } else if (cache === undefined || cache === null) {
            this.cachePath = path.join(netn.APPDATA_DIR, 'arkprts_auth_cache.json');
        } else {
            this.cachePath = null;
            this.upcomingAuth = [...cache];
        }

        if (this.cachePath) {
            fs.mkdirSync(path.dirname(this.cachePath), { recursive: true });
            this.upcomingAuth.push(...this.loadCache());
        }
    }

    private loadCache(): RawAuthMapping[] {
        if (!this.cachePath || !fs.existsSync(this.cachePath)) {
            return [];
        }

        return JSON.parse(fs.readFileSync(this.cachePath, 'utf-8'));
    }

    private saveCache(data: RawAuthMapping[]): void {
        if (!this.cachePath) {
            return;
        }

        fs.writeFileSync(this.cachePath, JSON.stringify(data));
    }

    private appendToCache(server: netn.ArknightsServer, channelUid: string, token: string): void {
        if (!this.cachePath) {
            return;
        }

        const data = this.loadCache();
        data.push({ server, channelUid, token });
        this.saveCache(data);
    }

    private async loadUpcomingSession(server: netn.ArknightsServer): Promise<AuthSession | null> {
        const index = this.upcomingAuth.findIndex((auth) => auth.server === server);
        if (index === -1) {
            return null;
        }

        const [auth] = this.upcomingAuth.splice(index, 1);

        try {
            const created = await Auth.fromToken(server, auth!.channelUid, auth!.token, this.network);
            return created.session;
        } catch (e) {
            if (e instanceof errors.BaseArkprtsError) {
                const data = this.loadCache().filter(
                    (a) => !(a.server === auth!.server && a.channelUid === auth!.channelUid && a.token === auth!.token),
                );
                this.saveCache(data);
                return null;
            }

            throw e;
        }
    }

    protected override async createNewSession(server: netn.ArknightsServer): Promise<AuthSession> {
        if (server !== 'en' && server !== 'jp' && server !== 'kr') {
            throw new Error('Guest accounts are only supported on the global server.');
        }

        const existing = await this.loadUpcomingSession(server);
        if (existing) {
            return existing;
        }

        const auth = new YostarAuth(server, this.network);
        const [channelUid, token] = await auth.loginAsGuest();
        this.appendToCache(server, channelUid, token);
        return auth.session;
    }
}
