import * as postService from '../services/postService.js';
import asyncHandler from '../utils/asyncHandler.js';
import { listMyPostsSchema, listPostsSchema, postIdSchema, searchPostsSchema } from '../validators/postSchema.js';

export const listPosts = asyncHandler(async (req, res) => {
    const { data, nextCursor } = await postService.listPosts(listPostsSchema.parse(req.query));
    res.json({ status: 'success', data, nextCursor });
});

export const searchPosts = asyncHandler(async (req, res) => {
    const query = searchPostsSchema.parse(req.query);
    const { data, nextCursor } = await postService.searchPosts(query);
    res.json({ status: 'success', data, nextCursor });
});

export const listMyPosts = asyncHandler(async (req, res) => {
    const page = listMyPostsSchema.parse(req.query);
    const { data, nextCursor } = await postService.listMyPosts(req.user.id, page);
    res.json({ status: 'success', data, nextCursor });
});

export const createPost = asyncHandler(async (req, res) => {
    const post = await postService.createPost(req.user.id, req.body);
    res.status(201).json({
        status: 'success',
        data: post
    });
});

export const getPostById = asyncHandler(async (req, res) => {
    const postId = postIdSchema.parse(req.params.postId);
    const post = await postService.getPostById(postId, req.user?.id);
    res.status(200).json({
        status: 'success',
        data: post
    });
});

export const updatePost = asyncHandler(async (req, res) => {
    const postId = postIdSchema.parse(req.params.postId);
    const updatedPost = await postService.updatePost(postId, req.user.id, req.body);
    res.status(200).json({
        status: 'success',
        data: updatedPost
    });
});

export const deletePost = asyncHandler(async (req, res) => {
    const postId = postIdSchema.parse(req.params.postId);
    await postService.deletePost(postId, req.user.id);
    res.status(204).end();
});

export const restorePost = asyncHandler(async (req, res) => {
    const postId = postIdSchema.parse(req.params.postId);
    const restoredPost = await postService.restorePost(postId, req.user.id);
    res.status(200).json({
        status: 'success',
        data: restoredPost
    });
});

export const getDeletedPosts = asyncHandler(async (req, res) => {
    const page = listPostsSchema.parse(req.query);
    const { data, nextCursor } = await postService.getDeletedPosts(req.user.id, page);
    res.status(200).json({
        status: 'success',
        data,
        nextCursor
    });
});
