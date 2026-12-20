export interface Config {
  port: number;
  databaseUrl: string;
  logLevel: string;
  dbHealthIntervalMs: number;
  dbPingTimeoutMs: number;
  dbConnectTimeoutMs: number;
  dbStatementTimeoutMs: number;
  dbQueryTimeoutMs: number;
  shutdownTimeoutMs: number;
}

type Env = Record<string, string | undefined>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

function int(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new ConfigError(`${name} must be a non-negative integer`);
  return value;
}

export function requireEnv(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new ConfigError(`${name} is required`);
  return value;
}

export function loadConfig(env: Env = process.env): Config {
  const config: Config = {
    port: int(env, 'PORT', 3000),
    databaseUrl: requireEnv(env, 'DATABASE_URL'),
    logLevel: env.LOG_LEVEL || 'info',
    dbHealthIntervalMs: int(env, 'DB_HEALTH_INTERVAL_MS', 5000),
    dbPingTimeoutMs: int(env, 'DB_PING_TIMEOUT_MS', 1500),
    dbConnectTimeoutMs: int(env, 'DB_CONNECT_TIMEOUT_MS', 2000),
    dbStatementTimeoutMs: int(env, 'DB_STATEMENT_TIMEOUT_MS', 5000),
    dbQueryTimeoutMs: int(env, 'DB_QUERY_TIMEOUT_MS', 7000),
    shutdownTimeoutMs: int(env, 'SHUTDOWN_TIMEOUT_MS', 12000),
  };
  if (config.dbQueryTimeoutMs <= config.dbStatementTimeoutMs) {
    throw new ConfigError('DB_QUERY_TIMEOUT_MS must be greater than DB_STATEMENT_TIMEOUT_MS');
  }
  const worstRequestMs = config.dbConnectTimeoutMs + config.dbQueryTimeoutMs;
  if (config.shutdownTimeoutMs <= worstRequestMs) {
    throw new ConfigError(`SHUTDOWN_TIMEOUT_MS must exceed DB_CONNECT_TIMEOUT_MS + DB_QUERY_TIMEOUT_MS (${worstRequestMs})`);
  }
  return config;
}
