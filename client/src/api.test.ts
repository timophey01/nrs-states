import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, fetchStateDetail, fetchStates, resolveDetailUrl } from './api';

function mockFetch(response: Response | Error) {
  const fn = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('resolveDetailUrl', () => {
  it('resolves relative links against the page origin', () => {
    expect(resolveDetailUrl('/state/New%20York', 'http://localhost:8080/')).toBe('http://localhost:8080/state/New%20York');
  });

  it('refuses links to another origin', () => {
    expect(() => resolveDetailUrl('http://evil.example/state/Iowa', 'http://localhost:8080/')).toThrow(ApiError);
  });
});

describe('fetch helpers', () => {
  it('fetches the detail link exactly as given', async () => {
    const fn = mockFetch(Response.json({ state: 'Iowa' }));
    await fetchStateDetail('/state/Iowa?probe=1');
    expect(fn).toHaveBeenCalledWith(`${window.location.origin}/state/Iowa?probe=1`, expect.anything());
  });

  it('uses the API error message from a JSON error body', async () => {
    mockFetch(Response.json({ error: { code: 'STATE_NOT_FOUND', message: "State 'X' not found" } }, { status: 404 }));
    await expect(fetchStates()).rejects.toMatchObject({ message: "State 'X' not found", status: 404 });
  });

  it('survives non-JSON error bodies', async () => {
    mockFetch(new Response('<html>oops</html>', { status: 500, headers: { 'Content-Type': 'text/html' } }));
    await expect(fetchStates()).rejects.toMatchObject({ message: 'Request failed (HTTP 500).', status: 500 });
  });

  it('explains an HTML 502 from the proxy as a temporary outage', async () => {
    mockFetch(new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }));
    await expect(fetchStates()).rejects.toMatchObject({ message: expect.stringContaining('temporarily unavailable'), status: 502 });
  });

  it('explains 503 as a temporary outage', async () => {
    mockFetch(Response.json({ error: { code: 'DB_UNAVAILABLE', message: 'x' } }, { status: 503 }));
    await expect(fetchStates()).rejects.toThrow(/temporarily unavailable/);
  });

  it('reports network failures', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    await expect(fetchStates()).rejects.toThrow(/could not be reached/);
  });
});
