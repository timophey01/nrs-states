import type { Server, ServerResponse } from 'node:http';
import type { Logger } from './logger.js';

export interface ShutdownDeps {
  server: Server;
  monitor: { stop(): Promise<void> };
  pool: { end(): Promise<void> };
  logger: Logger;
  timeoutMs: number;
  exit: (code: number) => void;
}

export function createShutdown({ server, monitor, pool, logger, timeoutMs, exit }: ShutdownDeps) {
  let started = false;
  const active = new Set<ServerResponse>();

  const closeAfterResponse = (res: ServerResponse) => {
    if (!res.headersSent) res.setHeader('Connection', 'close');
  };

  server.on('request', (_req, res: ServerResponse) => {
    if (started) {
      closeAfterResponse(res);
      return;
    }
    active.add(res);
    res.once('close', () => active.delete(res));
  });

  return async function shutdown(reason: string, exitCode = 0): Promise<void> {
    if (started) return;
    started = true;
    logger.info({ reason, inFlight: active.size }, 'shutting down');
    active.forEach(closeAfterResponse);

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      logger.error({ timeoutMs }, 'graceful shutdown timed out, closing remaining connections');
      server.closeAllConnections();
      exit(1);
    }, timeoutMs);

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeIdleConnections();
      });
      if (timedOut) return;
      await monitor.stop();
      await pool.end();
      clearTimeout(timer);
      logger.info('shutdown complete');
      exit(exitCode);
    } catch (err) {
      clearTimeout(timer);
      logger.error({ err }, 'shutdown failed');
      exit(1);
    }
  };
}
