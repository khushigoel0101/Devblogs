import { Router } from 'express';
import { createPost, listPosts } from '../controllers/postController.js';
import requireAuth from '../middlewares/requireAuth.js';
import validate from '../middlewares/validate.js';
import { createPostSchema } from '../validators/postSchema.js';

const router = Router();

router.get('/', listPosts);
router.post('/', requireAuth, validate(createPostSchema), createPost);

export default router;
