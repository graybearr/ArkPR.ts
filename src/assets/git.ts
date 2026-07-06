/**
 * Git managed asset interface.
 *
 * Downloads gamedata (excel tables only) from third-party community git repositories, since
 * there is no practical way to parse the game's own unity asset bundles in this ecosystem
 * (see `bundle.ts`). This is the only assets backend shipped by this port.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import * as tar from 'tar';

import * as netn from '../network.js';
import { Assets, type PathLike } from './base.js';

interface RepoInfo {
    repo: string;
    destination: string;
    branch: string;
}

const LANGUAGE_REPOSITORIES: Record<netn.ArknightsServer, { info: RepoInfo; subdir: string }> = {
    cn: {
        info: { repo: 'Kengxxiao/ArknightsGameData', destination: 'ArknightsGameData', branch: 'master' },
        subdir: 'ArknightsGameData/zh_CN',
    },
    bili: {
        info: { repo: 'Kengxxiao/ArknightsGameData', destination: 'ArknightsGameData', branch: 'master' },
        subdir: 'ArknightsGameData/zh_CN',
    },
    en: {
        info: { repo: 'Kengxxiao/ArknightsGameData_YoStar', destination: 'ArknightsGameData_YoStar', branch: 'main' },
        subdir: 'ArknightsGameData_YoStar/en_US',
    },
    jp: {
        info: { repo: 'Kengxxiao/ArknightsGameData_YoStar', destination: 'ArknightsGameData_YoStar', branch: 'main' },
        subdir: 'ArknightsGameData_YoStar/ja_JP',
    },
    kr: {
        info: { repo: 'Kengxxiao/ArknightsGameData_YoStar', destination: 'ArknightsGameData_YoStar', branch: 'main' },
        subdir: 'ArknightsGameData_YoStar/ko_KR',
    },
    tw: {
        info: {
            repo: 'ArknightsAssets/ArknightsGamedata',
            destination: 'ArknightsAssets_ArknightsGamedata',
            branch: 'master',
        },
        subdir: 'ArknightsAssets_ArknightsGamedata/tw',
    },
};

async function getGithubRepositoryCommit(repository: string, branch = 'HEAD'): Promise<string> {
    const resp = await fetch(`https://api.github.com/repos/${repository}/commits/${branch}`);
    if (!resp.ok) {
        throw new Error(`GitHub API error ${resp.status} while resolving commit for ${repository}`);
    }
    const data: any = await resp.json();
    return data.sha;
}

async function downloadGithubTarball(repository: string, destination: PathLike, branch = 'HEAD'): Promise<PathLike> {
    fs.mkdirSync(path.dirname(destination), { recursive: true });

    const url =
        branch === 'HEAD'
            ? `https://api.github.com/repos/${repository}/tarball`
            : `https://github.com/${repository}/archive/refs/heads/${branch}.tar.gz`;

    const resp = await fetch(url);
    if (!resp.ok || !resp.body) {
        throw new Error(`Failed to download tarball for ${repository}: HTTP ${resp.status}`);
    }

    await pipeline(Readable.fromWeb(resp.body as any), fs.createWriteStream(destination));
    return destination;
}

function fnmatchToRegex(pattern: string): RegExp {
    const escaped = pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.');
    return new RegExp(`^${escaped}$`);
}

/** Decompress a tarball without its top-level directory, keeping only files matching `allow`. */
export async function decompressTarball(tarballPath: PathLike, destination: PathLike, allow = '*'): Promise<void> {
    fs.mkdirSync(destination, { recursive: true });
    const matcher = fnmatchToRegex(allow);

    await tar.extract({
        file: tarballPath,
        cwd: destination,
        strip: 1,
        // node-tar passes the full archive path (`repo-hash/gamedata/excel/x.json`) to the filter and
        // only applies `strip` when writing. `allow` patterns like `gamedata/excel/*` are written
        // relative to the repo root, so drop the leading top-level segment before matching — otherwise
        // nothing matches and the git-less fallback silently extracts zero files.
        filter: (entryPath: string) => {
            const relative = entryPath.replace(/^[^/]*\/+/, '');
            return matcher.test(relative);
        },
    });
}

