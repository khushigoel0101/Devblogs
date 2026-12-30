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

## Browsing posts

`GET /api/posts?limit=20` is public. It returns published post summaries ordered by creation time and then ID, both descending. Each summary includes `id`, `title`, `createdAt`, public author fields (`id` and `name`) and tags. The default limit is 20 and valid limits are integers from 1 through 50.

Read the summaries from `data`. To continue, send the returned `nextCursor` as the `cursor` query parameter. Stop when it is null. Invalid pagination parameters return HTTP 400.

## Reading a post

`GET /api/posts/:postId` returns full content, timestamps, publication status, public author details and tags. Guests can read published posts. To read your draft, include `Authorization: Bearer <accessToken>`. Hidden drafts and missing posts return 404. Invalid IDs return 400 and invalid credentials return 401.

## Creating posts

Apply the post tag and feed index migrations and regenerate Prisma Client before running the API. Send `POST /api/posts` with `Authorization: Bearer <accessToken>` and `Content-Type: application/json`.

```json
{
  "title": "My first post",
  "content": "Learning about database indexes.",
  "tags": ["PostgreSQL", "Databases"],
  "published": false
}
```

Only title and content are required. Posts default to drafts with no tags. The server sets the author from the access token. A successful request returns HTTP 201 with the post in `data`, including normalized tags as an array of objects with a `name` field.

## Public post search

The search migrations enable PostgreSQL `pg_trgm` and build separate partial GIN indexes on title and content for published posts outside the trash. The database must have the extension available and the migration role needs permission to enable it. Each concurrent build runs outside a transaction in its own migration. The Prisma schema enables the [partialIndexes preview](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/indexes) to track both predicates.

Use `GET /api/posts/search?q=javascript&limit=10` without authentication. Only published posts outside the trash appear. The trimmed query must contain 1–100 characters. One or two characters match exact tags only. Longer queries also match text anywhere in the title or content, ignoring case. URL-encode special characters, for example `q=C%23` for C#.

Results contain `id`, `title` and `createdAt`, newest first. Keep the same query and pass `nextCursor` as `cursor` until it is null. The default limit is 20 and the maximum is 50.

## Author dashboard

Send `GET /api/posts/me` with a Bearer access token to list your active drafts and published posts, newest first. Use `?status=draft` or `?status=published` to narrow the list. Each item in `data` includes `id`, `title`, `published`, `createdAt`, `updatedAt` and `tags`.

The page size defaults to 20. Set `limit` from 1 to 50 and pass `nextCursor` as `cursor` on the next request until it is null. Start a new page sequence when changing the status filter.

## Editing posts

Send `PATCH /api/posts/:postId` as the author with a Bearer access token and a JSON body containing at least one of `title`, `content`, `tags` or `published`. Omitted fields stay unchanged. A supplied tag list replaces all links. For example, `{"published":false,"tags":[]}` unpublishes the post and clears its tags. The endpoint returns the updated post with HTTP 200. Missing posts and posts owned by someone else both return 404.

## Post retention

Send `GET /api/posts/trash?limit=20` with a Bearer access token to list your recoverable posts, newest deletion first. The limit defaults to 20 and accepts 1–50. Each item in `data` includes `id`, `title`, `tags`, `deletedAt` and `expiresAt`. The last field is the recovery deadline. Physical cleanup can occur later.

Pass the returned `nextCursor` as the next request's `cursor` query parameter. Stop when it is null. Keep trash and feed cursors separate because they use different timestamps.

Apply the `add_post_deleted_at` migration before starting the API. Authors can use `DELETE /api/posts/:postId` to move a post to trash and `POST /api/posts/:postId/restore` to recover it as a private draft for up to 30 days. At exactly 30 days restoration closes.

Each running API process schedules permanent deletion daily at midnight in Asia/Kolkata. PostgreSQL advisory lock 1001 prevents concurrent cleanup across instances. If all processes are offline at midnight, expired posts remain hidden until the next successful run.

## Tests

To run integration tests, set `TEST_DATABASE_URL` to a separate PostgreSQL database with the migrations applied and run `npm test` from `backend`. Database tests skip when this variable is absent.
