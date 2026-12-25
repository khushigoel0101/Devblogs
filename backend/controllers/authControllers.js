import * as authService from '../services/authService.js';
import asyncHandler from '../utils/asyncHandler.js';
import { REFRESH_TOKEN_TTL_MS } from '../utils/authTokens.js';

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

export const registerUser = asyncHandler(async (req, res) => {
    const { user, accessToken, refreshToken } = await authService.registerUser(req.body);
    setRefreshCookie(res, refreshToken);
    res.status(201).json({ status: 'success', data: { user, accessToken } });
});

export const loginUser = asyncHandler(async (req, res) => {
    const { user, accessToken, refreshToken } = await authService.loginUser(req.body);
    setRefreshCookie(res, refreshToken);
    res.status(200).json({
        status: 'success',
        message: 'Login successful',
        data: { user, accessToken },
    });
});

export const refreshTokens = asyncHandler(async (req, res) => {
    const { accessToken, refreshToken } = await authService.refreshTokens(req.cookies.refreshToken);
    setRefreshCookie(res, refreshToken);
    res.status(200).json({ status: 'success', data: { accessToken } });
});

export const logoutUser = asyncHandler(async (req, res) => {
    await authService.logoutUser(req.cookies.refreshToken);
    res.clearCookie('refreshToken', refreshCookieOptions);
    res.status(204).end();
});
