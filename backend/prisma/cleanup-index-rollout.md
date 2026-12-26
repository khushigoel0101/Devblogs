# Replacing the post cleanup index

Prisma deploy applies all pending migrations. For a verification pause on a live database, ship two releases. A checkout containing both folders will run both steps back to back.

1. Ship migration history through `20261226000000_expand_post_cleanup_index` only. Run `npx prisma migrate deploy` from the backend. Keep the single-column index in place during verification.
2. Run the checks below. Confirm both indexes are valid and ready. Compare the plan with the baseline using representative data. Check cleanup duration and write latency before continuing.
3. Include `20261226000001_contract_post_cleanup_index` in the next release and deploy. Repeat the checks. Only the composite index should remain in the output.

```sql
SELECT indexrelid::regclass, indisvalid, indisready, pg_get_indexdef(indexrelid)
FROM pg_index
WHERE indrelid = '"Post"'::regclass
  AND indexrelid::regclass::text LIKE '%deletedAt%';

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM "Post"
WHERE "deletedAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '30 days'
ORDER BY "deletedAt", id
LIMIT 1000;
```

The second check measures batch selection. Use plain EXPLAIN to inspect a live DELETE plan. EXPLAIN ANALYZE executes the statement.

## If a migration fails

Pause deployment and inspect the latest migration logs and index definitions. Keep each concurrent operation in its own migration outside an explicit transaction. A [failed concurrent build](https://www.postgresql.org/docs/18/sql-createindex.html) can leave an invalid index. Confirm the build has stopped and the old index is still valid before removing an invalid replacement. After undoing partial changes and correcting the cause, use `npx prisma migrate resolve --rolled-back <failed_migration_name>` and redeploy that stage. The resolve command records migration state and does not undo SQL. If the intended change already completed, verify it before [reconciling Prisma history](https://www.prisma.io/docs/orm/prisma-migrate/workflows/patching-and-hotfixing).
