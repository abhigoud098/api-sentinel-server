import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma';
import { ListIncidentsDto } from './dto/list-incidents.dto';
import { IncidentResponseDto } from './dto/incident-response.dto';

const incidentFields = {
  id: true,
  monitorId: true,
  status: true,
  startedAt: true,
  resolvedAt: true,
  resolvedByCheckId: true,
  durationSeconds: true,
  failureCount: true,
  lastErrorType: true,
  createdAt: true,
  updatedAt: true,
} satisfies Record<keyof IncidentResponseDto, true>;

@Injectable()
export class IncidentQueryService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(
    userId: number,
    { page, limit, status, monitorId }: ListIncidentsDto,
  ) {
    return this.prisma.incident.findMany({
      where: { monitor: { userId }, status, monitorId },
      select: incidentFields,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async findOne(userId: number, id: number) {
    const incident = await this.prisma.incident.findFirst({
      where: { id, monitor: { userId } },
      select: {
        ...incidentFields,
        analyses: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: {
            id: true,
            status: true,
            summary: true,
            severity: true,
            possibleCauses: true,
            investigationSteps: true,
            errorMessage: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    const { analyses, ...detail } = incident;
    return { ...detail, latestAnalysis: analyses[0] ?? null };
  }
}
