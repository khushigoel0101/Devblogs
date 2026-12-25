import { Router } from 'express';
import { createPost, deletePost, getPostById, listPosts, restorePost, updatePost } from '../controllers/postController.js';
import optionalAuth from '../middlewares/optionalAuth.js';
import requireAuth from '../middlewares/requireAuth.js';
import validate from '../middlewares/validate.js';
import { createPostSchema, updatePostSchema } from '../validators/postSchema.js';

const router = Router();

router.get('/', listPosts);
router.get('/:postId', (req, res, next) => {
    // A draft and its 404 response are specific to the current reader.
    res.set('Cache-Control', 'private, no-store');
    next();
}, optionalAuth, getPostById);
router.post('/', requireAuth, validate(createPostSchema), createPost);
router.patch('/:postId', requireAuth, validate(updatePostSchema), updatePost);
router.delete('/:postId', requireAuth, deletePost);
router.post('/:postId/restore', requireAuth, restorePost);

export default router;
