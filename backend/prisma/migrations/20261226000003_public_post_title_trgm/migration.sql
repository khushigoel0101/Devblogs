CREATE INDEX CONCURRENTLY "Post_public_title_trgm_idx"
ON "Post" USING GIN ("title" gin_trgm_ops)
WHERE published AND "deletedAt" IS NULL;
