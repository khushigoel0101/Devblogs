import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createAccessToken } from '../utils/authTokens.js';

const integration = {
    skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a migrated test database',
};

async function setupPost(t) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.ACCESS_TOKEN_SECRET = randomUUID();
    process.env.NODE_ENV = 'production';
    const { default: db } = await import('../config/db.js');
    const { default: routes } = await import('../routes/postRoutes.js');
    const { errorHandler } = await import('../middlewares/errorHandler.js');
    const app = express();
    app.use(express.json());
    app.use('/api/posts', routes);
    app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');
    const emails = [randomUUID() + '@example.com', randomUUID() + '@example.com'];
    const tag = randomUUID().slice(0, 12);
    const newTag = 'new-' + tag;
    t.after(async () => {
        server.close();
        await db.post.deleteMany({ where: { author: { email: emails[0] } } });
        await db.tag.deleteMany({ where: { name: { in: [tag, newTag] } } });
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
    const url = `http://127.0.0.1:${server.address().port}/api/posts`;
    const get = (id, token) => fetch(`${url}/${id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const patch = (body, token, id = draft.id) => fetch(`${url}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        body: JSON.stringify(body),
    });
    return { db, url, patch, get, author, ownerToken, readerToken, draft, tag, newTag };
}

test('GET /search rejects invalid search and pagination inputs', integration, async t => {
    const { get } = await setupPost(t);
    for (const query of ['', 'q=+++', 'q=js&limit=51', 'q=js&cursor=invalid', 'q=js&published=false']) {
        assert.equal((await get(`search?${query}`)).status, 400, query);
    }
});

test('GET /search keeps public matches across pages and uses exact tags for short terms', integration, async t => {
    const { db, get, author, draft, tag } = await setupPost(t);
    const search = async query => {
        const response = await get(`search?${new URLSearchParams(query)}`);
        assert.equal(response.status, 200);
        const page = await response.json();
        assert.equal(page.status, 'success');
        return page;
    };
    const create = fields => db.post.create({
        data: {
            authorId: author.id, createdAt: draft.createdAt, published: true,
            title: 'Unrelated', content: 'Other content', ...fields,
        },
    });
    const tagged = await create({ tags: { connect: { name: tag } } });
    const body = await create({ content: 'About ' + tag.toUpperCase() });
    const textOnly = await create({ title: 'AI and databases' });
    // A post matching both the text and tag branches must appear only once.
    const title = await create({
        title: tag.toUpperCase() + ' tutorial', tags: { connect: { name: tag } },
    });
    await create({ title: tag, deletedAt: new Date() });

    const all = await search({ q: tag });
    assert.deepEqual(all.data.map(post => post.id), [title.id, body.id, tagged.id]);
    const first = await search({ q: tag, limit: '1' });
    assert.equal(first.nextCursor, `${title.createdAt.toISOString()}_${title.id}`);
    assert.deepEqual(first.data.map(post => post.id), [title.id]);
    const last = await search({ q: tag, cursor: first.nextCursor });
    assert.deepEqual(last.data.map(post => post.id), [body.id, tagged.id]);
    assert.equal(last.nextCursor, null);

    const existing = await db.tag.findUnique({ where: { name: 'ai' } });
    const ai = existing ?? await db.tag.create({ data: { name: 'ai' } });
    try {
        const shortTag = await create({ tags: { connect: { id: ai.id } } });
        const matches = await search({ q: ' AI ' });
        assert.ok(matches.data.some(post => post.id === shortTag.id));
        assert.ok(!matches.data.some(post => post.id === textOnly.id));
    } finally {
        if (!existing) await db.tag.delete({ where: { id: ai.id } });
    }
    const literal = await create({ title: tag + '_100%' });
    await create({ title: tag + 'x1000' });
    assert.deepEqual((await search({ q: tag + '_100%' })).data.map(post => post.id), [literal.id]);
});

test('GET /me lists only active posts by the authenticated author and filters by status', integration, async t => {
    const { db, get, author, ownerToken, readerToken, draft, tag } = await setupPost(t);
    const create = fields => db.post.create({
        data: { authorId: author.id, title: 'Dashboard post', content: 'Article body', createdAt: draft.createdAt, ...fields },
    });
    const published = await create({ published: true });
    await create({ deletedAt: new Date() });

    assert.equal((await get('me')).status, 401);
    assert.equal((await get('me?status=archived', ownerToken)).status, 400);
    assert.equal((await get('me?authorId=1', ownerToken)).status, 400);
    const other = await get('me', readerToken);
    assert.deepEqual(await other.json(), { status: 'success', data: [], nextCursor: null });

    const response = await get('me?limit=1', ownerToken);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const page = await response.json();
    assert.deepEqual(page.data.map(post => post.id), [published.id]);
    assert.equal(page.nextCursor, `${published.createdAt.toISOString()}_${published.id}`);
    const next = await get(`me?limit=1&cursor=${page.nextCursor}`, ownerToken);
    const last = await next.json();
    assert.equal(last.nextCursor, null);
    assert.deepEqual(last.data, [{
        id: draft.id, title: draft.title, published: false, tags: [{ name: tag }],
        createdAt: draft.createdAt.toISOString(), updatedAt: draft.updatedAt.toISOString(),
    }]);
    for (const [status, expected] of [['draft', draft], ['published', published]]) {
        const filtered = await get(`me?status=${status}`, ownerToken);
        const result = await filtered.json();
        assert.deepEqual(result.data.map(post => post.id), [expected.id]);
        assert.equal(result.nextCursor, null);
    }
});

