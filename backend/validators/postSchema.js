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
    .transform(([time, id]) => ({ createdAt: new Date(time), id }));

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
    title: z.string().trim()
        .min(5, 'Title must be at least 5 characters')
        .max(150, 'Title must be at most 150 characters'),
    content: z.string().min(10, 'Content must be at least 10 characters'),
    tags: tagsSchema.default([]),
    published: z.boolean().default(false),
});
