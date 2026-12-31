import { HealthService } from './health.service';

describe('HealthService', () => {
  it('returns only public liveness fields with ISO time and process uptime', () => {
    const before = Math.floor(process.uptime());
    const result = new HealthService().getLiveness();

    expect(result).toStrictEqual({
      status: 'ok',
      timestamp: new Date(result.timestamp).toISOString(),
      uptime: expect.any(Number),
    });
    expect(result.uptime).toBeGreaterThanOrEqual(before);
    expect(result.uptime).toBeLessThanOrEqual(Math.floor(process.uptime()));
  });
});
