# Devblogs
A site to post blogs about what you learnt or would learn to love specifically in tech

## Authentication

Registration accepts exactly `name`, `email` and `password`. Names are trimmed and must be 2–50 characters long. New passwords must be at least 8 characters and at most 72 UTF-8 bytes, with an uppercase ASCII letter, lowercase ASCII letter, digit and a character outside those groups. Login accepts only `email` and `password` and permits older credentials. Both endpoints normalize email and preserve password whitespace.

Configure `ACCESS_TOKEN_SECRET` and `REFRESH_TOKEN_SECRET` with separate, strong random values in the backend environment, along with `DATABASE_URL`.

Send `X-CSRF-Protection: 1` on all four POST requests. The API assumes a same-origin browser client. Keep CORS restricted to trusted origins because the CSRF check relies on browsers requiring a preflight for this header.

- `POST /api/auth/register` and `POST /api/auth/login` return `data.user` and `data.accessToken` and set a seven-day HttpOnly refresh cookie scoped to `/api/auth`. The cookie uses SameSite=Strict. Set `NODE_ENV=production` and serve over HTTPS in production to enable Secure.
- `POST /api/auth/refresh` rotates the cookie and returns `data.accessToken`. Reusing a rotated token revokes its family. Avoid concurrent refresh requests.
- `POST /api/auth/logout` revokes the cookie's token family and clears the cookie. Discard the in-memory access token on logout.

Refresh and logout need no body. Keep the 15-minute access token in memory. To restore a session after a page reload, call

```js
const response = await fetch('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-CSRF-Protection': '1' },
});
```

Protect API routes with the `requireAuth` middleware and send the access token as `Authorization: Bearer <token>`. Apply the new database migration before using refresh or logout endpoints.

To run the auth integration test, set `TEST_DATABASE_URL` to a separate PostgreSQL database with the migrations applied and run `npm test` from `backend`. The test skips when this variable is absent.
