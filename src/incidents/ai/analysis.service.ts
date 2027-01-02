import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma';
import { AI_PROVIDER, ANALYSIS_QUEUE, AiProvider } from './ai.provider';

@Injectable()
export class AnalysisService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(ANALYSIS_QUEUE)
    private readonly queue: Queue<{ analysisId: number }>,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  async request(userId: number, incidentId: number) {
    const analysis = await this.prisma.$transaction(async (tx) => {
      // Serialize requests across API workers without holding a lock during inference.
      const owned = await tx.$queryRaw<{ id: number }[]>`
        SELECT i.id FROM "incident" i
        JOIN "monitor" m ON m.id = i.monitor_id
        WHERE i.id = ${incidentId} AND m.user_id = ${userId}
        FOR UPDATE OF i`;
      if (!owned.length) throw new NotFoundException('Incident not found');
      if (!this.provider.enabled)
        throw new ServiceUnavailableException('Incident AI is disabled');
      const pending = { incidentId, status: 'PENDING' as const };
      // Recover jobs lost between commit and enqueue, or after a worker crash.
      await tx.incidentAnalysis.updateMany({
        where: {
          ...pending,
          updatedAt: { lt: new Date(Date.now() - 10 * 60_000) },
        },
        data: { status: 'FAILED', errorMessage: 'Analysis expired' },
      });
      if (
        await tx.incidentAnalysis.findFirst({
          where: pending,
          select: { id: true },
        })
      )
        throw new ConflictException('Analysis already pending');
      return tx.incidentAnalysis.create({
        data: {
          ...pending,
          provider: this.provider.name,
          model: this.provider.model,
        },
        select: { id: true, incidentId: true, status: true },
      });
    });

    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.queue.add(
          'analyze',
          { analysisId: analysis.id },
          { jobId: 'analysis-' + analysis.id },
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Queue timeout')), 3000);
        }),
      ]);
    } catch {
      await this.prisma.incidentAnalysis.updateMany({
        where: { id: analysis.id, status: 'PENDING' },
        data: { status: 'FAILED', errorMessage: 'Analysis queue unavailable' },
      });
      throw new ServiceUnavailableException('Analysis queue unavailable');
    } finally {
      clearTimeout(timer);
    }
    return analysis;
  }
}
