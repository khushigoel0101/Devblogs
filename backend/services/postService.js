import prisma from '../config/db.js';
import ApiError from '../utils/ApiError.js';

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
            // Continue below the last (createdAt, id) pair, even if that post was deleted.
            OR: cursor ? [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ] : undefined,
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

    const data = posts.slice(0, limit);
    const last = data.at(-1);
    const nextCursor = posts.length > limit ? `${last.createdAt.toISOString()}_${last.id}` : null;
    return { data, nextCursor };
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
    const cutoffDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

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
    const cutoffDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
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
