/**
 * Models used by arkprts.
 *
 * Unlike the python original, `data.ts`/`social.ts`/`battle.ts` each define their own
 * `Character`/`Avatar`/`Skill`/`AssistChar` classes and TS won't silently let re-exports collide,
 * so only the top-level result types are flattened here. Reach into `dataModels`/`socialModels`/
 * `battleModels` for the finer-grained building blocks.
 */

export { BaseModel, type GameData, fixAmiyaRaw, parseTimestamp } from './base.js';

export { User } from './data.js';
export { Player, PartialPlayer } from './social.js';
export { BattleReplay } from './battle.js';

export * as dataModels from './data.js';
export * as socialModels from './social.js';
export * as battleModels from './battle.js';
