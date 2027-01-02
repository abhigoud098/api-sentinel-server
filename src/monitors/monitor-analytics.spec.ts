import { configureApiRoutes } from '../api-paths';
import {
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { AccessGuard, JwtAuthGuard, UserType } from '@Common';
import { PrismaService } from '../prisma';
import { MonitorAnalyticsService } from './monitor-analytics.service';
import { MonitorsModule } from './monitors.module';
import { MonitorsService } from './monitors.service';

const summary = {
  bucket: null,
  totalChecks: 3,
  successfulChecks: 2,
  failedChecks: 1,
  averageLatencyMs: 150,
  p95LatencyMs: 195,
};
const empty = {
  totalChecks: 0,
  successfulChecks: 0,
  failedChecks: 0,
  averageLatencyMs: null,
  p95LatencyMs: null,
};

describe('Monitor analytics', () => {
  it('uses the full window for uptime and latency and fills missing buckets', async () => {
    const query = jest.fn().mockResolvedValue([
      {
        ...summary,
        bucket: 0,
        totalChecks: 2,
        successfulChecks: 1,
        averageLatencyMs: 100,
        p95LatencyMs: 100,
      },
      {
        ...summary,
        bucket: 1,
        totalChecks: 1,
        successfulChecks: 1,
        failedChecks: 0,
        averageLatencyMs: 200,
        p95LatencyMs: 200,
      },
      summary,
    ]);
    const service = new MonitorAnalyticsService({ $queryRaw: query } as never);
    const result = await service.get(9, 7, '24h');
    expect(result).toMatchObject({
      uptimePercent: 66.67,
      totalChecks: 3,
      successfulChecks: 2,
      failedChecks: 1,
      averageLatencyMs: 150,
      p95LatencyMs: 195,
    });
    expect(result.buckets[0]).toMatchObject({
      uptimePercent: 50,
      averageLatencyMs: 100,
      p95LatencyMs: 100,
    });
    expect(result.buckets[1]).toMatchObject({
      uptimePercent: 100,
      averageLatencyMs: 200,
    });
    expect(result.buckets[2]).toMatchObject({ ...empty, uptimePercent: null });
    expect(result.buckets[0].end).toEqual(result.buckets[1].start);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('counts failures for uptime but excludes them from both latency aggregates', async () => {
    const failed = { ...empty, totalChecks: 3, failedChecks: 3 };
    const query = jest.fn().mockResolvedValue([
      { ...failed, bucket: null },
      { ...failed, bucket: 0 },
    ]);
    const service = new MonitorAnalyticsService({ $queryRaw: query } as never);
    const result = await service.get(9, 7, '7d');
    const sql = query.mock.calls[0][0].join('?');
    expect(sql).toContain(
      'CASE WHEN c.success THEN c.response_time_ms END AS latency_ms',
    );
    expect(sql).toContain('AVG(latency_ms)');
    expect(sql).toContain(
      'percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)',
    );
    expect(result).toMatchObject({ ...failed, uptimePercent: 0 });
    expect(result.buckets[0]).toMatchObject({ ...failed, uptimePercent: 0 });
    expect(result.buckets[1]).toMatchObject({ ...empty, uptimePercent: null });
  });

  it.each([
    ['24h', 24, 3600],
    ['7d', 7, 86400],
    ['30d', 30, 86400],
  ] as const)(
    'preserves all totals for a rolling %s window starting mid-hour',
    async (range, count, seconds) => {
      const end = Date.parse('2026-06-01T13:27:41.123Z');
      const start = end - count * seconds * 1000;
      const clock = jest.spyOn(Date, 'now').mockReturnValue(end);
      try {
        const query = jest
          .fn()
          .mockResolvedValue([
            { ...summary, bucket: count - 1, totalChecks: 2, failedChecks: 0 },
            { ...empty, bucket: 0, totalChecks: 1, failedChecks: 1 },
            summary,
          ]);
        const result = await new MonitorAnalyticsService({
          $queryRaw: query,
        } as never).get(9, 7, range);
        const [, origin, width, from, to] = query.mock.calls[0];
        expect([origin, width, from, to]).toEqual([
          new Date(start).toISOString(),
          seconds,
          new Date(start).toISOString(),
          new Date(end).toISOString(),
        ]);
        expect(result.buckets).toHaveLength(count);
        result.buckets.forEach((bucket, index) => {
          expect(bucket.start.getTime()).toBe(start + index * seconds * 1000);
          expect(bucket.end.getTime()).toBe(
            start + (index + 1) * seconds * 1000,
          );
        });
        expect(
          result.buckets.reduce((sum, bucket) => sum + bucket.totalChecks, 0),
        ).toBe(result.totalChecks);
      } finally {
        clock.mockRestore();
      }
    },
  );
});

describe('GET /api/v1/monitors/:id/analytics', () => {
  let app: INestApplication;
  const query = jest.fn();
  const setActive = jest.fn().mockResolvedValue({ id: 7 });
  beforeAll(async () => {
    const ref = await Test.createTestingModule({ imports: [MonitorsModule] })
      .overrideProvider(MonitorsService)
      .useValue({ setActive })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: query })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const req = context.switchToHttp().getRequest();
          if (!req.headers.authorization) throw new UnauthorizedException();
          req.user = {
            type: UserType.User,
            id: Number(req.headers.authorization),
          };
          return true;
        },
      })
      .overrideGuard(AccessGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = ref.createNestApplication();
    configureApiRoutes(app);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  });
  beforeEach(() => {
    query.mockReset();
  });
  afterAll(async () => {
    await app.close();
  });

  it.each([
    ['pause', false],
    ['resume', true],
  ] as const)('uses POST for %s', async (action, active) => {
    const url = '/api/v1/monitors/7/' + action;
    await request(app.getHttpServer())
      .post(url)
      .set('Authorization', '9')
      .expect(200);
    expect(setActive).toHaveBeenLastCalledWith(9, 7, active);
    await request(app.getHttpServer())
      .patch(url)
      .set('Authorization', '9')
      .expect(404);
    await request(app.getHttpServer())
      .post('/monitors/7/' + action)
      .set('Authorization', '9')
      .expect(404);
  });

  it('returns 404 for another user and scopes the SQL to the authenticated owner', async () => {
    query.mockResolvedValue([]);
    await request(app.getHttpServer())
      .get('/api/v1/monitors/7/analytics?userId=9')
      .set('Authorization', '10')
      .expect(404);
    const [sql, ...params] = query.mock.calls[0];
    expect(sql.join('?')).toContain('WHERE m.id = ? AND m.user_id = ?');
    expect(params.slice(-2)).toEqual([7, 10]);
  });

  it.each([
    ['', '24h', 24, 1],
    ['?range=7d', '7d', 7, 24],
    ['?range=30d', '30d', 30, 24],
  ] as const)(
    'returns empty chart and null metrics for %s',
    async (suffix, range, count, hours) => {
      query.mockResolvedValue([{ bucket: null, ...empty }]);
      const { body } = await request(app.getHttpServer())
        .get('/api/v1/monitors/7/analytics' + suffix)
        .set('Authorization', '9')
        .expect(200);
      expect(body).toMatchObject({
        ...empty,
        uptimePercent: null,
        range,
        bucketSize: hours === 1 ? 'hour' : 'day',
      });
      expect(body.buckets).toHaveLength(count);
      for (const bucket of body.buckets) {
        expect(bucket).toMatchObject({ ...empty, uptimePercent: null });
        expect(Date.parse(bucket.end) - Date.parse(bucket.start)).toBe(
          hours * 3600000,
        );
      }
    },
  );

  it('rejects an invalid range before querying', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/monitors/7/analytics?range=90d')
      .set('Authorization', '9')
      .expect(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('requires login', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/monitors/7/analytics')
      .expect(401);
    expect(query).not.toHaveBeenCalled();
  });

  it('documents the range filter and response in Swagger', () => {
    const { paths } = SwaggerModule.createDocument(app, {
      openapi: '3.0.0',
      info: { title: 'Test', version: '1' },
    });
    const operation = paths['/api/v1/monitors/{id}/analytics'].get;
    expect(operation?.parameters).toContainEqual(
      expect.objectContaining({ name: 'range', in: 'query' }),
    );
    expect(operation?.responses).toHaveProperty('200');
  });
});
