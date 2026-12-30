import prisma from '../config/db.js';
import { Prisma } from '../generated/prisma/index.js';
import ApiError from '../utils/ApiError.js';

const POST_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// Compare values directly so pagination survives removal of the cursor row.
function afterCursor(field, cursor) {
    if (!cursor) return {};
    return {
        OR: [
            { [field]: { lt: cursor.timestamp } },
            { [field]: cursor.timestamp, id: { lt: cursor.id } },
        ],
    };
}

function buildPage(posts, limit, field) {
    const data = posts.slice(0, limit);
    const last = data.at(-1);
    const nextCursor = posts.length > limit ? `${last[field].toISOString()}_${last.id}` : null;
    return { data, nextCursor };
}

const connectTags = tags => [...tags].sort().map(name => ({
    where: { name },
    create: { name },
}));

async function writeWithTagRetry(write) {
    try {
        return await write();
    } catch (error) {
        // Another request may have created a missing tag. The failed nested write rolled back.
        const index = error.meta?.driverAdapterError?.cause?.constraint?.index;
        if (error.code !== 'P2002' || index !== 'Tag_name_key') throw error;
        return write();
    }
}

export async function listPosts({ limit, cursor }) {
    const posts = await prisma.post.findMany({
        where: {
            published: true,
            deletedAt: null,
            ...afterCursor('createdAt', cursor),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
            id: true,
            title: true,
            createdAt: true,
            author: { select: { id: true, name: true } },
            tags: { select: { name: true }, orderBy: { name: 'asc' } },
        },
    });

    return buildPage(posts, limit, 'createdAt');
}

export async function listMyPosts(authorId, { limit, cursor, status }) {
    const posts = await prisma.post.findMany({
        where: {
            authorId,
            deletedAt: null,
            ...(status !== undefined && { published: status === 'published' }),
            ...afterCursor('createdAt', cursor),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
            id: true,
            title: true,
            published: true,
            createdAt: true,
            updatedAt: true,
            tags: { select: { name: true }, orderBy: { name: 'asc' } },
        },
    });

    return buildPage(posts, limit, 'createdAt');
}

export async function createPost(authorId, { title, content, tags, published }) {
    return writeWithTagRetry(() => prisma.post.create({
        data: {
            title,
            content,
            published,

            author: {
                connect: {
                    id: authorId
                }
            },

            tags: {
                connectOrCreate: connectTags(tags)
            }
        },
        include: { tags: { select: { name: true }, orderBy: { name: 'asc' } } }
    }));
}

export async function getPostById(postId, readerId) {
    const visibility = readerId !== undefined
        ? {
            OR: [
                { published: true },
                { authorId: readerId }
            ]
        }
        : {
            published: true
        };

    const post = await prisma.post.findFirst({
        where: {
            id: postId,
            ...visibility,
            deletedAt: null
        },
        select: {
            id: true,
            title: true,
            content: true,
            published: true,
            createdAt: true,
            updatedAt: true,
            author: { select: { id: true, name: true } },
            tags: { select: { name: true }, orderBy: { name: 'asc' } },
        },
    });

    if (!post) {
        throw new ApiError(404, 'Post not found');
    }
    return post;
}

export async function updatePost(postId, authorId, { tags, ...postData }) {
    if (tags !== undefined) {
        postData.tags = {
            set: [],
            connectOrCreate: connectTags(tags)
        };
    }

    return writeWithTagRetry(() => prisma.post.update({
        where: {
            id: postId,
            authorId,
            deletedAt: null
        },
        data: postData,
        include: {
            tags: { select: { name: true }, orderBy: { name: 'asc' } }
        }
    }));
}

export async function deletePost(postId, authorId) {
    await prisma.post.update({
        where: {
            id: postId,
            authorId,
            deletedAt: null
        },
        data: { deletedAt: new Date() },
        select: { id: true }
    });
}

export async function restorePost(postId, authorId) {
    const cutoffDate = new Date(Date.now() - POST_RETENTION_MS);

    return prisma.post.update({
        where: {
            id: postId,
            authorId,
            deletedAt: { gt: cutoffDate }
        },
        data: { deletedAt: null, published: false },
        include: { tags: { select: { name: true }, orderBy: { name: 'asc' } } }
    });
}

const CLEANUP_BATCH_SIZE = 1000;

async function deleteExpiredPostBatch(tx, cutoffDate) {
    // Recheck expiry on the target row in case it changed while the DELETE waited.
    return tx.$executeRaw`
        DELETE FROM "Post"
        WHERE "deletedAt" <= ${cutoffDate}
          AND id IN (
              SELECT id FROM "Post"
              WHERE "deletedAt" <= ${cutoffDate}
              ORDER BY "deletedAt", id
              LIMIT ${CLEANUP_BATCH_SIZE}
          )
    `;
}

export async function cleanupDeletedPosts() {
    const cutoffDate = new Date(Date.now() - POST_RETENTION_MS);
    let total = 0;

    while (true) {
        const count = await prisma.$transaction(async tx => {
            const [result] = await tx.$queryRaw`
                SELECT pg_try_advisory_xact_lock(1001) AS acquired
            `;
            if (!result.acquired) return null;
            return deleteExpiredPostBatch(tx, cutoffDate);
        });

        // Another instance may take over after we commit a batch.
        if (count === null) return total === 0 ? null : total;
        total += count;
        if (count < CLEANUP_BATCH_SIZE) return total;
    }
}

export async function getDeletedPosts(authorId, { limit, cursor }) {
    const cutoffDate = new Date(Date.now() - POST_RETENTION_MS);

    const posts = await prisma.post.findMany({
        where: {
            authorId,
            deletedAt: { gt: cutoffDate },
            ...afterCursor('deletedAt', cursor),
        },
        orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
            id: true,
            title: true,
            deletedAt: true,
            tags: { select: { name: true }, orderBy: { name: 'asc' } }
        }
    });

    const { data, nextCursor } = buildPage(posts, limit, 'deletedAt');
    return {
        data: data.map(post => ({
            ...post,
            expiresAt: new Date(post.deletedAt.getTime() + POST_RETENTION_MS),
        })),
        nextCursor,
    };
}

export async function searchPosts({ q, limit, cursor }) {
    const page = cursor
        ? Prisma.sql`AND (p."createdAt", p.id) < (${cursor.timestamp}::timestamp, ${cursor.id})`
        : Prisma.empty;
    const visible = Prisma.sql`p.published AND p."deletedAt" IS NULL ${page}`;
    const tagged = Prisma.sql`
        SELECT p.id, p.title, p."createdAt"
        FROM "Tag" t
        JOIN "_PostToTag" link ON link."B" = t.id
        JOIN "Post" p ON p.id = link."A"
        WHERE ${visible} AND t.name = ${q}
        ORDER BY p."createdAt" DESC, p.id DESC
        LIMIT ${limit + 1}
    `;
    if (q.length < 3) {
        return buildPage(await prisma.$queryRaw(tagged), limit, 'createdAt');
    }

    // Keep the text branch indexable. UNION removes posts matching both branches.
    const pattern = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
    const posts = await prisma.$queryRaw`
        (${tagged})
        UNION
        (
            SELECT p.id, p.title, p."createdAt"
            FROM "Post" p
            WHERE ${visible} AND (p.title ILIKE ${pattern} OR p.content ILIKE ${pattern})
            ORDER BY p."createdAt" DESC, p.id DESC
            LIMIT ${limit + 1}
        )
        ORDER BY "createdAt" DESC, id DESC
        LIMIT ${limit + 1}
    `;
    return buildPage(posts, limit, 'createdAt');
}
