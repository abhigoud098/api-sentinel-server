import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { ChecksService } from '../../checks/checks.service';
import {
  MONITOR_QUEUE,
  MonitorCheckJob,
} from '../constants/monitor-queue.constants';

@Processor(MONITOR_QUEUE, { concurrency: 10 })
export class MonitorCheckProcessor extends WorkerHost {
  constructor(private readonly checks: ChecksService) {
    super();
  }

  async process(job: Job<MonitorCheckJob>) {
    await this.checks.runScheduledCheck(job.data.monitorId);
  }
}
