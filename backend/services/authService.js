import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import prisma from '../config/db.js';
import ApiError from '../utils/ApiError.js';
import {
    createAccessToken,
    createRefreshToken,
    getRefreshTokenExpiry,
    hashRefreshToken,
    verifyRefreshToken,
} from '../utils/authTokens.js';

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

export async function registerUser({ name, email, password }) {
    const hashedPassword = await bcrypt.hash(password, 10);

    return prisma.$transaction(async (tx) => {
        // Concurrent requests can both pass a lookup. Let the unique index decide.
        let user;
        try {
            user = await tx.user.create({
                data: { name, email, password: hashedPassword },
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
}

export async function loginUser({ email, password }) {
    const user = await prisma.user.findUnique({
        where: { email }
    });
    if(!user){
        throw new ApiError(401, 'Invalid email or password');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if(!isPasswordValid){
        throw new ApiError(401, 'Invalid email or password');
    }

    const session = await createSession(prisma, user.id);
    return {
        user: { id: user.id, name: user.name, email: user.email },
        ...session,
    };
}

export async function refreshTokens(refreshToken) {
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

    return { accessToken: nextAccessToken, refreshToken: nextRefreshToken };
}

export async function logoutUser(refreshToken) {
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
}
