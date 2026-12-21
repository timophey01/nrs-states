import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { DbHealthMonitor } from './db/health.js';
import { createPool } from './db/pool.js';
import { createLogger } from './logger.js';
import { createMetrics, registerPoolMetrics } from './metrics.js';
import { createShutdown } from './shutdown.js';
import { createStatesRepo } from './statesRepo.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);
const metrics = createMetrics();

const pool = createPool(config, logger, () => monitor.nudge());
registerPoolMetrics(metrics, pool);

const monitor = new DbHealthMonitor({
  ping: () => pool.query('SELECT 1'),
  logger,
  intervalMs: config.dbHealthIntervalMs,
  pingTimeoutMs: config.dbPingTimeoutMs,
  onStatusChange(status) {
    metrics.dbUp.set(status === 'up' ? 1 : 0);
    metrics.dbStatusTransitions.inc({ to: status });
  },
});
metrics.dbUp.set(0);
monitor.start();

const app = createApp({ repo: createStatesRepo(pool, metrics), dbHealth: monitor, metrics, logger });
const server = app.listen(config.port, (err) => {
  if (err) {
    logger.fatal({ err, port: config.port }, 'failed to start listening');
    process.exit(1);
  }
  logger.info({ port: config.port }, 'api listening');
});

const shutdown = createShutdown({
  server,
  monitor,
  pool,
  logger,
  timeoutMs: config.shutdownTimeoutMs,
  exit: (code) => process.exit(code),
});

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (err) => {
  logger.fatal({ err }, 'unhandled rejection');
  void shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  void shutdown('uncaughtException', 1);
});
