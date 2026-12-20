import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';

const integration = { skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a migrated test database' };

async function setupAuth(t) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.NODE_ENV = 'production';
    process.env.ACCESS_TOKEN_SECRET = randomUUID();
    process.env.REFRESH_TOKEN_SECRET = randomUUID();
    const { default: prisma } = await import('../config/db.js');
    const { default: routes } = await import('../routes/authRoutes.js');
    const { errorHandler } = await import('../middlewares/errorHandler.js');
    const app = express();
    app.use(express.json());
    app.use('/api/auth', routes);
    app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');
    const email = randomUUID() + '@example.com';
    t.after(async () => {
        server.close();
        await prisma.user.deleteMany({ where: { email: { in: [email, email.toUpperCase()] } } });
        await prisma.$disconnect();
    });
    await new Promise(resolve => server.once('listening', resolve));
    const post = (path, cookie, body, csrf = true) =>
        fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(csrf && { 'X-CSRF-Protection': '1' }),
                ...(cookie && { Cookie: cookie }),
            },
            body: JSON.stringify(body),
        });

    const credentials = { name: 'Test', email, password: 'Aa1!' + randomUUID() };
    return { post, credentials, prisma };
}

test('concurrent registrations for one email create one account and one session', integration, async (t) => {
    const { post, credentials, prisma } = await setupAuth(t);
    const { email } = credentials;
    const responses = await Promise.all([
        post('register', null, credentials),
        post('register', null, { ...credentials, email: email.toUpperCase() }),
    ]);
    const [created, duplicate] = responses.sort((a, b) => a.status - b.status);
    assert.equal(created.status, 201);
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.headers.get('set-cookie'), null);
    assert.equal((await duplicate.json()).message, 'User with this email already exists');
    assert.equal(await prisma.user.count({ where: { email: { equals: email, mode: 'insensitive' } } }), 1);
    assert.equal(await prisma.refreshToken.count({ where: { user: { email } } }), 1);
});

test('invalid registration returns 400 before any database write', integration, async (t) => {
    const { post, credentials, prisma } = await setupAuth(t);
    const response = await post('register', null, { ...credentials, role: 'ADMIN' });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).message, 'Validation error');
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(await prisma.user.count({ where: { email: credentials.email } }), 0);
});

test('auth cookie lifecycle', integration, async (t) => {
    const { post, credentials } = await setupAuth(t);
    async function readSession(response, status) {
        assert.equal(response.status, status);
        const header = response.headers.get('set-cookie');
        for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/auth', 'Max-Age=604800']) {
            assert.ok(header.split('; ').includes(flag), flag);
        }
        const { data } = await response.json();
        assert.ok(data.accessToken);
        assert.equal(data.refreshToken, undefined);
        assert.equal(data.user?.password, undefined);
        return header.split(';')[0];
    }

    for (const path of ['register', 'login', 'refresh', 'logout']) {
        assert.equal((await post(path, null, credentials, false)).status, 403);
    }
    const original = await readSession(await post('register', null, credentials), 201);
    assert.equal((await post('register', null, credentials)).status, 409);
    const body = { refreshToken: original.split('=')[1] };
    assert.equal((await post('refresh', null, body)).status, 401);
    assert.equal((await post('logout', null, body)).status, 400);
    const rotated = await readSession(await post('refresh', original), 200);
    assert.notEqual(rotated, original);
    assert.equal((await post('refresh', original)).status, 401);
    assert.equal((await post('refresh', rotated)).status, 401);

    const login = await readSession(await post('login', null, {
        email: credentials.email, password: credentials.password,
    }), 200);
    const logout = await post('logout', login);
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get('set-cookie'), /^refreshToken=; Path=\/api\/auth; Expires=.*1970/);
    assert.equal((await post('refresh', login)).status, 401);
});
