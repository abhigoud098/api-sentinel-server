import { ConflictException, HttpException, HttpStatus } from '@nestjs/common';
import { CheckErrorType, Monitor, MonitorStatus } from '../generated/prisma/client';
import { ChecksService } from './checks.service';

describe('ChecksService', () => {
  const baseMonitor: Monitor = {
    id: 1,
    userId: 10,
    name: 'Example',
    url: 'https://example.com',
    method: 'GET',
    intervalSeconds: 300,
    timeoutMs: 5000,
    expectedStatusMin: 200,
    expectedStatusMax: 299,
    failureThreshold: 3,
    consecutiveFailures: 0,
    isActive: true,
    status: MonitorStatus.PENDING,
    lastCheckedAt: null,
    lastSuccessAt: null,
    lastFailureAt: null,
    nextCheckAt: new Date('2026-01-01T00:00:00.000Z'),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function createService(overrides?: {
    monitor?: Monitor;
    redisSetResult?: string | null;
  }) {
    const monitor = overrides?.monitor ?? { ...baseMonitor };
    const tx = {
      monitorCheck: {
        create: jest.fn(async ({ data }) => ({ id: 99, ...data })),
      },
      monitor: {
        update: jest.fn(async ({ data }) => {
          if (
            data.consecutiveFailures &&
            typeof data.consecutiveFailures === 'object' &&
            'increment' in data.consecutiveFailures
          ) {
            monitor.consecutiveFailures += data.consecutiveFailures.increment;
          } else if (typeof data.consecutiveFailures === 'number') {
            monitor.consecutiveFailures = data.consecutiveFailures;
          }
          if (data.status) monitor.status = data.status;
          if (data.lastCheckedAt) monitor.lastCheckedAt = data.lastCheckedAt;
          if (data.lastSuccessAt) monitor.lastSuccessAt = data.lastSuccessAt;
          if (data.lastFailureAt) monitor.lastFailureAt = data.lastFailureAt;
          return { ...monitor };
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (cb) => cb(tx)),
    };
    const monitorsService = {
      findOne: jest.fn(async () => ({ ...monitor })),
    };
    const httpChecker = {
      check: jest.fn(async () => ({
        success: true,
        statusCode: 200,
        responseTimeMs: 42,
        errorType: null,
        errorMessage: null,
      })),
    };
    const redisService = {
      client: {
        set: jest.fn(async () =>
          overrides?.redisSetResult === undefined
            ? 'OK'
            : overrides.redisSetResult,
        ),
      },
    };

    const service = new ChecksService(
      prisma as any,
      monitorsService as any,
      httpChecker as any,
      redisService as any,
    );

    return { service, tx, prisma, monitor, httpChecker, redisService };
  }

  it('marks monitor UP and resets consecutiveFailures on success without changing nextCheckAt', async () => {
    const monitor = {
      ...baseMonitor,
      status: MonitorStatus.DOWN,
      consecutiveFailures: 3,
    };
    const { service, tx } = createService({ monitor });

    const res = await service.recordCheckResult(monitor, {
      success: true,
      statusCode: 200,
      responseTimeMs: 50,
      errorType: null,
      errorMessage: null,
    });

    expect(res.monitor.status).toBe(MonitorStatus.UP);
    expect(res.monitor.consecutiveFailures).toBe(0);
    expect(tx.monitor.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({ nextCheckAt: expect.anything() }),
      }),
    );
  });

  it('increments consecutiveFailures atomically and keeps status until threshold reached', async () => {
    const monitor = {
      ...baseMonitor,
      status: MonitorStatus.UP,
      failureThreshold: 3,
      consecutiveFailures: 1,
    };
    const { service, tx } = createService({ monitor });

    const res = await service.recordCheckResult(monitor, {
      success: false,
      statusCode: 500,
      responseTimeMs: 120,
      errorType: CheckErrorType.UNEXPECTED_STATUS,
      errorMessage: 'Expected 200-299, got 500',
    });

    expect(res.monitor.consecutiveFailures).toBe(2);
    expect(res.monitor.status).toBe(MonitorStatus.UP);
    expect(tx.monitor.update).toHaveBeenCalledTimes(1);
    expect(tx.monitor.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          consecutiveFailures: { increment: 1 },
        }),
      }),
    );
  });

  it('marks monitor DOWN when consecutiveFailures reaches failureThreshold', async () => {
    const monitor = {
      ...baseMonitor,
      status: MonitorStatus.UP,
      failureThreshold: 3,
      consecutiveFailures: 2,
    };
    const { service, tx } = createService({ monitor });

    const res = await service.recordCheckResult(monitor, {
      success: false,
      statusCode: null,
      responseTimeMs: 5000,
      errorType: CheckErrorType.TIMEOUT,
      errorMessage: 'Request timed out',
    });

    expect(res.monitor.consecutiveFailures).toBe(3);
    expect(res.monitor.status).toBe(MonitorStatus.DOWN);
    expect(tx.monitor.update).toHaveBeenCalledTimes(2);
  });

  it('throws 409 Conflict when running manual check on a paused monitor', async () => {
    const { service } = createService({
      monitor: { ...baseMonitor, isActive: false },
    });

    await expect(service.runManualCheck(10, 1)).rejects.toThrow(
      ConflictException,
    );
  });

  it('throws 429 Too Many Requests when rate limited', async () => {
    const { service } = createService({ redisSetResult: null });

    await expect(service.runManualCheck(10, 1)).rejects.toEqual(
      new HttpException(
        'Please wait before checking again',
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
  });
});
