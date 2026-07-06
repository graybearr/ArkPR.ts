# ArkPR.ts

A TypeScript library for the Arknights game API. Handles login, reading player and account data, and downloading static game data. Interacts with the game servers directly.

TypeScript port of the Python library [ArkPRTS](https://github.com/ashleney/ArkPRTS). Unofficial, uses the game's private API.

## Feature

- Login to global (Yostar), Bilibili, and Taiwan servers (email code / token / id·password)
- Read other players' public data through a guest session, no login needed
- Parse user data into typed models (operators, inventory, friends, etc.)
- Auto-download static game data and read names/descriptions via `.static`
- Call any endpoint yourself with `request<T>()` when you need raw JSON
- `AutomationClient` for write actions (check-in, base, gacha, battles)

> **Disclaimer:** `AutomationClient` sends real write actions to your account and can get you banned. Use it at your own risk.

## Install

```sh
npm install arkpr.ts
```

Requires Node 18+ (uses the built-in `fetch`).

To build it yourself:

```sh
git clone https://github.com/graybearr/ArkPR.ts
cd ArkPR.ts
npm install
npm run build
```

## Usage

Read public data (no account needed):

```ts
import { Client } from "arkpr.ts";

const client = new Client({ server: "en" });

for (const player of await client.searchPlayers("Kal'tsit", { limit: 5 })) {
  console.log(`${player.nickname}#${player.nickNumber} Lv.${player.level}`);
}
```

Log in with an email code to read your own data:

```ts
import { Client, YostarAuth } from "arkpr.ts";

const auth = new YostarAuth("en");
const [uid, token] = await auth.loginWithEmailCode("doctor@example.com");
// keep uid + token to skip the email step next time:
//   await auth.loginWithToken(uid, token);

const me = new Client({ auth });
const { status, troop } = await me.getData();

console.log(`${status.nickname}, sanity ${status.currentAp}/${status.maxAp}`);
console.log(`${Object.keys(troop.chars).length} operators owned`);
```

Auth class per server:

- `en` / `jp` / `kr` → `YostarAuth` (`loginWithEmailCode` or `loginWithToken`)
- `bili` → `BilibiliAuth` (`login(username, password)`)
- `tw` → `LongchengAuth` (`loginWithToken`)

Supports `en`, `jp`, `kr`, `bili`, and `tw`. Only the global servers (`en`, `jp`, `kr`) work without logging in, via guest sessions. `cn` (Hypergryph) login isn't implemented.

`GuestAuth` is the default when you call `new Client()` without auth; it creates and caches guest accounts.

Returned data are typed models. For anything they don't cover, use the raw versions (`getRawData`, `getRawPlayerInfo`, etc.), or call the endpoint directly:

```ts
const sync = await me.request<{ user: unknown }>("account/syncData", { json: { platform: 1 } });
```

Static data downloads on first use. The `assets` option sets where it's saved, or disables it:

```ts
new Client({ auth });                       // download to an app-data dir
new Client({ auth, assets: "./gamedata" }); // custom location
new Client({ auth, assets: false });        // don't download

client.assets.getOperator("char_002_amiya").name;
```

## Examples

Get all of your operators:

```ts
const data = await me.getData();
for (const char of Object.values(data.troop.chars)) {
  console.log(char.charId);
}
```

Get your inventory:

```ts
const user = await me.getData();

// normal items
for (const [id, count] of Object.entries(user.inventory)) {
  if (count > 0) console.log(id, count);
}
// basic items like originium or certificates
for (const [id, count] of Object.entries(user.status.basicItemInventory)) {
  if (count > 0) console.log(id, count);
}
// consumables with an expiry
for (const [id, subitems] of Object.entries(user.consumable)) {
  for (const item of Object.values(subitems)) {
    if (item.count > 0) console.log(id, item.ts, item.count);
  }
}
```

Create a second client from an existing one, reusing its network and assets:

```ts
const publicClient = new Client();

const auth = new YostarAuth("en", publicClient.network);
await auth.loginWithToken("uid", "token");
const privateClient = new Client({ auth, assets: publicClient.assets });
```

Get auth tokens for a user on your own site, splitting the send and exchange steps:

```ts
// on POST /code
await auth.sendEmailCode(email);

// on POST /login
const [uid, token] = await auth.getTokenFromEmailCode(email, code);
```

## CLI

```sh
npx arkpr.ts --server en search "Doctor"
npx arkpr.ts --channel-uid <uid> --token <token> --server en api account/syncData '{"platform":1}'
```

## Differences from ArkPRTS

- `BundleAssets` (raw Unity bundle extraction) isn't ported, since there's no JS equivalent. Assets come from `GitAssets`, which pulls the community gamedata repos.
- `Status.currentAp` fixes a sign bug in the original that subtracted sanity regen instead of adding it, and caps at `maxAp`.
- No pydantic-style runtime validation. JSON is mapped directly onto the typed classes.

## License

[GPL-3.0](./LICENSE)

## Credits

- [ashleney/ArkPRTS](https://github.com/ashleney/ArkPRTS) (the original)
- [Kengxxiao/ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData) (gamedata dump)