/** Download a repository from github as a tarball, only if the commit changed since last time. */
async function downloadRepository(
    repository: string,
    destination: PathLike,
    options: { allow?: string; branch?: string; force?: boolean } = {},
): Promise<void> {
    const { allow = '*', branch = 'HEAD', force = false } = options;
    const commitFile = path.join(destination, 'commit.txt');

    if (!force && fs.existsSync(commitFile) && Date.now() - fs.statSync(commitFile).mtimeMs < 60_000) {
        return;
    }

    let commit: string;
    try {
        commit = await getGithubRepositoryCommit(repository, branch);
    } catch {
        if (!force && fs.existsSync(commitFile)) {
            return;
        }
        commit = 'null';
    }

    if (!force && fs.existsSync(commitFile) && fs.readFileSync(commitFile, 'utf-8') === commit) {
        return;
    }

    const tarballPath = path.join(destination, `${repository.split('/').pop()}.tar.gz`);
    await downloadGithubTarball(repository, tarballPath, branch);
    await decompressTarball(tarballPath, destination, allow);

    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(commitFile, commit);
}

function runGit(args: string[], cwd: string): Promise<number> {
    return new Promise((resolve, reject) => {
        const proc = spawn('git', args, { cwd, stdio: 'ignore' });
        proc.on('error', reject);
        proc.on('close', (code) => resolve(code ?? 1));
    });
}

async function checkGitInstalled(): Promise<boolean> {
    try {
        return (await runGit(['--version'], process.cwd())) === 0;
    } catch {
        return false;
    }
}

async function updateGitRepository(repository: string, directory: PathLike, branch = 'HEAD'): Promise<void> {
    const gitDir = path.join(directory, '.git');

    if (!fs.existsSync(gitDir)) {
        if (fs.existsSync(directory)) {
            fs.rmSync(directory, { recursive: true, force: true });
        }
        fs.mkdirSync(directory, { recursive: true });

        const args = [
            'clone',
            '--depth=1',
            ...(branch === 'HEAD' ? [] : ['--branch', branch]),
            `https://github.com/${repository}.git`,
            '.',
        ];
        const code = await runGit(args, directory);
        if (code !== 0) {
            throw new Error(`git clone failed for ${repository}`);
        }
    } else {
        const code = await runGit(['pull'], directory);
        if (code !== 0) {
            if (branch === 'HEAD') {
                throw new Error(`Failed to pull ${repository} while unaware of the desired branch.`);
            }

            await runGit(['fetch', '--all', '--prune'], directory);
            await runGit(['reset', '--hard', `origin/${branch}`], directory);
            await runGit(['clean', '-fdx'], directory);
            await runGit(['gc', '--prune=now', '--aggressive'], directory);
        }
    }
}

/** Update a repository, using the git CLI if available and falling back to a tarball download. */
async function updateRepository(
    repository: string,
    directory: PathLike,
    options: { allow?: string; branch?: string; force?: boolean } = {},
): Promise<void> {
    const { allow = '*', branch = 'HEAD', force = false } = options;

    if (await checkGitInstalled()) {
        await updateGitRepository(repository, directory, branch);
    } else {
        await downloadRepository(repository, directory, { allow, branch, force });
    }
}

/** Game assets client downloaded through 3rd party git repositories. */
export class GitAssets extends Assets {
    /** Parent directory of downloaded repositories. */
    parentDirectory: string;

    constructor(
        parentDirectory?: PathLike | null,
        options: {
            defaultServer?: netn.ArknightsServer | null;
            defaultPlatform?: netn.ArknightsPlatform | null;
            jsonLoads?: (data: Buffer | string) => any;
        } = {},
    ) {
        super({
            defaultServer: options.defaultServer ?? 'en',
            defaultPlatform: options.defaultPlatform,
            jsonLoads: options.jsonLoads,
        });

        this.parentDirectory = parentDirectory ?? netn.APPDATA_DIR;
    }

    /** Update game data (excel tables only). */
    async updateAssets(
        options: {
            server?: netn.ArknightsServer | netn.ArknightsServer[] | null;
            force?: boolean;
        } = {},
    ): Promise<void> {
        const { server, force = false } = options;
        const servers = Array.isArray(server)
            ? server
            : server
              ? [server]
              : (Object.keys(LANGUAGE_REPOSITORIES) as netn.ArknightsServer[]);

        const seen = new Set<string>();
        for (const s of servers) {
            const { info } = LANGUAGE_REPOSITORIES[s];
            const key = `${info.repo}:${info.destination}:${info.branch}`;
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);

            await updateRepository(info.repo, path.join(this.parentDirectory, info.destination), {
                allow: 'gamedata/excel/*',
                branch: info.branch,
                force,
            });
        }

        this.loaded = true;
    }

    /** Get an extracted asset file. */
    getFile(filePath: string, server?: netn.ArknightsServer | null): Buffer {
        const target = server ?? this.defaultServer;
        const { subdir } = LANGUAGE_REPOSITORIES[target];
        return fs.readFileSync(path.join(this.parentDirectory, subdir, filePath));
    }
}
