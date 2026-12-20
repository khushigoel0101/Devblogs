import {Router} from 'express';
import cookieParser from 'cookie-parser';
import validate from '../middlewares/validate.js';
import { loginSchema, registerSchema } from '../validators/authSchema.js';
import ApiError from '../utils/ApiError.js';
import {loginUser, logoutUser, refreshTokens, registerUser} from '../controllers/authControllers.js';

const router = Router();

// Cross-origin scripts need a successful CORS preflight to send this header.
router.use((req, res, next) => {
    if (req.method === 'POST' && req.get('X-CSRF-Protection') !== '1') {
        return next(new ApiError(403, 'X-CSRF-Protection header required'));
    }
    res.set('Cache-Control', 'no-store');
    next();
});
router.use(cookieParser());

router.post('/register', validate(registerSchema), registerUser);
router.post('/login', validate(loginSchema), loginUser);
router.post('/refresh', refreshTokens);
router.post('/logout', logoutUser);

export default router;
