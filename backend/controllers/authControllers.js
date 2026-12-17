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
    verifyRefreshToken,
} from '../utils/authTokens.js';

const createTokenPair = async (userId, familyId) => {
    const accessToken = createAccessToken(userId);
    const refreshToken = createRefreshToken(userId, familyId);

    await prisma.refreshToken.create({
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

    const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });
    if(existingUser){
        throw new ApiError(409, 'User with this email already exists');
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
        data: {
            name,
            email: normalizedEmail,
            password: hashedPassword,
        },
        select: {
            id: true,
            name: true,
            email: true,
        },
    });

    res.status(201).json({
        status: 'success',
        data: user,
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

    const tokens = await createTokenPair(user.id, randomUUID());

    res.status(200).json({
        status: 'success',
        message: 'Login successful',
        data: {
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
            },
            ...tokens,
        },
    });
})

export const refreshTokens = asyncHandler(async (req, res) => {
    const { refreshToken } = req.body || {};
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

    res.status(200).json({
        status: 'success',
        data: {
            accessToken: nextAccessToken,
            refreshToken: nextRefreshToken,
        },
    });
});

export const logoutUser = asyncHandler(async (req, res) => {
    const { refreshToken } = req.body || {};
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

    res.status(204).end();
});