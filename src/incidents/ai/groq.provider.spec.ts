import { aiConfig } from './ai.config';
import { GroqProvider } from './groq.provider';

const input = {
  monitorName: 'Test',
  hostname: 'example.org',
  failureCount: 3,
  checks: [],
};
function provider(maxRetries: number) {
  return new GroqProvider({
    enabled: true,
    key: 'mock',
    model: 'test',
    timeoutMs: 500,
    maxRetries,
  });
}

describe('AI retry configuration', () => {
  it.each([
    [undefined, 1],
    ['', 1],
    ['0', 0],
    ['2', 2],
    ['3', 3],
    ['10', 3],
    ['-1', 1],
    ['1.5', 1],
    ['invalid', 1],
  ] as const)('handles %s', (value, expected) => {
    const env = jest.replaceProperty(process, 'env', { AI_MAX_RETRIES: value });
    try {
      expect(aiConfig().maxRetries).toBe(expected);
    } finally {
      env.restore();
    }
  });
});

describe('Groq retries', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function mockFetch() {
    return jest
      .spyOn(global, 'fetch')
      .mockImplementation(async () =>
        Response.json({ choices: [{ message: { content: '{"ok":true}' } }] }),
      );
  }

  it('backs off for timeout, network failure and 5xx, then succeeds', async () => {
    const calls = mockFetch()
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockRejectedValueOnce(
        new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const result = provider(3).analyze(input);
    for (const [i, delay] of [1000, 2000, 4000].entries()) {
      await jest.advanceTimersByTimeAsync(delay - 1);
      expect(calls).toHaveBeenCalledTimes(i + 1);
      await jest.advanceTimersByTimeAsync(1);
    }
    await expect(result).resolves.toEqual({ ok: true });
    expect(calls).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['3', 3000],
    ['30', 30000],
    ['Thu, 01 Jan 2026 00:00:05 GMT', 5000],
    ['bad', 1000],
    ['0', 1000],
    [null, 1000],
  ] as const)('waits on 429 with Retry-After %s', async (header, delay) => {
    const calls = mockFetch().mockResolvedValueOnce(
      new Response(null, {
        status: 429,
        headers: header ? { 'Retry-After': header } : {},
      }),
    );
    const result = provider(1).analyze(input);
    await jest.advanceTimersByTimeAsync(delay - 1);
    expect(calls).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ ok: true });
    expect(calls).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403, 404, 408, 422])(
    'never retries HTTP %i',
    async (status) => {
      const calls = mockFetch().mockResolvedValueOnce(
        new Response(null, { status }),
      );
      await expect(provider(3).analyze(input)).rejects.toThrow();
      expect(calls).toHaveBeenCalledTimes(1);
    },
  );

  it('does not retry a malformed provider response', async () => {
    const calls = mockFetch().mockResolvedValueOnce(new Response('not JSON'));
    await expect(provider(3).analyze(input)).rejects.toThrow();
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it.each([0, 1, 3])('stops after exactly %i retries', async (count) => {
    const calls = mockFetch().mockImplementation(
      async () => new Response(null, { status: 500 }),
    );
    const result = expect(provider(count).analyze(input)).rejects.toThrow();
    await jest.advanceTimersByTimeAsync(8000);
    await result;
    expect(calls).toHaveBeenCalledTimes(count + 1);
  });

  it('rejects a Retry-After date more than 30 seconds away', async () => {
    const calls = mockFetch().mockResolvedValueOnce(
      new Response(null, {
        status: 429,
        headers: { 'Retry-After': 'Thu, 01 Jan 2026 00:00:31 GMT' },
      }),
    );
    await expect(provider(3).analyze(input)).rejects.toThrow();
    expect(calls).toHaveBeenCalledTimes(1);
  });
});
