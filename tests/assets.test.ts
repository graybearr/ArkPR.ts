/**
 * Assets tests: the tarball fallback filter must strip the github top-level dir before matching
 * `allow`, otherwise the git-less download path silently extracts nothing.
 */

import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import * as tar from 'tar';

import { decompressTarball } from '../dist/assets/git.js';

async function makeFixtureTarball(dir: string): Promise<string> {
    // emulate a github tarball: everything nested under a `<repo>-<hash>/` top directory.
    const top = path.join(dir, 'src', 'myrepo-deadbeef');
    fs.mkdirSync(path.join(top, 'gamedata', 'excel'), { recursive: true });
    fs.writeFileSync(path.join(top, 'gamedata', 'excel', 'character_table.json'), '{"ok":true}');
    fs.writeFileSync(path.join(top, 'README.md'), 'readme');

    const tarballPath = path.join(dir, 'repo.tar.gz');
    await tar.create({ file: tarballPath, cwd: path.join(dir, 'src'), gzip: true }, ['myrepo-deadbeef']);
    return tarballPath;
}

test('decompressTarball strips the top dir and keeps files matching allow', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpr-tar-'));
    try {
        const tarballPath = await makeFixtureTarball(dir);
        const dest = path.join(dir, 'out');

        await decompressTarball(tarballPath, dest, 'gamedata/excel/*');

        // the excel file is kept, written WITHOUT the top-level directory prefix...
        const kept = path.join(dest, 'gamedata', 'excel', 'character_table.json');
        assert.ok(fs.existsSync(kept), 'expected gamedata/excel/character_table.json to be extracted');
        assert.equal(fs.readFileSync(kept, 'utf-8'), '{"ok":true}');

        // ...and the non-matching README is filtered out.
        assert.ok(!fs.existsSync(path.join(dest, 'README.md')), 'README.md should be filtered out');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('decompressTarball with default allow keeps everything', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpr-tar-'));
    try {
        const tarballPath = await makeFixtureTarball(dir);
        const dest = path.join(dir, 'out');

        await decompressTarball(tarballPath, dest);

        assert.ok(fs.existsSync(path.join(dest, 'gamedata', 'excel', 'character_table.json')));
        assert.ok(fs.existsSync(path.join(dest, 'README.md')));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
