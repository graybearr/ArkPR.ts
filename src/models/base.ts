/** Client-aware model base and shared model helpers. */

import type { CoreClient } from '../client.js';

/**
 * A parsed game-data / static-data object.
 *
 * The excel gamedata tables are large, deeply-nested, and only loosely documented, so they are
 * intentionally left untyped. Access fields with the exact (mostly camelCase) keys the game uses.
 */
export type GameData = Record<string, any>;

/**
 * Parse an arknights timestamp.
 *
 * Arknights provides timestamps as unix seconds. 0 and -1 both mean "unset".
 */
export function parseTimestamp(timestamp: number): Date | null {
    if (timestamp === 0 || timestamp === -1) {
        return null;
    }

    return new Date(Math.trunc(timestamp) * 1000);
}

/** Client-aware base model. Subclasses assign their fields in the constructor. */
export abstract class BaseModel {
    client: CoreClient;

    constructor(client: CoreClient) {
        this.client = client;
    }
}

/**
 * Flatten Amiya-like data to only keep the selected form, mirroring `_fix_amiya`.
 *
 * Some characters (namely Amiya) ship a `tmpl` map of alternate forms. Callers pass a `parse`
 * function used both to build each variation and (after flattening) the primary model.
 */
export function fixAmiyaRaw<T>(
    raw: Record<string, any>,
    parse: (raw: Record<string, any>) => T,
): { raw: Record<string, any>; variations: Record<string, T> } {
    const tmpl = raw?.tmpl as Record<string, any> | undefined;
    if (!tmpl || Object.keys(tmpl).length === 0) {
        return { raw, variations: {} };
    }

    const variations: Record<string, T> = {};
    for (const [tmplId, tmplData] of Object.entries(tmpl)) {
        variations[tmplId] = parse({ ...raw, ...tmplData, tmpl: {}, charId: tmplId });
    }

    const currentTmpl = raw.currentTmpl ?? raw.tmplId;
    const current = tmpl[currentTmpl] ?? Object.values(tmpl)[0];
    const flattened = { ...raw, ...current, charId: currentTmpl };

    return { raw: flattened, variations };
}