test('GET /trash is private and paginates recoverable posts by deletion time and ID', integration, async t => {
    const { db, get, author, ownerToken, readerToken, draft } = await setupPost(t);
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const retention = 30 * 86400000;
    const cutoff = now - retention;
    const deleted = time => db.post.create({
        data: { authorId: author.id, title: draft.title, content: draft.content, deletedAt: new Date(time) },
    });
    const first = await deleted(now);
    const second = await deleted(now);
    const older = await deleted(cutoff + 1);
    await deleted(cutoff);
    await deleted(cutoff - 1);

    assert.equal((await get('trash')).status, 401);
    assert.equal((await get('trash?cursor=invalid', ownerToken)).status, 400);
    assert.equal((await get('trash?limit=51', ownerToken)).status, 400);
    const other = await get('trash', readerToken);
    assert.deepEqual(await other.json(), { status: 'success', data: [], nextCursor: null });

    const response = await get('trash?limit=1', ownerToken);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const page = await response.json();
    assert.deepEqual(page.data.map(post => post.id), [second.id]);
    assert.equal(page.data[0].expiresAt, new Date(now + retention).toISOString());
    assert.equal(page.nextCursor, `${second.deletedAt.toISOString()}_${second.id}`);

    // The cursor must remain usable if the last post on the page leaves the trash.
    await db.post.update({ where: { id: second.id }, data: { deletedAt: null } });
    const next = await get(`trash?limit=2&cursor=${page.nextCursor}`, ownerToken);
    const last = await next.json();
    assert.deepEqual(last.data.map(post => post.id), [first.id, older.id]);
    assert.equal(last.data[1].expiresAt, new Date(now + 1).toISOString());
    assert.equal(last.nextCursor, null);
});

test('only the owner can restore a post before 30 days and it returns as a draft', integration, async t => {
    const { db, url, get, draft, ownerToken, readerToken, tag } = await setupPost(t);
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const cutoff = now - 30 * 24 * 60 * 60 * 1000;
    const restore = token => fetch(`${url}/${draft.id}/restore`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const markDeleted = time => db.post.update({
        where: { id: draft.id },
        data: { published: true, deletedAt: new Date(time) },
    });

    assert.equal((await restore()).status, 401);
    assert.equal((await restore(ownerToken)).status, 404);
    for (const time of [cutoff - 1, cutoff]) {
        await markDeleted(time);
        assert.equal((await restore(ownerToken)).status, 404);
    }
    await markDeleted(cutoff + 1);
    assert.equal((await restore(readerToken)).status, 404);
    const response = await restore(ownerToken);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.id, draft.id);
    assert.equal(data.deletedAt, null);
    assert.equal(data.published, false);
    assert.deepEqual(data.tags, [{ name: tag }]);
    assert.equal((await get(draft.id, ownerToken)).status, 200);
    assert.equal((await get(draft.id)).status, 404);
    assert.equal((await restore(ownerToken)).status, 404);
});

test('GET /api/posts/:postId enforces draft ownership', integration, async t => {
    const { db, get, author, ownerToken, readerToken, draft, tag } = await setupPost(t);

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

test('PATCH rejects invalid or unauthorized edits without changing the post', integration, async t => {
    const { db, patch, draft, ownerToken, readerToken, tag, newTag } = await setupPost(t);
    const edit = { title: 'Unauthorized edit' };
    assert.equal((await patch(edit)).status, 401);
    assert.equal((await patch(edit, 'bad-token')).status, 401);
    assert.equal((await patch({}, ownerToken)).status, 400);
    assert.equal((await patch(edit, ownerToken, '1.5')).status, 400);
    assert.equal((await patch({ ...edit, authorId: 99 }, ownerToken)).status, 400);
    const forbidden = await patch({ tags: [newTag] }, readerToken);
    assert.equal(forbidden.status, 404);
    assert.equal((await patch(edit, readerToken)).status, 404);
    const stored = await db.post.findUnique({
        where: { id: draft.id }, include: { tags: { select: { name: true } } },
    });
    assert.deepEqual(stored, { ...draft, tags: [{ name: tag }] });
    assert.equal(await db.tag.count({ where: { name: newTag } }), 0);
    await db.post.delete({ where: { id: draft.id } });
    const missing = await patch(edit, ownerToken);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), await forbidden.json());
});

test('PATCH preserves omitted fields and replaces or removes tag links', integration, async t => {
    const { db, patch, get, draft, ownerToken, readerToken, tag, newTag } = await setupPost(t);
    const edit = async body => {
        const response = await patch(body, ownerToken);
        const result = await response.json();
        assert.equal(response.status, 200, JSON.stringify(result));
        return result.data;
    };
    await edit({ published: true });
    const renamed = await edit({ title: '  New title  ' });
    assert.equal(renamed.title, 'New title');
    assert.equal(renamed.content, draft.content);
    assert.equal(renamed.published, true);
    assert.deepEqual(renamed.tags, [{ name: tag }]);
    assert.equal((await get(draft.id)).status, 200);

    const replaced = await edit({ tags: [newTag, newTag.toUpperCase()] });
    assert.deepEqual(replaced.tags, [{ name: newTag }]);
    const both = await edit({ tags: [newTag, tag] });
    assert.deepEqual(both.tags, [{ name: tag }, { name: newTag }]);
    const cleared = await edit({ tags: [], published: false });
    assert.deepEqual(cleared.tags, []);
    assert.equal(cleared.published, false);
    assert.equal((await get(draft.id)).status, 404);
    assert.equal(await db.tag.count({ where: { name: { in: [tag, newTag] } } }), 2);
});
