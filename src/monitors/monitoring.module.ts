import { Module } from '@nestjs/common';
import { ChecksModule } from '../checks';
import { PrismaModule } from '../prisma';
import { QueueModule } from '../queue';
import { MONITOR_QUEUE } from './constants/monitor-queue.constants';
import { MonitorCheckProcessor } from './processors/monitor-check.processor';
import { MonitorsScheduler } from './schedulers/monitors.scheduler';

@Module({
  imports: [
    PrismaModule,
    ChecksModule,
    QueueModule.registerAsync(MONITOR_QUEUE),
  ],
  providers: [MonitorsScheduler, MonitorCheckProcessor],
})
export class MonitoringModule {}
