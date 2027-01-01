import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MONITOR_QUEUE,
  MonitorCheckJob,
} from '../constants/monitor-queue.constants';

@Injectable()
export class MonitorsScheduler {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(MONITOR_QUEUE) private readonly queue: Queue<MonitorCheckJob>,
  ) {}

  @Interval(15_000)
  async enqueueDueMonitors() {
    const now = new Date();
    const due = await this.prisma.monitor.findMany({
      where: { isActive: true, nextCheckAt: { lte: now } },
      orderBy: { nextCheckAt: 'asc' },
      take: 200,
    });

    for (const { id, nextCheckAt, intervalSeconds } of due) {
      const scheduledAt = new Date(now.getTime() + intervalSeconds * 1000);
      const { count } = await this.prisma.monitor.updateMany({
        where: { id, nextCheckAt, isActive: true },
        data: { nextCheckAt: scheduledAt },
      });
      if (!count) continue;

      try {
        await this.queue.add(
          'check',
          { monitorId: id },
          {
            jobId: `monitor-${id}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000 },
            removeOnComplete: true,
            removeOnFail: true,
          },
        );
      } catch (error) {
        await this.prisma.monitor.updateMany({
          where: { id, nextCheckAt: scheduledAt },
          data: { nextCheckAt },
        });
        throw error;
      }
    }
  }
}
