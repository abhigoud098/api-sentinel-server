import {
  CheckErrorType,
  IncidentStatus,
  Prisma,
} from '../generated/prisma/client';
import { IncidentsService } from './incidents.service';

describe('IncidentsService.recordCheck', () => {
  const service = new IncidentsService();
  const checkedAt = new Date('2026-01-01T00:01:05.500Z');
  const open = { id: 8, startedAt: new Date('2026-01-01T00:00:00Z') };
  const failure = {
    id: 12,
    monitorId: 7,
    checkedAt,
    success: false,
    errorType: CheckErrorType.TIMEOUT,
  };

  function setup(existing: typeof open | null = null) {
    const incident = {
      findFirst: jest.fn().mockResolvedValue(existing),
      create: jest.fn(),
      update: jest.fn(),
    };
    const tx = { incident } as unknown as Prisma.TransactionClient;
    return { incident, tx };
  }

  it('does not open before the threshold', async () => {
    const { incident, tx } = setup();
    await service.recordCheck(
      tx,
      { consecutiveFailures: 2, failureThreshold: 3 },
      failure,
    );
    expect(incident.create).not.toHaveBeenCalled();
    expect(incident.update).not.toHaveBeenCalled();
  });

  it('opens at the threshold and counts the full failure streak', async () => {
    const { incident, tx } = setup();
    await service.recordCheck(
      tx,
      { consecutiveFailures: 3, failureThreshold: 3 },
      failure,
    );
    expect(incident.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { monitorId: 7, status: IncidentStatus.OPEN },
      }),
    );
    expect(incident.create).toHaveBeenCalledWith({
      data: {
        monitorId: 7,
        status: IncidentStatus.OPEN,
        startedAt: checkedAt,
        failureCount: 3,
        lastErrorType: CheckErrorType.TIMEOUT,
      },
    });
  });

  it.each([4, 1])(
    'updates the open incident on another failure (streak %i)',
    async (consecutiveFailures) => {
      const { incident, tx } = setup(open);
      await service.recordCheck(
        tx,
        { consecutiveFailures, failureThreshold: 3 },
        { ...failure, errorType: CheckErrorType.DNS_ERROR },
      );
      expect(incident.create).not.toHaveBeenCalled();
      expect(incident.update).toHaveBeenCalledWith({
        where: { id: 8 },
        data: {
          failureCount: { increment: 1 },
          lastErrorType: CheckErrorType.DNS_ERROR,
        },
      });
    },
  );

  it('resolves on recovery with the successful check and elapsed whole seconds', async () => {
    const { incident, tx } = setup(open);
    await service.recordCheck(
      tx,
      { consecutiveFailures: 0, failureThreshold: 3 },
      { ...failure, success: true, errorType: null },
    );
    expect(incident.update).toHaveBeenCalledWith({
      where: { id: 8 },
      data: {
        status: IncidentStatus.RESOLVED,
        resolvedAt: checkedAt,
        resolvedByCheckId: 12,
        durationSeconds: 65,
      },
    });
  });
});
