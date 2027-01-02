import { Inject } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { PrismaService } from '../../prisma';
import {
  AI_PROVIDER,
  ANALYSIS_QUEUE,
  AiProvider,
  validateAnalysis,
} from './ai.provider';

const checkFields = {
  checkedAt: true,
  statusCode: true,
  responseTimeMs: true,
  success: true,
  errorType: true,
} as const;

// Reject URL-like names, credential labels and opaque key-like strings.
function safeLabel(value: string) {
  return /^[\p{L}\p{N} ._-]{1,100}$/u.test(value) &&
    !/token|secret|passw|api[ _-]?key|bearer|credential|sk-|gsk_|[a-z0-9]{24}/i.test(
      value,
    )
    ? value
    : '[redacted]';
}

@Processor(ANALYSIS_QUEUE, { concurrency: 2 })
export class AnalysisProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {
    super();
  }

  async process({ data: { analysisId } }: Job<{ analysisId: number }>) {
    const pending = { id: analysisId, status: 'PENDING' as const };
    try {
      const row = await this.prisma.incidentAnalysis.findFirst({
        where: pending,
        select: {
          model: true,
          incident: {
            select: {
              failureCount: true,
              monitor: {
                select: {
                  name: true,
                  url: true,
                  checks: {
                    orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
                    take: 10,
                    select: checkFields,
                  },
                },
              },
            },
          },
        },
      });
      if (!row) return;
      if (!this.provider.enabled || this.provider.model !== row.model)
        throw new Error('AI unavailable');
      const { monitor, failureCount } = row.incident;
      // Refresh the lease before calling Groq. An expired job cannot restart.
      const claim = await this.prisma.incidentAnalysis.updateMany({
        where: pending,
        data: { updatedAt: new Date() },
      });
      if (!claim.count) return;
      const result = await this.provider.analyze({
        monitorName: safeLabel(monitor.name),
        hostname: safeLabel(new URL(monitor.url).hostname),
        failureCount,
        checks: monitor.checks
          .slice(0, 10)
          .map(
            ({
              checkedAt,
              statusCode,
              responseTimeMs,
              success,
              errorType,
            }) => ({
              checkedAt,
              statusCode,
              responseTimeMs,
              success,
              errorType,
            }),
          ),
      });
      const validated = validateAnalysis(result);
      await this.prisma.incidentAnalysis.updateMany({
        where: pending,
        data: { status: 'COMPLETED', ...validated },
      });
    } catch (error) {
      const timeout =
        typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        error.name === 'TimeoutError';
      await this.prisma.incidentAnalysis.updateMany({
        where: pending,
        data: {
          status: 'FAILED',
          errorMessage: timeout ? 'Analysis timed out' : 'Analysis failed',
        },
      });
    }
  }
}
