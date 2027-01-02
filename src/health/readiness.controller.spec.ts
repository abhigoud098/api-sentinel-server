import { configureApiRoutes } from '../api-paths';
import { CacheModule } from '@nestjs/cache-manager';
import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR, HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AllExceptionsFilter } from '../all-exceptions.filter';
import { AppCacheInterceptor } from '../app-cache.interceptor';
import { PrismaService } from '../prisma';
import { RedisService } from '../redis';
import { HealthModule } from './health.module';
import { ReadinessService } from './readiness.service';

describe('GET /ready', () => {
  let app: INestApplication;
  const query = jest.fn();
  const client = { status: 'ready', ping: jest.fn() };
  const failure = new Error('sensitive dependency details');

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [HealthModule, CacheModule.register({ ttl: 60000 })],
      providers: [{ provide: APP_INTERCEPTOR, useClass: AppCacheInterceptor }],
    })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: query })
      .overrideProvider(RedisService)
      .useValue({ client })
      .compile();
    app = moduleRef.createNestApplication();
    configureApiRoutes(app);
    app.useGlobalFilters(new AllExceptionsFilter(app.get(HttpAdapterHost)));
    await app.init();
  });

  beforeEach(() => {
    query.mockReset().mockResolvedValue([1]);
    client.status = 'ready';
    client.ping.mockReset().mockResolvedValue('PONG');
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(['/api/v1/health', '/api/v1/ready'])(
    'keeps probes outside the API prefix (%s)',
    async (path) => {
      await request(app.getHttpServer()).get(path).expect(404);
    },
  );

  async function expectReady(ready: boolean) {
    const { body, headers } = await request(app.getHttpServer())
      .get('/ready')
      .expect(ready ? 200 : 503)
      .expect('Cache-Control', 'no-store');
    expect(body).toStrictEqual({
      ...(!ready && {
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Service Unavailable',
        requestId: headers['x-request-id'],
      }),
      status: ready ? 'ready' : 'not_ready',
      timestamp: new Date(body.timestamp).toISOString(),
    });
  }

  it.each([
    [true, true],
    [false, true],
    [true, false],
    [false, false],
  ])('database up %s, Redis up %s', async (database, redis) => {
    if (!database) query.mockRejectedValue(failure);
    if (!redis) client.ping.mockRejectedValue(failure);
    await expectReady(database && redis);
    expect(query).toHaveBeenCalledWith(['SELECT 1']);
    expect(client.ping).toHaveBeenCalledTimes(1);
  });

  it.each(['database', 'redis'])('bounds the %s timeout', async (name) => {
    const dependency = name === 'database' ? query : client.ping;
    dependency.mockReturnValue(new Promise(() => {}));
    await expectReady(false);
  });

  it('keeps timeout diagnostics internal and handles late rejections', async () => {
    jest.useFakeTimers();
    try {
      let rejectQuery!: (error: Error) => void;
      query.mockReturnValue(new Promise((_, reject) => (rejectQuery = reject)));
      const result = app.get(ReadinessService).getReadiness();
      expect(client.ping).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1000);
      expect((await result).checks).toEqual({ database: 'down', redis: 'up' });
      rejectQuery(failure);
    } finally {
      jest.useRealTimers();
    }
  });

  it('skips disconnected Redis and never caches transitions', async () => {
    await expectReady(true);
    client.status = 'reconnecting';
    await expectReady(false);
    client.status = 'ready';
    await expectReady(true);
    expect(client.ping).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('rejects unexpected ping replies', async () => {
    client.ping.mockResolvedValue('unexpected');
    await expectReady(false);
  });

  it('sanitizes synchronous errors and keeps liveness independent', async () => {
    query.mockImplementation(() => {
      throw failure;
    });
    client.ping.mockRejectedValue(failure);
    await expectReady(false);
    const { body } = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(body.status).toBe('ok');
    expect(query).toHaveBeenCalledTimes(1);
    expect(client.ping).toHaveBeenCalledTimes(1);
  });
});
