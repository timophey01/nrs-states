import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { classifyDbError, describeDbError } from '../../src/db/errors.js';

function dbError(code: string): pg.DatabaseError {
  const err = new pg.DatabaseError('server error', 0, 'error');
  err.code = code;
  return err;
}

function codeError(code: string, message = `connect ${code}`): Error {
  return Object.assign(new Error(message), { code });
}

describe('classifyDbError', () => {
  it.each([
    ['08006 connection failure', dbError('08006'), 'unavailable'],
    ['57P01 admin shutdown', dbError('57P01'), 'unavailable'],
    ['57P03 cannot connect now', dbError('57P03'), 'unavailable'],
    ['53300 too many connections', dbError('53300'), 'unavailable'],
    ['28P01 auth failed', dbError('28P01'), 'unavailable'],
    ['3D000 database missing', dbError('3D000'), 'unavailable'],
    ['57014 statement timeout', dbError('57014'), 'timeout'],
    ['42P01 undefined table', dbError('42P01'), 'query'],
    ['42601 syntax error', dbError('42601'), 'query'],
    ['23505 unique violation', dbError('23505'), 'query'],
  ])('server error %s', (_label, err, kind) => {
    expect(classifyDbError(err)).toBe(kind);
  });

  it.each([
    'Connection terminated',
    'Connection terminated unexpectedly',
    'Connection terminated due to connection timeout',
    'timeout expired',
    'timeout exceeded when trying to connect',
    'Client was closed and is not queryable',
    'Client has encountered a connection error and is not queryable',
  ])('pg client message "%s" is unavailable', (message) => {
    expect(classifyDbError(new Error(message))).toBe('unavailable');
  });

  it('client-side query timeout is a timeout', () => {
    expect(classifyDbError(new Error('Query read timeout'))).toBe('timeout');
  });

  it.each(['ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN', 'ENOTFOUND', 'EHOSTUNREACH', 'EPIPE', 'ETIMEDOUT'])(
    'transport code %s is unavailable',
    (code) => {
      expect(classifyDbError(codeError(code))).toBe('unavailable');
    },
  );

  it('looks into AggregateError from multi-address connects', () => {
    const err = new AggregateError([codeError('ECONNREFUSED'), codeError('ECONNREFUSED')], '');
    expect(classifyDbError(err)).toBe('unavailable');
  });

  it('looks into error causes', () => {
    expect(classifyDbError(new Error('wrapped', { cause: codeError('ECONNRESET') }))).toBe('unavailable');
  });

  it.each([
    ['TypeError thrown inside pg', new TypeError('Client was passed a null or undefined query')],
    ['pg usage error', new Error('A query must have either text or a name. Supplying neither is unsupported.')],
    ['unknown code', codeError('EINVAL')],
    ['non-error value', 'boom'],
  ])('%s is not mistaken for unavailability', (_label, err) => {
    expect(classifyDbError(err)).toBe('query');
  });
});

describe('describeDbError', () => {
  it('includes the SQLSTATE for server errors', () => {
    expect(describeDbError(dbError('28P01'))).toBe('28P01 server error');
  });

  it('prefixes a transport code not already in the message', () => {
    expect(describeDbError(new Error('x', { cause: codeError('EAI_AGAIN') }))).toBe('EAI_AGAIN x');
    expect(describeDbError(codeError('ECONNREFUSED'))).toBe('connect ECONNREFUSED');
  });
});
