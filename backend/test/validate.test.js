import test from 'node:test';
import assert from 'node:assert/strict';
import validate from '../middlewares/validate.js';
import { loginSchema, registerSchema } from '../validators/authSchema.js';

test('invalid input forwards one error and leaves the body untouched', t => {
    const body = { email: 'john@example.com', password: 'secret', role: 'ADMIN' };
    const req = { body };
    const next = t.mock.fn();

    validate(loginSchema)(req, {}, next);

    assert.equal(next.mock.callCount(), 1);
    assert.equal(next.mock.calls[0].arguments[0].name, 'ZodError');
    assert.equal(req.body, body);
});

test('login normalizes legacy credentials without changing the password', t => {
    const req = { body: { email: ' User@Example.C ', password: ' Old1 ' } };
    const next = t.mock.fn();

    validate(loginSchema)(req, {}, next);

    assert.equal(next.mock.callCount(), 1);
    assert.deepEqual(next.mock.calls[0].arguments, []);
    assert.deepEqual(req.body, { email: 'user@example.c', password: ' Old1 ' });
});

test('registration passes the parsed fields to the next handler', t => {
    const req = { body: { name: ' Khushi ', email: ' K@Example.com ', password: ' Khushi1! ' } };
    const next = t.mock.fn();
    validate(registerSchema)(req, {}, next);
    assert.equal(next.mock.callCount(), 1);
    assert.deepEqual(next.mock.calls[0].arguments, []);
    assert.deepEqual(req.body, { name: 'Khushi', email: 'k@example.com', password: ' Khushi1! ' });
});
