import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createAccessToken } from '../utils/authTokens.js';

test('GET /api/posts/:postId enforces draft ownership', {
    skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a migrated test database',
}, async t => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.ACCESS_TOKEN_SECRET = randomUUID();
    process.env.NODE_ENV = 'production';
    const { default: db } = await import('../config/db.js');
    const { default: routes } = await import('../routes/postRoutes.js');
    const { errorHandler } = await import('../middlewares/errorHandler.js');
    const app = express();
    app.use('/api/posts', routes);
    app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');
    const emails = [randomUUID() + '@example.com', randomUUID() + '@example.com'];
    const tag = randomUUID().slice(0, 12);
    t.after(async () => {
        server.close();
        await db.post.deleteMany({ where: { author: { email: emails[0] } } });
        await db.tag.deleteMany({ where: { name: tag } });
        await db.user.deleteMany({ where: { email: { in: emails } } });
        await db.$disconnect();
    });
    await once(server, 'listening');
    const createUser = (name, email) => db.user.create({ data: { name, email, password: 'unused' } });
    const author = await createUser('Author', emails[0]);
    const reader = await createUser('Reader', emails[1]);
    const ownerToken = createAccessToken(author.id);
    const readerToken = createAccessToken(reader.id);
    const draft = await db.post.create({
        data: {
            title: 'Draft post', content: 'Private article', authorId: author.id,
            tags: { create: { name: tag } },
        },
    });
    const get = (id, token) => fetch(`http://127.0.0.1:${server.address().port}/api/posts/${id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

    for (const id of ['abc', '0', '-1', '1.5', '1e2', '2147483648']) {
        assert.equal((await get(id)).status, 400);
    }
    const hidden = async token => {
        const response = await get(draft.id, token);
        assert.equal(response.status, 404);
        assert.match(response.headers.get('cache-control'), /no-store/);
        return response.json();
    };
    const denied = await hidden();
    assert.deepEqual(denied, { status: 'error', statusCode: 404, message: 'Post not found' });
    assert.deepEqual(await hidden(readerToken), denied);

    const visible = async (token, published) => {
        const response = await get(draft.id, token);
        assert.equal(response.status, 200);
        assert.match(response.headers.get('cache-control'), /no-store/);
        const { data } = await response.json();
        assert.equal(data.id, draft.id);
        assert.equal(data.published, published);
        assert.equal(data.content, draft.content);
        assert.deepEqual(data.author, { id: author.id, name: author.name });
        assert.deepEqual(data.tags, [{ name: tag }]);
    };
    await visible(ownerToken, false);
    await db.post.update({ where: { id: draft.id }, data: { published: true } });
    for (const token of [undefined, readerToken, ownerToken]) await visible(token, true);
    assert.equal((await get(draft.id, 'invalid')).status, 401);

    await db.post.delete({ where: { id: draft.id } });
    assert.deepEqual(await hidden(), denied);
    assert.deepEqual(await hidden(readerToken), denied);
});
