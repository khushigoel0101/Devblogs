import express from "express";
import 'dotenv/config';
import cron from 'node-cron';
import prisma, { connectDB } from './config/db.js';
import { startPostCleanup } from './jobs/cleanupDeletedPosts.js';
import { once } from 'node:events';
import authRoutes from './routes/authRoutes.js';
import postRoutes from './routes/postRoutes.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';

await connectDB();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/posts', postRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(PORT);
await once(server, 'listening');
startPostCleanup();
console.log(`Server is running on port ${PORT}`);

let shuttingDown = false;
async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
        const closed = once(server, 'close');
        server.close();
        await Promise.all([closed, cron.shutdown(15000)]);
        await prisma.$disconnect();
    } catch (error) {
        console.error('Shutdown failed', error);
        process.exitCode = 1;
    }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
