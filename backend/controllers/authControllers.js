import bcrypt from 'bcryptjs';
import prisma from '../config/db.js';
import asyncHandler from '../utils/asyncHandler.js';
import ApiError from '../utils/ApiError.js';



export const registerUser = asyncHandler(async (req, res) => {
   const { name, email, password } = req.body;

   if(!name || !email || !password){
      throw new ApiError(400, 'Please provide name, email and password');
   }
   if(password.length < 6){
      throw new ApiError(400, 'Password must be at least 6 characters');
   }
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
      throw new ApiError(400, 'Please provide a valid email address');
   }

   const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });
    if(existingUser){
        throw new ApiError(409, 'User with this email already exists');
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
        data: {
            name,
            email: normalizedEmail,
            password: hashedPassword,
        },
        select: {
            id: true,
            name: true,
            email: true,
        },
    });

    res.status(201).json({
        status: 'success',
        data: user,
    });
})

export const loginUser = asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const normalizedEmail = email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
        where: { email: normalizedEmail }
    });
    if(!user){
        throw new ApiError(401, 'Invalid email or password');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if(!isPasswordValid){
        throw new ApiError(401, 'Invalid email or password');
    }

    res.status(200).json({
        status: 'success',
        message: 'Login successful',
    });
})