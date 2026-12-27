import type { ApiErrorDetail } from '@medicore/shared-types';

export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 500,
    public readonly code = 'INTERNAL_ERROR',
    public readonly details?: ApiErrorDetail[]
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
  }
  static badRequest(message: string, details?: ApiErrorDetail[]) { return new AppError(message, 400, 'BAD_REQUEST', details); }
  static unauthorized(message = 'Authentication required') { return new AppError(message, 401, 'UNAUTHORIZED'); }
  static forbidden(message = 'Insufficient permissions') { return new AppError(message, 403, 'FORBIDDEN'); }
  static notFound(message = 'Resource not found') { return new AppError(message, 404, 'NOT_FOUND'); }
  static conflict(message: string) { return new AppError(message, 409, 'CONFLICT'); }
}
