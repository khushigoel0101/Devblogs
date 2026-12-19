import test from 'node:test';
import assert from 'node:assert/strict';
import { errorHandler } from '../middlewares/errorHandler.js';
import ApiError from '../utils/ApiError.js';

function respond(environment, error) {
    const previous = process.env.NODE_ENV;
    const res = {
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; },
    };
    try {
        process.env.NODE_ENV = environment;
        errorHandler(error, {}, res, assert.fail);
    } finally {
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
    }
    assert.equal(res.statusCode, res.body.statusCode);
    return res.body;
}

test('production hides unexpected messages, details and stacks', () => {
    const internal = new ApiError(500, 'Private message', 'Private details');
    internal.isOperational = false;
    for (const error of [new Error('Private message'), internal]) {
        //deepEqual is used to compare objects, not assert.equal bcz equal checks refrence and deepEqual checks values of objects
        assert.deepEqual(respond('production', error), {
            status: 'error', statusCode: 500, message: 'Internal Server Error',
        });
    }
});

test('production preserves safe validation feedback without a stack', () => {
    const error = new ApiError(400, 'Validation error', 'Email is required');
    assert.deepEqual(respond('production', error), {
        status: 'error', statusCode: 400, message: error.message, details: error.details,
    });
});

test('development includes the original message and stack', () => {
    const error = new Error('Debug message');
    const body = respond('development', error);
    assert.equal(body.message, error.message);
    assert.equal(body.stack, error.stack);
});

test('delegates errors after headers have been sent', () => {
    const error = new Error('Stream failed');
    let forwarded;
    errorHandler(error, {}, { headersSent: true }, err => { forwarded = err; });
    assert.equal(forwarded, error);
});
