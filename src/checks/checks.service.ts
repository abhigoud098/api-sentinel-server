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
import { ListMonitorsDto } from '../monitors/dto';
import {
  HttpCheckResult,
  HttpCheckerService,
} from '../http-checker/http-checker.service';
import { MonitorsService } from '../monitors/monitors.service';
import { IncidentsService } from '../incidents/incidents.service';

const MANUAL_CHECK_COOLDOWN_SECONDS = 10;

@Injectable()
export class ChecksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly monitorsService: MonitorsService,
    private readonly httpChecker: HttpCheckerService,
    private readonly redisService: RedisService,
    private readonly incidentsService: IncidentsService,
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

    const record = await this.recordCheckResult(
      monitor,
      await this.httpChecker.check(monitor),
    );
    if (!record)
      throw new ConflictException('Monitor changed during the check');
    return record;
  }

  async runScheduledCheck(monitorId: number) {
    const monitor = await this.prisma.monitor.findUnique({
      where: { id: monitorId },
    });
    if (!monitor?.isActive) return;
    await this.recordCheckResult(
      monitor,
      await this.httpChecker.check(monitor),
    );
  }

  async recordCheckResult(monitor: Monitor, result: HttpCheckResult) {
    const now = new Date();
    const { id, url, method, expectedStatusMin, expectedStatusMax } = monitor;

    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.monitor.updateMany({
        where: {
          id,
          url,
          method,
          expectedStatusMin,
          expectedStatusMax,
          isActive: true,
        },
        data: {
          lastCheckedAt: now,
          ...(result.success
            ? {
                status: MonitorStatus.UP,
                consecutiveFailures: 0,
                lastSuccessAt: now,
              }
            : { consecutiveFailures: { increment: 1 }, lastFailureAt: now }),
        },
      });
      if (!count) return null;

      let updated = await tx.monitor.findUniqueOrThrow({ where: { id } });
      if (
        !result.success &&
        updated.consecutiveFailures >= updated.failureThreshold &&
        updated.status !== MonitorStatus.DOWN
      ) {
        updated = await tx.monitor.update({
          where: { id },
          data: { status: MonitorStatus.DOWN },
        });
      }

      const check = await tx.monitorCheck.create({
        data: { monitorId: id, ...result, checkedAt: now },
      });
      await this.incidentsService.recordCheck(tx, updated, check);
      return { check, monitor: updated };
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
