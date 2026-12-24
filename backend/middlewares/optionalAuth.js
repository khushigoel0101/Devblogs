import requireAuth from './requireAuth.js';

const optionalAuth = (req, res, next) => {
    const authorization = req.get('authorization');

    if (authorization === undefined) {
        return next();
    }

    return requireAuth(req, res, next);
};

export default optionalAuth;
