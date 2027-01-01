import { Logger } from '@nestjs/common';
import {
  CheckErrorType,
  IncidentStatus,
  Monitor,
  MonitorStatus,
} from '../generated/prisma/client';
import { IncidentsService } from '../incidents/incidents.service';
import type { HttpCheckResult } from '../http-checker/http-checker.service';
import { ChecksService } from './checks.service';

describe('post-commit incident alerts', () => {
  const monitor = {
    id: 7,
    userId: 9,
    name: 'private-name',
    url: 'https://user:password@example.org/private-path?token=secret',
    failureThreshold: 2,
  } as Monitor;
  const failure: HttpCheckResult = {
    success: false,
    statusCode: null,
    responseTimeMs: 1000,
    errorType: CheckErrorType.TIMEOUT,
    errorMessage: 'private-error',
  };
  const success = {
    ...failure,
    success: true,
    statusCode: 200,
    errorType: null,
    errorMessage: null,
  };

  function setup() {
    const down = {
      ...monitor,
      consecutiveFailures: 2,
      status: MonitorStatus.DOWN,
    };
    const open = {
      id: 21,
      monitorId: 7,
      status: IncidentStatus.OPEN,
      startedAt: new Date(),
    };
    const tx = {
      monitor: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(down),
      },
      monitorCheck: {
        create: jest
          .fn()
          .mockImplementation(({ data }) => ({ ...data, id: 11 })),
      },
      incident: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(open),
        update: jest
          .fn()
          .mockImplementation(({ data }) => ({ ...open, ...data })),
      },
    };
    const committed = jest.fn();
    const prisma = {
      $transaction: jest.fn(async (run) => {
        const result = await run(tx);
        committed();
        return result;
      }),
      user: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ email: 'owner@example.org' }),
      },
    };
    const send = jest.fn();
    const service = new ChecksService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      new IncidentsService(),
      { send } as never,
    );
    return { service, prisma, tx, send, committed, open };
  }

  it('queues one alert per transition after commit, with no sensitive monitor fields', async () => {
    const { service, prisma, tx, send, committed, open } = setup();
    tx.monitor.findUniqueOrThrow.mockResolvedValueOnce({
      ...monitor,
      consecutiveFailures: 1,
    });
    await service.recordCheckResult(monitor, failure);
    expect(send).not.toHaveBeenCalled();
    await service.recordCheckResult(monitor, failure);
    expect(send).toHaveBeenCalledTimes(1);
    expect(prisma.user.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 9 },
      select: { email: true },
    });
    expect(send.mock.invocationCallOrder[0]).toBeGreaterThan(
      committed.mock.invocationCallOrder[1],
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'API DOWN', to: 'owner@example.org' }),
      'incident-21-OPEN',
    );

    tx.incident.findFirst.mockResolvedValueOnce(open);
    await service.recordCheckResult(monitor, failure);
    expect(send).toHaveBeenCalledTimes(1);
    jest.useFakeTimers().setSystemTime(open.startedAt.getTime() + 65000);
    try {
      tx.incident.findFirst.mockResolvedValueOnce(open);
      await service.recordCheckResult(monitor, success);
      await service.recordCheckResult(monitor, success);
    } finally {
      jest.useRealTimers();
    }
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.invocationCallOrder[1]).toBeGreaterThan(
      committed.mock.invocationCallOrder[3],
    );
    expect(send).toHaveBeenLastCalledWith(
      {
        subject: 'API RECOVERED',
        to: 'owner@example.org',
        mailBodyOrTemplate: expect.stringContaining('Downtime: 65 seconds'),
      },
      'incident-21-RESOLVED',
    );
    expect(JSON.stringify(send.mock.calls)).not.toMatch(
      /private|password|token|secret/,
    );
  });

  it('never sends when commit fails', async () => {
    const { service, prisma, send, tx } = setup();
    prisma.$transaction.mockImplementationOnce(async (run) => {
      await run(tx);
      throw new Error('commit failed');
    });
    await expect(service.recordCheckResult(monitor, failure)).rejects.toThrow(
      'commit failed',
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the saved result and logs a sanitized error when enqueue fails', async () => {
    const { service, send, committed } = setup();
    const log = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
    try {
      send.mockRejectedValue(new Error('secret'));
      await expect(
        service.recordCheckResult(monitor, failure),
      ).resolves.toMatchObject({
        check: { id: 11 },
        monitor: { id: 7 },
      });
      expect(committed).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('incident #21'),
        'ChecksService',
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
    } finally {
      log.mockRestore();
    }
  });
});
