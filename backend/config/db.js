import {PrismaClient} from '../generated/prisma/index.js'
import {PrismaPg} from '@prisma/adapter-pg'

const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
})

const prisma = new PrismaClient({
    adapter,
})

export const connectDB = async() => {
    try{
        await prisma.$connect()
        console.log('Database connected successfully');
    } catch (error) {
        console.error('Error connecting to the database:', error);
    }
}

export default prisma;