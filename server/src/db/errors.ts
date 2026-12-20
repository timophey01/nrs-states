import pg from 'pg';

export type DbErrorKind = 'unavailable' | 'timeout' | 'query';

const UNAVAILABLE_SQLSTATES = new Set(['57P01', '57P02', '57P03', '28P01', '28000', '3D000']);
const UNAVAILABLE_SQLSTATE_CLASSES = new Set(['08', '53']);
const STATEMENT_TIMEOUT = '57014';

const TRANSPORT_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'ETIMEDOUT',
]);

const UNAVAILABLE_MESSAGES = new Set([
  'Connection terminated',
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'timeout expired',
  'timeout exceeded when trying to connect',
  'Client was closed and is not queryable',
  'Client has encountered a connection error and is not queryable',
]);

const CLIENT_TIMEOUT_MESSAGE = 'Query read timeout';

export class DbError extends Error {
  override name = 'DbError';
  constructor(
    readonly kind: DbErrorKind,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

function transportCode(err: unknown): string | undefined {
  if (!(err instanceof Error)) return undefined;
  const { code } = err as { code?: unknown };
  if (typeof code === 'string') return code;
  if (err instanceof AggregateError) return transportCode(err.errors[0]);
  return err.cause === undefined ? undefined : transportCode(err.cause);
}

export function classifyDbError(err: unknown): DbErrorKind {
  if (err instanceof pg.DatabaseError) {
    const code = err.code ?? '';
    if (code === STATEMENT_TIMEOUT) return 'timeout';
    if (UNAVAILABLE_SQLSTATES.has(code) || UNAVAILABLE_SQLSTATE_CLASSES.has(code.slice(0, 2))) return 'unavailable';
    return 'query';
  }
  if (!(err instanceof Error)) return 'query';
  if (err.message === CLIENT_TIMEOUT_MESSAGE) return 'timeout';
  if (UNAVAILABLE_MESSAGES.has(err.message)) return 'unavailable';
  const code = transportCode(err);
  if (code !== undefined && TRANSPORT_CODES.has(code)) return 'unavailable';
  return 'query';
}

export function isServiceUnavailable(kind: DbErrorKind): boolean {
  return kind === 'unavailable' || kind === 'timeout';
}

export function describeDbError(err: unknown): string {
  if (err instanceof pg.DatabaseError) return `${err.code ?? 'unknown'} ${err.message}`;
  const code = transportCode(err);
  const message = err instanceof Error ? err.message : String(err);
  return code && !message.includes(code) ? `${code} ${message}` : message;
}
