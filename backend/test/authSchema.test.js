import test from 'node:test';
import assert from 'node:assert/strict';
import { emailSchema, registerPasswordSchema } from '../validators/authSchema.js';

test('registration rejects passwords bcrypt would truncate', () => {
    const password = 'Ab1!' + 'é'.repeat(34);
    assert.equal(registerPasswordSchema.safeParse(password).success, true);
    assert.equal(registerPasswordSchema.safeParse(password + 'a').success, false);
});

test('normalizes the email before checking its format', () => {
    const result = emailSchema.safeParse('  Khushi@Example.COM  ');
    assert.equal(result.success, true);
    assert.equal(result.data, 'khushi@example.com');
});

for (const input of [null, 42, '   ', 'missing-domain@']) {
    test(`rejects invalid email input ${JSON.stringify(input)}`, () => {
        assert.equal(emailSchema.safeParse(input).success, false);
    });
}
