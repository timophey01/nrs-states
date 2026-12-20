import type { RequestHandler } from 'express';
import type { Metrics } from '../metrics.js';

const KNOWN_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

export function httpMetrics(metrics: Metrics): RequestHandler {
  return (req, res, next) => {
    const stopTimer = metrics.httpDuration.startTimer();
    metrics.httpInFlight.inc();
    let recorded = false;

    res.on('close', () => {
      if (recorded) return;
      recorded = true;
      metrics.httpInFlight.dec();
      const method = KNOWN_METHODS.has(req.method) ? req.method : 'OTHER';
      const route = req.route ? `${req.baseUrl}${String(req.route.path)}` : 'unmatched';
      const statusCode = res.writableFinished ? String(res.statusCode) : 'aborted';
      metrics.httpRequests.inc({ method, route, status_code: statusCode });
      stopTimer({ method, route });
    });
    next();
  };
}
