CREATE INDEX CONCURRENTLY "Post_public_content_trgm_idx"
ON "Post" USING GIN ("content" gin_trgm_ops)
WHERE published AND "deletedAt" IS NULL;
