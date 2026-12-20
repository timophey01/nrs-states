import express, { type RequestHandler } from 'express';
import type { DbHealth } from './db/health.js';
import { AppError } from './errors.js';
import type { Logger } from './logger.js';
import type { Metrics } from './metrics.js';
import { dbUnavailable, errorHandler, methodNotAllowed, notFound } from './middleware/errorHandler.js';
import { httpLogger } from './middleware/httpLogger.js';
import { httpMetrics } from './middleware/httpMetrics.js';
import type { StatesRepo } from './statesRepo.js';
import { STATE_NAME_RE } from './import/validate.js';

export interface AppDeps {
  repo: StatesRepo;
  dbHealth: DbHealth;
  metrics: Metrics;
  logger: Logger;
}

export function detailPath(state: string): string {
  return `/state/${encodeURIComponent(state)}`;
}

export function createApp({ repo, dbHealth, metrics, logger }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');

  app.use(httpLogger(logger));
  app.use(httpMetrics(metrics));

  const requireDb: RequestHandler = (_req, res, next) => {
    if (dbHealth.isUp()) {
      next();
      return;
    }
    dbHealth.nudge();
    dbUnavailable(res);
  };

  app.get('/livez', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/readyz', (_req, res) => {
    const db = dbHealth.state();
    res.set('Cache-Control', 'no-store');
    if (db.status === 'up') res.json({ status: 'ready', checks: { db } });
    else res.status(503).json({ status: 'not_ready', checks: { db } });
  });

  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', metrics.registry.contentType).send(await metrics.registry.metrics());
  });

  app.get('/states', requireDb, async (_req, res) => {
    const states = await repo.listStates();
    res.set('Cache-Control', 'no-cache').json(
      states.map((s) => ({
        state: s.state,
        population: s.population,
        counties: s.countyCount,
        detail: detailPath(s.state),
      })),
    );
  });

  app.get('/state/:name', requireDb, async (req: express.Request<{ name: string }>, res) => {
    const name = req.params.name.replaceAll('+', ' ');
    if (!STATE_NAME_RE.test(name)) throw new AppError(400, 'BAD_REQUEST', 'Invalid state name');
    const detail = await repo.getStateDetail(name);
    if (!detail) throw new AppError(404, 'STATE_NOT_FOUND', `State '${name}' not found`);
    res.set('Cache-Control', 'no-cache').json({
      state: detail.state,
      population: detail.population,
      countyCount: detail.countyCount,
      countyPopulationTotal: detail.countyPopulationTotal,
      populationMatches: detail.countyPopulationTotal === detail.population,
      populationDiff: detail.countyPopulationTotal - detail.population,
      counties: detail.counties,
    });
  });

  for (const path of ['/livez', '/readyz', '/metrics', '/states', '/state/:name']) {
    app.all(path, methodNotAllowed('GET, HEAD'));
  }
  app.use(notFound);
  app.use(errorHandler(dbHealth));

  return app;
}
