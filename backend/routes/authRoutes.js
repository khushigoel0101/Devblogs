import {Router} from 'express';
import {loginUser, logoutUser, refreshTokens, registerUser} from '../controllers/authControllers.js';

const router = Router();

router.post('/register', registerUser);
router.post('/login', loginUser);
router.post('/refresh', refreshTokens);
router.post('/logout', logoutUser);

export default router;