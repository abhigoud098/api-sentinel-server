import {
  BlockedUrlError,
  UrlGuardService,
} from '../http-checker/url-guard.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MonitorStatus, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMonitorDto, ListMonitorsDto, UpdateMonitorDto } from './dto';

export const MAX_MONITORS_PER_USER = 20;
const DEFAULT_RANGE = { expectedStatusMin: 200, expectedStatusMax: 299 };

@Injectable()
export class MonitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly urlGuard: UrlGuardService,
  ) {}

  async create(userId: number, dto: CreateMonitorDto) {
    const data = { ...DEFAULT_RANGE, ...dto };
    this.assertRange(data.expectedStatusMin, data.expectedStatusMax);
    await this.validateUrl(dto.url);
    return this.prisma.$transaction(
      async (tx) => {
        // Serialize creates per owner, even when the user has no monitors yet.
        const owners = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM "user" WHERE id = ${userId} FOR UPDATE
        `;
        if (!owners.length) throw new NotFoundException('User not found');

        const count = await tx.monitor.count({ where: { userId } });
        if (count >= MAX_MONITORS_PER_USER) {
          throw new ConflictException(
            `Monitor limit reached. You can have at most ${MAX_MONITORS_PER_USER} monitors, including paused monitors.`,
          );
        }
        return tx.monitor.create({
          data: { ...data, userId, nextCheckAt: new Date() },
        });
      },
      // After waiting for the lock, count must see the previous commit.
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  findAll(userId: number, { page, limit }: ListMonitorsDto) {
    return this.prisma.monitor.findMany({
      where: { userId },
      orderBy: { id: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async findOne(userId: number, id: number) {
    const monitor = await this.prisma.monitor.findFirst({
      where: { id, userId },
    });
    if (!monitor) throw new NotFoundException('Monitor not found');
    return monitor;
  }

  async update(userId: number, id: number, dto: UpdateMonitorDto) {
    const current = await this.findOne(userId, id);
    this.assertRange(
      dto.expectedStatusMin ?? current.expectedStatusMin,
      dto.expectedStatusMax ?? current.expectedStatusMax,
    );
    if (dto.url !== undefined) await this.validateUrl(dto.url);
    const targetChanged =
      (dto.url !== undefined && dto.url !== current.url) ||
      (dto.method !== undefined && dto.method !== current.method);

    return this.prisma.monitor.update({
      where: { id },
      data: { ...dto, ...(targetChanged && this.freshState()) },
    });
  }

  async setActive(userId: number, id: number, isActive: boolean) {
    const current = await this.findOne(userId, id);
    if (current.isActive === isActive) return current;
    return this.prisma.monitor.update({
      where: { id },
      data: { isActive, ...(isActive && this.freshState()) },
    });
  }

  async remove(userId: number, id: number) {
    await this.findOne(userId, id);
    await this.prisma.monitor.delete({ where: { id } });
  }

  private async validateUrl(url: string) {
    try {
      await this.urlGuard.resolveSafeTarget(url, 5000);
    } catch (error) {
      throw new BadRequestException(
        error instanceof BlockedUrlError
          ? 'Use a public HTTP or HTTPS URL without credentials. Localhost, private and restricted addresses are blocked.'
          : 'Could not resolve the monitor hostname. Check the URL and try again.',
      );
    }
  }

  private freshState() {
    return {
      status: MonitorStatus.PENDING,
      consecutiveFailures: 0,
      nextCheckAt: new Date(),
    };
  }

  private assertRange(min: number, max: number) {
    if (min > max) {
      throw new BadRequestException(
        'expectedStatusMin cannot exceed expectedStatusMax',
      );
    }
  }
}
