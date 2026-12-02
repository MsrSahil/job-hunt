'use strict';

const logger = require('./logger');

class AppError extends Error {
  constructor(message, statusCode = 500, context = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.context = context;
  }
}

/**
 * Express centralised error handler — register LAST in app.use chain.
 */
function errorHandler(err, req, res, _next) {
  const status = err.statusCode || 500;
  logger.error({ err, path: req.path, method: req.method }, err.message);
  res.status(status).json({
    error: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack }),
  });
}

module.exports = { AppError, errorHandler };
