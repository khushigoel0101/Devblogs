import { z } from 'zod';

export const postIdSchema = z.string()
    .regex(/^[1-9]\d*$/, 'Post ID must be a positive integer')
    .transform(Number)
    .pipe(z.int().max(2147483647));

const cursorSchema = z.string().max(35)
    .transform(value => value.split('_'))
    .pipe(z.tuple([
        z.iso.datetime({ precision: 3 }),
        postIdSchema,
    ]))
    .transform(([time, id]) => ({ timestamp: new Date(time), id }));

export const titleSchema = z.string().trim()
    .min(5, 'Title must be at least 5 characters')
    .max(150, 'Title must be at most 150 characters');

export const contentSchema = z.string()
    .min(10, 'Content must be at least 10 characters');
export const listPostsSchema = z.strictObject({
    limit: z.string().regex(/^[1-9]\d?$/).transform(Number).pipe(z.int().max(50)).default(20),
    cursor: cursorSchema.optional(),
});

export const tagsSchema = z.array(
    z.string()
        .trim()
        .toLowerCase()
        .max(20, 'Each tag must be at most 20 characters')
)
.max(20, 'You can submit at most 20 tags')
.transform(tags => {
    const nonEmpty = tags.filter(tag => tag.length > 0);
    return [...new Set(nonEmpty)];
})
.refine(
    tags => tags.length <= 5,
    'A maximum of 5 unique tags is allowed'
);

export const createPostSchema = z.strictObject({
    title: titleSchema,
    content: contentSchema,
    tags: tagsSchema.default([]),
    published: z.boolean().default(false),
});

export const updatePostSchema = z.strictObject({
    title: titleSchema.optional(),
    content: contentSchema.optional(),
    tags: tagsSchema.optional(),
    published: z.boolean().optional(),
}).refine(
    data => Object.keys(data).some(key => data[key] !== undefined),
    'At least one field must be provided for update'
);

export const listMyPostsSchema = listPostsSchema.extend({
    status: z.enum(['draft', 'published']).optional(),
});

export const searchPostsSchema = listPostsSchema.extend({
    q: z.string()
        .trim()
        .toLowerCase()
        .min(1, 'Search query cannot be empty')
        .max(100, 'Search query must be at most 100 characters'),
});