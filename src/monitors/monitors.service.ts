import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MonitorStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMonitorDto, ListMonitorsDto, UpdateMonitorDto } from './dto';

const DEFAULT_RANGE = { expectedStatusMin: 200, expectedStatusMax: 299 };

@Injectable()
export class MonitorsService {
  constructor(private readonly prisma: PrismaService) {}

  create(userId: number, dto: CreateMonitorDto) {
    const data = { ...DEFAULT_RANGE, ...dto };
    this.assertRange(data.expectedStatusMin, data.expectedStatusMax);
    return this.prisma.monitor.create({
      data: { ...data, userId, nextCheckAt: new Date() },
    });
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
