-- Release separately after verifying the composite index and cleanup plan.
DROP INDEX CONCURRENTLY "Post_deletedAt_idx";
