import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { verifyAccessToken } from '../utils/authTokens.js';

const requireAuth = asyncHandler(async (req, res, next) => {
    const authorization = req.get('authorization');
    const [scheme, token] = authorization?.split(' ') || [];
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
        throw new ApiError(401, 'Authentication required');
    }

    const { userId } = verifyAccessToken(token);
    req.user = { id: userId };
    next();
});

export default requireAuth;
