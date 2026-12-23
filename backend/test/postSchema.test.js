import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostSchema, listPostsSchema, tagsSchema } from '../validators/postSchema.js';

test('feed limits default to 20 and accept 1 through 50', () => {
    assert.equal(listPostsSchema.parse({}).limit, 20);
    for (const limit of ['1', '50']) {
        assert.equal(listPostsSchema.parse({ limit }).limit, Number(limit));
    }
    for (const limit of ['0', '51', '-1', '1.5', '1x', '', ['2', '3']]) {
        assert.equal(listPostsSchema.safeParse({ limit }).success, false);
    }
});

const post = { title: '  Hello  ', content: '0123456789' };

test('omitting tags and published produces an untagged draft', () => {
    assert.deepEqual(createPostSchema.parse(post), {
        title: 'Hello', content: post.content, tags: [], published: false,
    });
});

test('preserves content formatting and normalizes tags on a published post', () => {
    const input = {
        title: 'a'.repeat(150), content: '    const x = 1;\n',
        tags: [' JS ', 'js', '  '], published: true,
    };
    assert.deepEqual(createPostSchema.parse(input), { ...input, tags: ['js'] });
});

for (const [field, value] of [
    ['title', '  abcd  '], ['title', 'a'.repeat(151)], ['content', '123456789'],
    ['tags', null], ['published', null], ['published', 'false'], ['authorId', 10],
]) {
    test(`rejects ${field} = ${JSON.stringify(value)}`, () => {
        const result = createPostSchema.safeParse({ ...post, [field]: value });
        assert.equal(result.success, false);
        const issue = result.error.issues[0];
        if (field === 'authorId') assert.equal(issue.code, 'unrecognized_keys');
        else assert.deepEqual(issue.path, [field]);
    });
}

for (const [input, expected] of [
    [[], []],
    [['', '  ', '\t'], []],
    [['React', 'react'], ['react']],
    [[' React ', '   ', 'NodeJS'], ['react', 'nodejs']],
    [['a', 'a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'e']],
    [[' Z ', 'a', 'z', '', 'B', 'c', 'd'], ['z', 'a', 'b', 'c', 'd']],
]) {
    test(`normalizes tags in first-seen order for ${JSON.stringify(input)}`, () => {
        assert.deepEqual(tagsSchema.parse(input), expected);
    });
}

test('the submitted count includes duplicate tags', () => {
    assert.deepEqual(tagsSchema.parse(Array(20).fill('react')), ['react']);
    const result = tagsSchema.safeParse(Array(21).fill('react'));
    assert.equal(result.success, false);
    assert.equal(result.error.issues[0].message, 'You can submit at most 20 tags');
});

test('checks each tag length after trimming', () => {
    const tag = 'a'.repeat(20);
    assert.deepEqual(tagsSchema.parse([`  ${tag}  `]), [tag]);
    const result = tagsSchema.safeParse(['react', tag + 'b']);
    assert.equal(result.success, false);
    assert.deepEqual(result.error.issues[0].path, [1]);
    assert.equal(result.error.issues[0].message, 'Each tag must be at most 20 characters');
});

test('rejects six unique non-empty tags after normalization', () => {
    const result = tagsSchema.safeParse(['a', 'b', 'c', 'd', 'e', 'f']);
    assert.equal(result.success, false);
    assert.equal(result.error.issues[0].message, 'A maximum of 5 unique tags is allowed');
});

for (const input of [[123, 'react'], 'react', null]) {
    test(`rejects invalid tag input ${JSON.stringify(input)}`, () => {
        assert.equal(tagsSchema.safeParse(input).success, false);
    });
}
