import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { AppError } from '../shared/errors/AppError.js';

export function validateRequest(schemas: { body?: ZodSchema; query?: ZodSchema; params?: ZodSchema }) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schemas.body) {
        const r = schemas.body.safeParse(req.body);
        if (!r.success) throw AppError.badRequest('Validation failed', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
        req.body = r.data;
      }
      if (schemas.query) {
        const r = schemas.query.safeParse(req.query);
        if (!r.success) throw AppError.badRequest('Query validation failed', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
        req.query = r.data as Request['query'];
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
