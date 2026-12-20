import type { Server, ServerResponse } from 'node:http';
import net from 'node:net';
import type { Logger } from './logger.js';

export interface ShutdownDeps {
  server: Server;
  monitor: { stop(): Promise<void> };
  pool: { end(): Promise<void> };
  logger: Logger;
  timeoutMs: number;
  idleGraceMs?: number;
  exit: (code: number) => void;
}

export function createShutdown({ server, monitor, pool, logger, timeoutMs, idleGraceMs = 1000, exit }: ShutdownDeps) {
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
      // http.Server#close() drops idle keep-alive sockets at once, resetting clients that are reusing them right now;
      // stop listening first and give those sockets a moment to receive a `Connection: close` response instead.
      const idleTimer = setTimeout(() => server.closeIdleConnections(), idleGraceMs);
      await new Promise<void>((resolve, reject) => {
        net.Server.prototype.close.call(server, (err) => (err ? reject(err) : resolve()));
      });
      clearTimeout(idleTimer);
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
