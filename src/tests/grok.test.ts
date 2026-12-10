import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import settingsOff from './fixtures/grok/settings-off.json';
import settingsOn from './fixtures/grok/settings-on.json';
import { GROK_HOST_PERMISSION, GROK_SETTINGS_URL } from '../detectors/grok-parse';
import { grokDetector } from '../detectors/grok';

const contains = vi.fn();
const fetchMock = vi.fn();
const storageSet = vi.fn();
const storageGet = vi.fn();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function respondWith(body: unknown, status = 200) {
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(body, status)));
}

function firstRequest(): { url: unknown; init: Record<string, unknown> | undefined } {
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  return { url, init };
}

beforeEach(() => {
  contains.mockReset();
  fetchMock.mockReset();
  storageSet.mockReset();
  storageGet.mockReset();
  contains.mockResolvedValue(true);
  vi.stubGlobal('chrome', {
    permissions: { contains },
    storage: { local: { set: storageSet, get: storageGet } },
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('grokDetector.check', () => {
  it('returns unknown and never calls Grok without the host permission', async () => {
    contains.mockResolvedValue(false);

    const result = await grokDetector.check();

    expect(result.status).toBe('unknown');
    expect(contains).toHaveBeenCalledWith({ origins: [GROK_HOST_PERMISSION] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the settings with a single credentialed GET that has no body', async () => {
    respondWith(settingsOn);

    const result = await grokDetector.check();

    expect(result).toMatchObject({ status: 'on', confidence: 0.85 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(contains).toHaveBeenCalledWith({ origins: [GROK_HOST_PERMISSION] });

    const { url, init } = firstRequest();
    expect(url).toBe(GROK_SETTINGS_URL);
    expect(init?.method === undefined || init?.method === 'GET').toBe(true);
    expect(init?.body).toBeUndefined();
    expect(init?.credentials).toBe('include');
    expect(init?.redirect).toBe('error');
  });

  it('sends only the Accept header and no cookie, token or telemetry header', async () => {
    respondWith(settingsOn);

    await grokDetector.check();

    const { init } = firstRequest();
    const headers = new Headers(init?.headers as HeadersInit | undefined);
    expect([...headers.keys()].sort()).toEqual(['accept']);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('authorization')).toBe(false);
  });

  it('keeps response sentinels out of the result and out of chrome.storage', async () => {
    respondWith(settingsOn);

    const result = await grokDetector.check();

    const serializedResult = JSON.stringify(result);
    expect(serializedResult).not.toContain('fixture-not-a-model');
    expect(serializedResult).not.toContain('fixture-not-an-id');
    expect(result.raw).toBeUndefined();
    expect(storageSet).not.toHaveBeenCalled();
    expect(JSON.stringify(storageSet.mock.calls)).not.toContain('fixture-not-a-model');
    expect(JSON.stringify(storageSet.mock.calls)).not.toContain('fixture-not-an-id');
    expect(JSON.stringify(storageGet.mock.calls)).not.toContain('fixture-not-a-model');
  });

  it('logs no sentinel value to the console', async () => {
    const log = vi.spyOn(console, 'log');
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    respondWith(settingsOn);

    await grokDetector.check();

    const calls = JSON.stringify([log.mock.calls, warn.mock.calls, error.mock.calls]);
    expect(calls).not.toContain('fixture-not-a-model');
    expect(calls).not.toContain('fixture-not-an-id');
  });

  it('maps 401 and 403 to not-logged-in', async () => {
    for (const status of [401, 403]) {
      respondWith({}, status);

      const result = await grokDetector.check();

      expect(result.status).toBe('not-logged-in');
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps unexpected statuses to unknown', async () => {
    for (const status of [404, 429, 500]) {
      respondWith({}, status);

      const result = await grokDetector.check();

      expect(result.status).toBe('unknown');
      expect(result.confidence).toBe(0);
    }
  });

  it('returns unknown for a body that is not JSON, without throwing', async () => {
    fetchMock.mockImplementation(
      () => Promise.resolve(new Response('not a json body', { status: 200 })),
    );

    const result = await grokDetector.check();

    expect(result.status).toBe('unknown');
    expect(result.raw).toBeUndefined();
  });

  it('returns unknown when the network fails, without throwing', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await grokDetector.check();

    expect(result.status).toBe('unknown');
  });

  it('returns unknown when a redirect is refused, without throwing', async () => {
    fetchMock.mockRejectedValue(new TypeError('redirect error'));

    const result = await grokDetector.check();

    expect(result.status).toBe('unknown');
  });

  it('reports off when both flags are true', async () => {
    respondWith(settingsOff);

    const result = await grokDetector.check();

    expect(result).toMatchObject({ status: 'off', confidence: 0.85 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
