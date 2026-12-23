import express from "express";
import 'dotenv/config';
import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import postRoutes from './routes/postRoutes.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';

connectDB();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/posts', postRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

app.listen(PORT,() => {
     console.log(`Server is running on port ${PORT}`);
})
