import { Injectable } from '@nestjs/common';
import {
  IncidentStatus,
  Monitor,
  MonitorCheck,
  Prisma,
} from '../generated/prisma/client';

@Injectable()
export class IncidentsService {
  async recordCheck(
    tx: Prisma.TransactionClient,
    monitor: Pick<Monitor, 'consecutiveFailures' | 'failureThreshold'>,
    check: Pick<
      MonitorCheck,
      'id' | 'monitorId' | 'success' | 'checkedAt' | 'errorType'
    >,
  ) {
    const { monitorId, checkedAt, errorType } = check;
    const open = await tx.incident.findFirst({
      where: { monitorId, status: IncidentStatus.OPEN },
      select: { id: true, startedAt: true },
    });

    if (check.success) {
      if (!open) return;
      const resolvedAt = new Date(
        Math.max(checkedAt.getTime(), open.startedAt.getTime()),
      );
      await tx.incident.update({
        where: { id: open.id },
        data: {
          status: IncidentStatus.RESOLVED,
          resolvedAt,
          resolvedByCheckId: check.id,
          durationSeconds: Math.floor(
            (resolvedAt.getTime() - open.startedAt.getTime()) / 1000,
          ),
        },
      });
      return;
    }

    // A resumed monitor may still have an open incident despite a reset streak.
    if (open) {
      await tx.incident.update({
        where: { id: open.id },
        data: { failureCount: { increment: 1 }, lastErrorType: errorType },
      });
    } else if (monitor.consecutiveFailures >= monitor.failureThreshold) {
      await tx.incident.create({
        data: {
          monitorId,
          status: IncidentStatus.OPEN,
          startedAt: checkedAt,
          failureCount: monitor.consecutiveFailures,
          lastErrorType: errorType,
        },
      });
    }
  }
}
