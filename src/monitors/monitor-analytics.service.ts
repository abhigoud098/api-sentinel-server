import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  AnalyticsRange,
  CheckStatsDto,
  MonitorAnalyticsDto,
} from './dto/monitor-analytics.dto';

const windows = {
  '24h': { count: 24, hours: 1 },
  '7d': { count: 7, hours: 24 },
  '30d': { count: 30, hours: 24 },
};

type Aggregate = Omit<CheckStatsDto, 'uptimePercent'> & {
  bucket: number | null;
};

function stats(row?: Aggregate): CheckStatsDto {
  const totalChecks = row?.totalChecks ?? 0;
  const successfulChecks = row?.successfulChecks ?? 0;
  return {
    totalChecks,
    successfulChecks,
    failedChecks: row?.failedChecks ?? 0,
    uptimePercent: totalChecks
      ? Math.round((successfulChecks * 10000) / totalChecks) / 100
      : null,
    averageLatencyMs: row?.averageLatencyMs ?? null,
    p95LatencyMs: row?.p95LatencyMs ?? null,
  };
}

@Injectable()
export class MonitorAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(
    userId: number,
    monitorId: number,
    range: AnalyticsRange,
  ): Promise<MonitorAnalyticsDto> {
    const { count, hours } = windows[range];
    const seconds = hours * 3600;
    const end = Date.now();
    const start = end - count * seconds * 1000;
    const from = new Date(start).toISOString();
    const to = new Date(end).toISOString();

    // LEFT JOIN keeps an owned monitor with no checks. Grouping by monitor
    // ensures an inaccessible monitor cannot produce even a summary row.
    const rows = await this.prisma.$queryRaw<Aggregate[]>`
      WITH samples AS (
        SELECT m.id AS monitor_id, c.success,
          CASE WHEN c.success THEN c.response_time_ms END AS latency_ms,
          COALESCE(FLOOR(EXTRACT(EPOCH FROM (c.checked_at - ${from}::timestamp)) / ${seconds})::int, 0) AS bucket
        FROM "monitor" m
        LEFT JOIN "monitor_check" c
          ON c.monitor_id = m.id
          AND c.checked_at >= ${from}::timestamp AND c.checked_at < ${to}::timestamp
        WHERE m.id = ${monitorId} AND m.user_id = ${userId}
      )
      SELECT bucket,
        COUNT(success)::int AS "totalChecks",
        (COUNT(*) FILTER (WHERE success))::int AS "successfulChecks",
        (COUNT(*) FILTER (WHERE NOT success))::int AS "failedChecks",
        ROUND(AVG(latency_ms), 2)::float8 AS "averageLatencyMs",
        ROUND((percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms))::numeric, 2)::float8 AS "p95LatencyMs"
      FROM samples
      GROUP BY monitor_id, ROLLUP(bucket)
    `;
    const byBucket = new Map(rows.map((row) => [row.bucket, row]));
    const summary = byBucket.get(null);
    if (!summary) throw new NotFoundException('Monitor not found');

    return {
      range,
      bucketSize: hours === 1 ? 'hour' : 'day',
      ...stats(summary),
      buckets: Array.from({ length: count }, (_, i) => ({
        start: new Date(start + i * seconds * 1000),
        end: new Date(start + (i + 1) * seconds * 1000),
        ...stats(byBucket.get(i)),
      })),
    };
  }
}
