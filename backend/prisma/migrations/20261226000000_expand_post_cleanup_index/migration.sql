-- Keep the existing index available during the build. Run outside a transaction.
CREATE INDEX CONCURRENTLY "Post_deletedAt_id_idx" ON "Post" ("deletedAt", "id");
