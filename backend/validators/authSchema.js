import { z } from 'zod';
import bcrypt from 'bcryptjs';

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const nameSchema = z.string().trim().min(2).max(50);

export const registerPasswordSchema = z.string()
    .min(8, 'Password must be at least 8 characters')
    .refine(password => !bcrypt.truncates(password), 'Password must not exceed 72 UTF-8 bytes')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

export const loginPasswordSchema = z.string().min(1, 'Password cannot be empty');

export const loginSchema = z.strictObject({
    // Older registrations used a more permissive email format check.
    email: z.string().trim().toLowerCase().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Invalid email address'),
    password: loginPasswordSchema,
});

export const registerSchema = z.strictObject({
    name: nameSchema,
    email: emailSchema,
    password: registerPasswordSchema,
});
