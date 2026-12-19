import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import prisma from '../config/db.js';
import asyncHandler from '../utils/asyncHandler.js';
import ApiError from '../utils/ApiError.js';
import {
    createAccessToken,
    createRefreshToken,
    getRefreshTokenExpiry,
    hashRefreshToken,
    REFRESH_TOKEN_TTL_MS,
    verifyRefreshToken,
} from '../utils/authTokens.js';

//Access token: short-lived JWT (about 15 min), sent in the Authorization header. It's stateless, so no DB lookup is needed per request.
// The seven-day refresh JWT travels only in an HttpOnly cookie. Store only its hash.
//Rotation: every refresh issues a new refresh token and revokes the old one. If a revoked token is ever reused, assume theft and revoke the whole family.

const refreshCookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    //strict bcz we dont have any cross site navigation
    path: '/api/auth',
};

const setRefreshCookie = (res, token) => {
    res.cookie('refreshToken', token, { ...refreshCookieOptions, maxAge: REFRESH_TOKEN_TTL_MS });
};

const createSession = async (db, userId) => {
    const familyId = randomUUID();
    const accessToken = createAccessToken(userId);
    const refreshToken = createRefreshToken(userId, familyId);

    await db.refreshToken.create({
        data: {
            tokenHash: hashRefreshToken(refreshToken),
            familyId,
            userId,
            expiresAt: getRefreshTokenExpiry(),
        },
    });

    return { accessToken, refreshToken };
};

export const registerUser = asyncHandler(async (req, res) => {
   const { name, email, password } = req.body || {};

   if(typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password){
      throw new ApiError(400, 'Please provide name, email and password');
   }
   if(password.length < 6){
      throw new ApiError(400, 'Password must be at least 6 characters');
   }
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
      throw new ApiError(400, 'Please provide a valid email address');
   }

   const normalizedEmail = email.trim().toLowerCase();

    const hashedPassword = await bcrypt.hash(password, 10);

    const { user, accessToken, refreshToken } = await prisma.$transaction(async (tx) => {
        // Concurrent requests can both pass a lookup. Let the unique index decide.
        let user;
        try {
            user = await tx.user.create({
                data: { name, email: normalizedEmail, password: hashedPassword },
                select: { id: true, name: true, email: true },
            });
        } catch (error) {
            const constraint = error.meta?.driverAdapterError?.cause?.constraint;
            if (error.code === 'P2002' && constraint?.index === 'User_email_key') {
                throw new ApiError(409, 'User with this email already exists');
            }
            throw error;
        }
        const session = await createSession(tx, user.id);
        return { user, ...session };
    });

    setRefreshCookie(res, refreshToken);
    res.status(201).json({
        status: 'success',
        data: { user, accessToken },
    });
})

export const loginUser = asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        throw new ApiError(400, 'Please provide email and password');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });
    if(!user){
        throw new ApiError(401, 'Invalid email or password');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if(!isPasswordValid){
        throw new ApiError(401, 'Invalid email or password');
    }

    const { accessToken, refreshToken } = await createSession(prisma, user.id);

    setRefreshCookie(res, refreshToken);
    res.status(200).json({
        status: 'success',
        message: 'Login successful',
        data: {
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
            },
            accessToken,
        },
    });
})

export const refreshTokens = asyncHandler(async (req, res) => {
    const { refreshToken } = req.cookies;
    if (typeof refreshToken !== 'string' || !refreshToken) {
        throw new ApiError(401, 'Refresh token is required');
    }

    const { userId, familyId } = verifyRefreshToken(refreshToken);
    const tokenHash = hashRefreshToken(refreshToken);
    const now = new Date();
    const nextRefreshToken = createRefreshToken(userId, familyId);
    const nextAccessToken = createAccessToken(userId);
    const nextTokenHash = hashRefreshToken(nextRefreshToken);

    const result = await prisma.$transaction(async (transaction) => {
        const storedToken = await transaction.refreshToken.findUnique({
            where: { tokenHash },
        });

        if (!storedToken || storedToken.userId !== userId || storedToken.familyId !== familyId) {
            return { status: 'invalid' };
        }

        if (storedToken.expiresAt <= now) {
            return { status: 'expired' };
        }

        if (storedToken.revokedAt) {
            await transaction.refreshToken.updateMany({
                where: { familyId, revokedAt: null },
                data: { revokedAt: now },
            });
            return { status: 'reused' };
        }

        const claimedToken = await transaction.refreshToken.updateMany({
            where: {
                id: storedToken.id,
                tokenHash,
                revokedAt: null,
                expiresAt: { gt: now },
            },
            data: { revokedAt: now },
        });

        if (claimedToken.count !== 1) {
            await transaction.refreshToken.updateMany({
                where: { familyId, revokedAt: null },
                data: { revokedAt: now },
            });
            return { status: 'reused' };
        }

        await transaction.refreshToken.create({
            data: {
                tokenHash: nextTokenHash,
                familyId,
                userId,
                expiresAt: getRefreshTokenExpiry(),
            },
        });
        return { status: 'rotated' };
    });

    if (result.status !== 'rotated') {
        throw new ApiError(401, 'Refresh token is invalid or has already been used');
    }

    setRefreshCookie(res, nextRefreshToken);
    res.status(200).json({
        status: 'success',
        data: { accessToken: nextAccessToken },
    });
});

export const logoutUser = asyncHandler(async (req, res) => {
    const { refreshToken } = req.cookies;
    if (typeof refreshToken !== 'string' || !refreshToken) {
        throw new ApiError(400, 'Refresh token is required');
    }

    const storedToken = await prisma.refreshToken.findUnique({
        where: { tokenHash: hashRefreshToken(refreshToken) },
        select: { familyId: true },
    });
    if (storedToken) {
        await prisma.refreshToken.updateMany({
            where: { familyId: storedToken.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    }

    res.clearCookie('refreshToken', refreshCookieOptions);
    res.status(204).end();
});
