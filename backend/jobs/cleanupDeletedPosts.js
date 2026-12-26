import cron from 'node-cron';
import { cleanupDeletedPosts } from '../services/postService.js';

export function startPostCleanup(cleanup = cleanupDeletedPosts, logger = console) {
    const task = cron.schedule('0 0 * * *', async () => {
        try {
            const count = await cleanup();
            if (count === null) {
                logger.info('Post cleanup skipped: another instance holds the lock');
                return;
            }
            logger.info('Post cleanup completed', { deleted: count });
        } catch (error) {
            logger.error('Post cleanup failed', error);
        }
    }, {
        name: 'cleanup-deleted-posts',
        timezone: 'Asia/Kolkata',
        noOverlap: true,
    });

    task.on('execution:overlap', () => {
        logger.info('Post cleanup skipped: previous run still active');
    });
    return task;
}
