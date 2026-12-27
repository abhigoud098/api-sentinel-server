import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Monitor, MonitorStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { ListMonitorsDto } from './dto';
import { HttpCheckResult, HttpCheckerService } from './http-checker.service';
import { MonitorsService } from './monitors.service';

const MANUAL_CHECK_COOLDOWN_SECONDS = 10;

@Injectable()
export class ChecksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly monitorsService: MonitorsService,
    private readonly httpChecker: HttpCheckerService,
    private readonly redisService: RedisService,
  ) {}

  async runManualCheck(userId: number, monitorId: number) {
    const monitor = await this.monitorsService.findOne(userId, monitorId);
    if (!monitor.isActive) {
      throw new ConflictException('Monitor is paused');
    }

    const rateKey = `manual-check:${monitorId}`;
    const acquired = await this.redisService.client.set(
      rateKey,
      '1',
      'EX',
      MANUAL_CHECK_COOLDOWN_SECONDS,
      'NX',
    );
    if (!acquired) {
      throw new HttpException(
        'Please wait before checking again',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const result = await this.httpChecker.check({
      url: monitor.url,
      method: monitor.method,
      timeoutMs: monitor.timeoutMs,
      expectedStatusMin: monitor.expectedStatusMin,
      expectedStatusMax: monitor.expectedStatusMax,
    });

    return this.recordCheckResult(monitor, result);
  }

  async recordCheckResult(monitor: Monitor, result: HttpCheckResult) {
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const check = await tx.monitorCheck.create({
        data: {
          monitorId: monitor.id,
          success: result.success,
          statusCode: result.statusCode,
          responseTimeMs: result.responseTimeMs,
          errorType: result.errorType,
          errorMessage: result.errorMessage,
          checkedAt: now,
        },
      });

      if (result.success) {
        const updatedMonitor = await tx.monitor.update({
          where: { id: monitor.id },
          data: {
            status: MonitorStatus.UP,
            consecutiveFailures: 0,
            lastCheckedAt: now,
            lastSuccessAt: now,
          },
        });
        return { check, monitor: updatedMonitor };
      }

      // Failure: increment consecutiveFailures atomically
      let updatedMonitor = await tx.monitor.update({
        where: { id: monitor.id },
        data: {
          consecutiveFailures: { increment: 1 },
          lastCheckedAt: now,
          lastFailureAt: now,
        },
      });

      if (
        updatedMonitor.consecutiveFailures >= updatedMonitor.failureThreshold &&
        updatedMonitor.status !== MonitorStatus.DOWN
      ) {
        updatedMonitor = await tx.monitor.update({
          where: { id: monitor.id },
          data: { status: MonitorStatus.DOWN },
        });
      }

      return { check, monitor: updatedMonitor };
    });
  }

  async findAllChecks(
    userId: number,
    monitorId: number,
    { page, limit }: ListMonitorsDto,
  ) {
    await this.monitorsService.findOne(userId, monitorId);
    return this.prisma.monitorCheck.findMany({
      where: { monitorId },
      orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async findOneCheck(userId: number, monitorId: number, checkId: number) {
    await this.monitorsService.findOne(userId, monitorId);
    const check = await this.prisma.monitorCheck.findFirst({
      where: { id: checkId, monitorId },
    });
    if (!check) throw new NotFoundException('Check not found');
    return check;
  }
}
