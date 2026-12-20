import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pinoHttp } from 'pino-http';
import type { Logger } from '../logger.js';

const REQUEST_ID_RE = /^[\w-]{1,64}$/;
const QUIET_PATHS = new Set(['/livez', '/readyz', '/metrics']);

export function httpLogger(logger: Logger) {
  return pinoHttp({
    logger,
    genReqId(req: IncomingMessage, res: ServerResponse) {
      const incoming = req.headers['x-request-id'];
      const id = typeof incoming === 'string' && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customLogLevel(req, res, err) {
      if (err || (res.statusCode >= 500 && res.statusCode !== 503)) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return QUIET_PATHS.has(req.url?.split('?')[0] ?? '') ? 'debug' : 'info';
    },
  });
}
