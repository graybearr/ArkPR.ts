/**
 * Direct asset download — NOT PORTED.
 *
 * The python original downloads Arknights' raw unity asset bundles and extracts them with
 * UnityPy (+ flatc, pycryptodome, bson, lz4). There is no maintained JS/TS equivalent of UnityPy —
 * the closest npm packages (`unity-parser`, etc.) target Unity 5.x and can't read the modern
 * LZ4/TypeTree bundle format Arknights ships. Reimplementing a unity asset bundle parser from
 * scratch is a large project on its own, out of scope for this port.
 *
 * Use `GitAssets` (`./git.js`) instead — it downloads the same excel gamedata tables from
 * community-maintained git repositories and is the default assets backend for this library.
 *
 * If you specifically need direct bundle extraction, the pragmatic option is shelling out to the
 * original python `arkprts[assets]` package via `node:child_process` and consuming its output —
 * this class deliberately throws instead of pretending to support it.
 */

import * as netn from '../network.js';
import { Assets, type PathLike } from './base.js';

export class BundleAssets extends Assets {
    directory: string;
    network: netn.NetworkSession;

    constructor(
        directory?: PathLike | null,
        options: {
            defaultServer?: netn.ArknightsServer | null;
            defaultPlatform?: netn.ArknightsPlatform | null;
            network?: netn.NetworkSession;
        } = {},
    ) {
        super({ defaultServer: options.defaultServer, defaultPlatform: options.defaultPlatform });
        this.directory = directory ?? netn.APPDATA_DIR;
        this.network = options.network ?? new netn.NetworkSession(this.defaultServer);
    }

    async updateAssets(): Promise<void> {
        throw new Error(
            'BundleAssets is not supported in this port (no JS unity bundle parser available). Use GitAssets instead.',
        );
    }

    getFile(_path: string, _server?: netn.ArknightsServer | null): Buffer {
        throw new Error(
            'BundleAssets is not supported in this port (no JS unity bundle parser available). Use GitAssets instead.',
        );
    }
}
