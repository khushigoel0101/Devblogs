CREATE INDEX "Post_published_createdAt_idx" ON "Post"("published", "createdAt");
CREATE INDEX "Post_authorId_published_createdAt_idx" ON "Post"("authorId", "published", "createdAt");
