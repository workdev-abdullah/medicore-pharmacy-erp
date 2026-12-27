import type { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger.js';
import { AppError } from '../shared/errors/AppError.js';

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) { next(err); return; }
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: { code: err.code, message: err.message, details: err.details, requestId: req.requestId },
    });
    return;
  }
  if (typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000) {
    res.status(409).json({
      success: false,
      error: { code: 'CONFLICT', message: 'A record with the same unique identifier already exists', requestId: req.requestId },
    });
    return;
  }
  logger.error({ err, requestId: req.requestId, path: req.originalUrl }, 'Unhandled server error');
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred', requestId: req.requestId },
  });
}
