import { Router } from 'express';
import {
    createPost, deletePost, getDeletedPosts, getPostById, listMyPosts, listPosts, restorePost, searchPosts, updatePost,
} from '../controllers/postController.js';
import optionalAuth from '../middlewares/optionalAuth.js';
import requireAuth from '../middlewares/requireAuth.js';
import validate from '../middlewares/validate.js';
import { createPostSchema, updatePostSchema } from '../validators/postSchema.js';

const router = Router();

const privateResponse = (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
};

router.get('/', listPosts);
router.get('/search', searchPosts);
router.get('/me', privateResponse, requireAuth, listMyPosts);
router.get('/trash', privateResponse, requireAuth, getDeletedPosts);
router.get('/:postId', privateResponse, optionalAuth, getPostById);
router.post('/', requireAuth, validate(createPostSchema), createPost);
router.patch('/:postId', requireAuth, validate(updatePostSchema), updatePost);
router.delete('/:postId', requireAuth, deletePost);
router.post('/:postId/restore', requireAuth, restorePost);

export default router;
