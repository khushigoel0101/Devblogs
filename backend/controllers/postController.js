import prisma from '../config/db.js';
import asyncHandler from '../utils/asyncHandler.js';
import { listPostsSchema, postIdSchema } from '../validators/postSchema.js';
import ApiError from '../utils/ApiError.js';

export const listPosts = asyncHandler(async (req, res) => {
    const { limit, cursor } = listPostsSchema.parse(req.query);
    const posts = await prisma.post.findMany({
        where: {
            published: true,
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
    res.json({ status: 'success', data, nextCursor });
});

export const createPost = asyncHandler(async (req, res) => {
    const { title, content, tags, published } = req.body;

    const write = () => prisma.post.create({
        data: {
            title,
            content,
            published,

            author: {
                connect: {
                    id: req.user.id
                }
            },

            tags: {
                connectOrCreate: [...tags].sort().map(tag => ({
                    where: { name: tag },
                    create: { name: tag }
                }))
            }
        },
        include: { tags: { select: { name: true }, orderBy: { name: 'asc' } } }
    });

    let post;
    try {
        post = await write();
    } catch (error) {
        // Another request may have created a missing tag. The failed nested write rolled back.
        const index = error.meta?.driverAdapterError?.cause?.constraint?.index;
        if (error.code !== 'P2002' || index !== 'Tag_name_key') throw error;
        post = await write();
    }

    res.status(201).json({
        status: 'success',
        data: post
    });
});

export const getPostById = asyncHandler(async (req, res) => {
    const postId = postIdSchema.parse(req.params.postId);

    const visibility = req.user
        ? {
            OR: [
                { published: true },
                { authorId: req.user.id }
            ]
        }
        : {
            published: true
        };

    const post = await prisma.post.findFirst({
        where: {
            id: postId,
            ...visibility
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

    res.status(200).json({
        status: 'success',
        data: post
    });
});
