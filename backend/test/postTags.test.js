import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

test('disconnecting a shared tag removes only one post link', {
    skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a migrated test database',
}, async t => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const { default: db } = await import('../config/db.js');
    t.after(() => db.$disconnect());

    // Roll back the fixture even on success, leaving the test database clean.
    const rollback = new Error('Rollback fixture');
    await assert.rejects(db.$transaction(async tx => {
        const author = await tx.user.create({
            data: { name: 'Author', email: randomUUID() + '@example.com', password: 'unused' },
        });
        const tag = await tx.tag.create({ data: { name: randomUUID().slice(0, 16) } });
        const posts = [];
        for (const title of ['One', 'Two', 'Three']) {
            posts.push(await tx.post.create({
                data: {
                    title, content: 'Example', authorId: author.id,
                    tags: { connect: { id: tag.id } },
                },
            }));
        }
        await tx.post.update({
            where: { id: posts[0].id },
            data: { tags: { disconnect: { id: tag.id } } },
        });

        const sharedTag = await tx.tag.findUniqueOrThrow({
            where: { id: tag.id },
            include: { posts: { select: { id: true }, orderBy: { id: 'asc' } } },
        });
        assert.deepEqual(sharedTag.posts, [{ id: posts[1].id }, { id: posts[2].id }]);
        assert.equal(await tx.post.count({ where: { authorId: author.id } }), 3);
        throw rollback;
    }), error => error === rollback);
});
