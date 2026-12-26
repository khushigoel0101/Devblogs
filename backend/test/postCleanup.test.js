import test from 'node:test';
import assert from 'node:assert/strict';
import { startPostCleanup } from '../jobs/cleanupDeletedPosts.js';
import prisma from '../config/db.js';
import { cleanupDeletedPosts } from '../services/postService.js';

test('cleanup commits each batch separately and preserves progress on lock contention', async t => {
    const batches = [null, 0, 1000, null, 1000, 1000, 5];
    const original = prisma.$transaction;
    t.after(() => { prisma.$transaction = original; });
    prisma.$transaction = async run => {
        assert.ok(batches.length, 'unexpected extra transaction');
        const count = batches.shift();
        let deletes = 0;
        const result = await run({
            $queryRaw: async () => [{ acquired: count !== null }],
            $executeRaw: async () => {
                assert.equal(++deletes, 1);
                return count;
            },
        });
        assert.equal(deletes, count === null ? 0 : 1);
        return result;
    };

    assert.equal(await cleanupDeletedPosts(), null);
    assert.equal(await cleanupDeletedPosts(), 0);
    assert.equal(await cleanupDeletedPosts(), 1000);
    assert.equal(await cleanupDeletedPosts(), 2005);
    assert.equal(batches.length, 0);
});

test('cleanup runs at midnight IST and distinguishes skipped, empty, failed and successful runs', async t => {
    const logs = [];
    const logger = {
        info: (...args) => logs.push(['info', ...args]),
        error: (...args) => logs.push(['error', ...args]),
    };
    const failure = new Error('Database unavailable');
    const results = [null, 0, failure, 3];
    const task = startPostCleanup(async () => {
        const result = results.shift();
        if (result instanceof Error) throw result;
        return result;
    }, logger);
    t.after(() => task.destroy());

    const [first, second] = task.getNextRuns(2);
    assert.equal(first.toISOString().slice(11), '18:30:00.000Z');
    assert.equal(second - first, 86400000);
    for (let i = 0; i < 4; i++) await task.execute();

    assert.match(logs[0][1], /skipped/);
    assert.deepEqual(logs[1][2], { deleted: 0 });
    assert.equal(logs[2][0], 'error');
    assert.equal(logs[2][2], failure);
    assert.deepEqual(logs[3][2], { deleted: 3 });
});
