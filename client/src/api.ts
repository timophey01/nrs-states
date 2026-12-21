import type { StateDetail, StateSummary } from './types';

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

async function errorMessage(res: Response): Promise<string> {
  if ([502, 503, 504].includes(res.status)) return 'The service is temporarily unavailable. Please retry shortly.';
  try {
    const body: unknown = await res.json();
    const message = (body as { error?: { message?: unknown } })?.error?.message;
    if (typeof message === 'string') return message;
  } catch {
    // the body is not JSON, e.g. an HTML error page
  }
  return `Request failed (HTTP ${res.status}).`;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if (signal?.aborted) throw signal.reason ?? err;
    throw new ApiError('Network error: the API could not be reached.');
  }
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  return (await res.json()) as T;
}

export function resolveDetailUrl(detail: string, base: string = window.location.href): string {
  const url = new URL(detail, base);
  if (url.origin !== new URL(base).origin) {
    throw new ApiError('Refusing to follow a detail link to another origin.');
  }
  return url.href;
}

export function fetchStates(signal?: AbortSignal): Promise<StateSummary[]> {
  return getJson<StateSummary[]>('/states', signal);
}

export async function fetchStateDetail(detail: string, signal?: AbortSignal): Promise<StateDetail> {
  return getJson<StateDetail>(resolveDetailUrl(detail), signal);
}
