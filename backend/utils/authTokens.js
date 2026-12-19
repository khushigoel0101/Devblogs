import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '7d';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const getSecret = (key) => {
    const secret = process.env[key];
    if (!secret) {
        throw new Error(`${key} must be configured`);
    }
    return secret;
};

export const createAccessToken = (userId) => jwt.sign(
    { type: 'access' },
    getSecret('ACCESS_TOKEN_SECRET'),
    { subject: String(userId), expiresIn: ACCESS_TOKEN_TTL }
);

export const createRefreshToken = (userId, familyId) => jwt.sign(
    { type: 'refresh', familyId },
    getSecret('REFRESH_TOKEN_SECRET'),
    { subject: String(userId), jwtid: randomUUID(), expiresIn: REFRESH_TOKEN_TTL }
);

export const verifyAccessToken = (token) => {
    const payload = jwt.verify(token, getSecret('ACCESS_TOKEN_SECRET'));
    if (typeof payload === 'string' || payload.type !== 'access' || !/^[1-9]\d*$/.test(payload.sub || '')) {
        throw new jwt.JsonWebTokenError('Invalid access token');
    }
    return { userId: Number(payload.sub) };
};

export const verifyRefreshToken = (token) => {
    const payload = jwt.verify(token, getSecret('REFRESH_TOKEN_SECRET'));
    if (
        typeof payload === 'string'
        || payload.type !== 'refresh'
        || !/^[1-9]\d*$/.test(payload.sub || '')
        || typeof payload.familyId !== 'string'
        || typeof payload.jti !== 'string'
    ) {
        throw new jwt.JsonWebTokenError('Invalid refresh token');
    }
    return { userId: Number(payload.sub), familyId: payload.familyId };
};

export const hashRefreshToken = (token) => createHash('sha256').update(token).digest('hex');
export const getRefreshTokenExpiry = () => new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
