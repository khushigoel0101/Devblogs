import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import optionalAuth from '../middlewares/optionalAuth.js';
import { createAccessToken } from '../utils/authTokens.js';
import { errorHandler } from '../middlewares/errorHandler.js';

function request(t, authorization) {
    const req = { get: name => name === 'authorization' ? authorization : undefined };
    const next = t.mock.fn();
    return { req, next };
}

test('missing header continues once as a guest', async t => {
    const { req, next } = request(t, undefined);
    await optionalAuth(req, {}, next);
    assert.equal(req.user, undefined);
    assert.equal(next.mock.callCount(), 1);
    assert.deepEqual(next.mock.calls[0].arguments, []);
});

test('credentials are verified whenever the header is present', async t => {
    const previous = process.env.ACCESS_TOKEN_SECRET;
    const secret = randomUUID();
    process.env.ACCESS_TOKEN_SECRET = secret;
    t.after(() => {
        if (previous === undefined) delete process.env.ACCESS_TOKEN_SECRET;
        else process.env.ACCESS_TOKEN_SECRET = previous;
    });

    const { req, next } = request(t, `Bearer ${createAccessToken(5)}`);
    await optionalAuth(req, {}, next);
    assert.deepEqual(req.user, { id: 5 });
    assert.equal(next.mock.callCount(), 1);
    assert.deepEqual(next.mock.calls[0].arguments, []);

    const expired = jwt.sign({ type: 'access', sub: '5' }, secret, { expiresIn: -1 });
    for (const header of ['', 'Basic abc', 'Bearer broken', `Bearer ${expired}`]) {
        const { req, next } = request(t, header);
        await optionalAuth(req, {}, next);
        assert.equal(req.user, undefined);
        assert.equal(next.mock.callCount(), 1);
        const [error] = next.mock.calls[0].arguments;
        assert.ok(error instanceof Error);
        const res = { status: t.mock.fn(() => res), json: t.mock.fn() };
        errorHandler(error, req, res, assert.fail);
        assert.deepEqual(res.status.mock.calls[0].arguments, [401]);
    }
});
