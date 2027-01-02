import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

const ranges = ['24h', '7d', '30d'] as const;
export type AnalyticsRange = (typeof ranges)[number];

export class MonitorAnalyticsQueryDto {
  @ApiPropertyOptional({ enum: [...ranges], default: '24h' })
  @IsIn(ranges)
  range: AnalyticsRange = '24h';
}

export class CheckStatsDto {
  @ApiProperty() totalChecks: number;
  @ApiProperty() successfulChecks: number;
  @ApiProperty() failedChecks: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Successful checks as a percentage of all checks. Null for an empty window.',
  })
  uptimePercent: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Mean response time of successful checks with recorded latency.',
  })
  averageLatencyMs: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Continuous 95th percentile of successful checks with recorded latency.',
  })
  p95LatencyMs: number | null;
}

class AnalyticsBucketDto extends CheckStatsDto {
  @ApiProperty() start: Date;
  @ApiProperty() end: Date;
}

export class MonitorAnalyticsDto extends CheckStatsDto {
  @ApiProperty({ enum: [...ranges] }) range: AnalyticsRange;
  @ApiProperty({ enum: ['hour', 'day'] }) bucketSize: 'hour' | 'day';
  @ApiProperty({
    type: [AnalyticsBucketDto],
    description:
      'Consecutive UTC intervals, oldest first. Start inclusive, end exclusive.',
  })
  buckets: AnalyticsBucketDto[];
}
