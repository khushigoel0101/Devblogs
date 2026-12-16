import ApiError from "../utils/ApiError.js";

const isProd = process.env.NODE_ENV === 'production';

//normalize errors to a consistent format
const normalizeError = (err) => {
    if (err instanceof ApiError) {
        return err;
    }
    // Handle Prisma errors
    if(err.name === 'PrismaClientKnownRequestError'){
        switch(err.code){
            case 'P2002':
                return new ApiError(400, 'Unique constraint failed');
            case 'P2025':
                return new ApiError(404, 'Record not found');
            case 'P2003':
                return new ApiError(400, 'Foreign key constraint failed');
            case 'P2004':
                return new ApiError(400, 'A constraint failed on the database');
            default:
                return new ApiError(500, 'Database error');
        }
    }
    if(err.name === 'PrismaClientValidationError'){
        return new ApiError(400, 'Invalid data sent to the database');
    }

    //json web token errors
    if(err.name === 'TokenExpiredError'){
        return new ApiError(401, 'Token has expired');
    }
    if(err.name === 'JsonWebTokenError'){
        return new ApiError(401, 'Invalid token');
    }

    //Zod validation errors
    if(err.name === 'ZodError'){
        const issues = err.issues || err.errors || [];
        const details = issues.map(e => e.message).join(', ');
        return new ApiError(400, 'Validation error', details);
    }

    //anything else is program error
    const unknown = new ApiError(err.statusCode || 500, err.message || 'Internal Server Error');
    unknown.isOperational = false;
    unknown.stack = err.stack;
    return unknown;
}

export const notFoundHandler = (req, res, next) => {
    const error = new ApiError(404, `Not Found - ${req.originalUrl}`);
    next(error);
}

export const errorHandler = (err, req, res, next) => {
    const error = normalizeError(err);
    const statusCode = error.statusCode || 500;
    const response = {
        status: 'error',
        statusCode,
        //operational errors are safe to send to the client, but programming errors should not expose details in production
        message: error.isOperational || isProd
            ? error.message
            : 'Internal Server Error',
    };

    if (error.details) {
        response.details = error.details;
    }
     
    // Include stack trace in non-production environments for debugging
    if (!isProd && error.stack) {
        response.stack = error.stack;
    }

    res.status(statusCode).json(response);
};

export default errorHandler;
    