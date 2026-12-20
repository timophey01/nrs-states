import type { ErrorRequestHandler, RequestHandler } from 'express';
import { DbError, isServiceUnavailable } from '../db/errors.js';
import type { DbHealth } from '../db/health.js';
import { AppError } from '../errors.js';

const RETRY_AFTER_SECONDS = '5';

export function sendError(res: Parameters<RequestHandler>[1], status: number, code: string, message: string): void {
  res
    .set('Cache-Control', 'no-store')
    .status(status)
    .json({ error: { code, message, requestId: res.req.id } });
}

export function dbUnavailable(res: Parameters<RequestHandler>[1]): void {
  res.set('Retry-After', RETRY_AFTER_SECONDS);
  sendError(res, 503, 'DB_UNAVAILABLE', 'Database is temporarily unavailable, retry shortly');
}

export const notFound: RequestHandler = (req, res) => {
  sendError(res, 404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`);
};

export function methodNotAllowed(allow: string): RequestHandler {
  return (req, res) => {
    res.set('Allow', allow);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    sendError(res, 405, 'METHOD_NOT_ALLOWED', `Method ${req.method} not allowed`);
  };
}

function clientErrorStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown; statusCode?: unknown })?.status ?? (err as { statusCode?: unknown })?.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

export function errorHandler(dbHealth: DbHealth): ErrorRequestHandler {
  return (err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof AppError) {
      sendError(res, err.status, err.code, err.message);
      return;
    }
    if (err instanceof DbError && isServiceUnavailable(err.kind)) {
      dbHealth.nudge();
      req.log.warn({ err: err.message, kind: err.kind }, 'database unavailable');
      dbUnavailable(res);
      return;
    }
    const clientStatus = clientErrorStatus(err);
    if (clientStatus !== undefined) {
      sendError(res, clientStatus, 'BAD_REQUEST', 'Malformed request');
      return;
    }
    req.log.error({ err }, 'unhandled error');
    sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
  };
}
