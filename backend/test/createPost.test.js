import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createAccessToken } from '../utils/authTokens.js';

test('POST /api/posts authenticates authors and shares normalized tags', {
    skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a migrated test database',
}, async t => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.ACCESS_TOKEN_SECRET = randomUUID();
    const { default: db } = await import('../config/db.js');
    const { default: posts } = await import('../routes/postRoutes.js');
    const { errorHandler } = await import('../middlewares/errorHandler.js');
    const app = express();
    app.use(express.json());
    app.use('/api/posts', posts);
    app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');
    const email = randomUUID() + '@example.com';
    const names = ['existing', 'new', 'shared'].map(prefix => prefix + randomUUID().slice(0, 10));
    const [existing, fresh, shared] = names;
    t.after(async () => {
        server.close();
        await db.post.deleteMany({ where: { author: { email } } });
        await db.tag.deleteMany({ where: { name: { in: names } } });
        await db.user.deleteMany({ where: { email } });
        await db.$disconnect();
    });
    await once(server, 'listening');
    const author = await db.user.create({ data: { email, name: 'Test', password: 'unused' } });
    const token = createAccessToken(author.id);
    const submit = (body, auth = token) => fetch(`http://127.0.0.1:${server.address().port}/api/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: `Bearer ${auth}` }) },
        body: JSON.stringify(body),
    });
    const input = { title: '  First post  ', content: 'My first post.' };
    assert.equal((await submit(input, null)).status, 401);
    assert.equal((await submit(input, 'invalid')).status, 401);
    assert.equal((await submit({ ...input, authorId: author.id + 1 })).status, 400);
    assert.equal(await db.post.count({ where: { authorId: author.id } }), 0);

    const draft = await submit(input);
    assert.equal(draft.status, 201);
    const { data } = await draft.json();
    assert.equal(data.authorId, author.id);
    assert.equal(data.title, 'First post');
    assert.equal(data.published, false);
    assert.deepEqual(data.tags, []);

    await db.tag.create({ data: { name: existing } });
    const response = await submit({
        ...input, published: true, tags: [fresh, existing, ' ' + fresh.toUpperCase() + ' '],
    });
    assert.equal(response.status, 201);
    const published = (await response.json()).data;
    assert.equal(published.published, true);
    assert.deepEqual(published.tags, [{ name: existing }, { name: fresh }]);

    const concurrent = await Promise.all(['First', 'Second'].map(title =>
        submit({ ...input, title, tags: [shared] })
    ));
    assert.deepEqual(concurrent.map(r => r.status), [201, 201]);
    assert.equal(await db.post.count({ where: { authorId: author.id, tags: { some: { name: shared } } } }), 2);
    assert.equal(await db.post.count({ where: { authorId: author.id } }), 4);

    await t.test('public feed hides drafts and private fields and handles timestamp ties', async () => {
        const feed = async params => fetch(
            `http://127.0.0.1:${server.address().port}/api/posts?${new URLSearchParams(params)}`
        );
        assert.equal((await feed({ cursor: 'broken' })).status, 400);
        assert.equal((await feed({ limit: 51 })).status, 400);
        const createdAt = new Date('2099-01-01T00:00:00.000Z');
        await db.post.update({ where: { id: published.id }, data: { createdAt } });
        const latest = await db.post.create({
            data: { ...input, authorId: author.id, published: true, createdAt },
        });
        await db.post.update({ where: { id: data.id }, data: { createdAt } });
        const first = await (await feed({ limit: 1 })).json();
        assert.deepEqual(first.data, [{
            id: latest.id, title: latest.title, createdAt: createdAt.toISOString(),
            author: { id: author.id, name: 'Test' }, tags: [],
        }]);
        assert.ok(first.nextCursor);

        await db.post.delete({ where: { id: latest.id } });
        await db.post.create({
            data: { ...input, authorId: author.id, published: true, createdAt: new Date(createdAt.getTime() + 1) },
        });
        const second = await (await feed({ limit: 1, cursor: first.nextCursor })).json();
        assert.equal(second.data[0].id, published.id);
        assert.deepEqual(second.data[0].tags, published.tags);
        const empty = await (await feed({ cursor: '1970-01-01T00:00:00.000Z_1' })).json();
        assert.deepEqual(empty.data, []);
        assert.equal(empty.nextCursor, null);
    });
});
