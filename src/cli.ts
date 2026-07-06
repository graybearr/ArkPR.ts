#!/usr/bin/env node
/** Entry-point. */

import * as arkprts from './index.js';

interface Args {
    channelUid?: string;
    token: string;
    server: string;
    guest: boolean;
    command?: string;
    nickname?: string;
    endpoint?: string;
    payload: string;
}

function parseArgs(argv: string[]): Args {
    const args: Args = { token: '', server: 'en', guest: false, payload: '{}' };
    const positional: string[] = [];

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--channel-uid') args.channelUid = argv[++i];
        else if (arg === '--token') args.token = argv[++i] ?? '';
        else if (arg === '--server') args.server = argv[++i] ?? 'en';
        else if (arg === '--guest') args.guest = true;
        else if (arg === '--log-level')
            i++; // accepted, no-op (no logging framework in this port)
        else positional.push(arg!);
    }

    args.command = positional[0];
    if (args.command === 'search') {
        args.nickname = positional[1];
    } else if (args.command === 'api') {
        args.endpoint = positional[1];
        if (positional[2] !== undefined) args.payload = positional[2];
    }

    return args;
}

async function search(client: arkprts.Client, nickname?: string): Promise<void> {
    const players = nickname ? await client.searchPlayers(nickname, { limit: 10 }) : await client.getFriends();

    if (!nickname) {
        console.log('Friends:\n');
    }

    for (const player of players) {
        if (player.level < 5) continue;

        console.log(`${player.nickname}#${player.nickNumber} (${player.uid}) Lvl ${player.level}`);
        console.log(`Resume: ${player.resume}`);

        const secretaryName = client.assets.fullCharacterTable[player.secretary]?.name ?? player.secretary;
        console.log(
            `Current stage: ${player.mainStageProgress} | Characters: ${player.charCnt} | Furniture: ${player.furnCnt} | Secretary: ${secretaryName}`,
        );
        console.log(`Playing since: ${player.registerTs?.toISOString()}`);
        console.log(`Last Online: ${player.lastOnlineTime?.toISOString()}`);

        let line = 'Support Operators: ';
        for (const char of player.assistCharList) {
            if (!char) continue;
            // static data may be missing for very recent or region-exclusive operators the
            // community gamedata dump hasn't caught up with yet; fall back to the raw id.
            const staticName = char.static?.name ?? char.charId;
            line += `${staticName} E${char.evolvePhase}L${char.level}`;
            if (char.skills.length) {
                line += ` S${char.skillIndex + 1}M${char.skills[char.skillIndex]!.specializeLevel}`;
            }
            line += '  ';
        }
        console.log(line);
        console.log();
    }

    await client.network.close();
}

async function api(client: arkprts.Client, endpoint?: string, payload?: string): Promise<void> {
    if (!endpoint) {
        throw new Error('Missing endpoint argument');
    }

    try {
        const data = await client.auth.authRequest(endpoint, {
            json: payload ? JSON.parse(payload) : undefined,
            handleErrors: false,
        });
        process.stdout.write(JSON.stringify(data, null, 4));
    } finally {
        await client.auth.network.close();
    }

    process.stdout.write('\n');
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    const server = args.server as arkprts.ArknightsServer;

    let auth: arkprts.CoreAuth;
    if (args.channelUid && args.token) {
        const yostarAuth = new arkprts.YostarAuth(server as 'en' | 'jp' | 'kr');
        await yostarAuth.loginWithToken(args.channelUid, args.token);
        auth = yostarAuth;
    } else if (args.guest || (args.command === 'search' && args.nickname)) {
        const guestAuth = new arkprts.GuestAuth({ maxSessions: 1 });
        guestAuth.network.defaultServer = server;
        auth = guestAuth;
    } else {
        const yostarAuth = new arkprts.YostarAuth(server as 'en' | 'jp' | 'kr');
        await yostarAuth.loginWithEmailCode();
        auth = yostarAuth;
    }

    const client = new arkprts.Client({ auth });

    if (!client.assets.loaded) {
        console.error(`Downloading game data for ${server} (this only happens once, may take a while)...`);
        await client.updateAssets({ server });
        console.error('Game data ready.');
    }

    if (args.command === 'search') {
        await search(client, args.nickname);
    } else if (args.command === 'api') {
        await api(client, args.endpoint, args.payload);
    } else {
        console.error(`Unknown command: ${args.command}. Use "search" or "api".`);
        process.exitCode = 1;
    }
}

main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
