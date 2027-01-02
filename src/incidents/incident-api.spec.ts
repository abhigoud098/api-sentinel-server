import { configureApiRoutes } from '../api-paths';
import {
  ExecutionContext,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { AccessGuard, JwtAuthGuard, UserType } from '@Common';
import { PrismaService } from '../prisma';
import { IncidentStatus } from '../generated/prisma/client';
import { IncidentQueryService } from './incident-query.service';
import { IncidentsModule } from './incidents.module';
import { AnalysisController } from './ai/analysis.controller';
import { AnalysisService } from './ai/analysis.service';

const fields = {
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
};

describe('IncidentQueryService ownership', () => {
  it('combines filters with the owner and paginates in stable newest-first order', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new IncidentQueryService({
      incident: { findMany },
    } as never);
    await service.findAll(7, {
      page: 3,
      limit: 10,
      status: IncidentStatus.OPEN,
      monitorId: 42,
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { monitor: { userId: 7 }, monitorId: 42, status: 'OPEN' },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      skip: 20,
      take: 10,
      select: fields,
    });
  });

  it('scopes a detail lookup to the owner and hides an inaccessible ID', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const findMany = jest.fn();
    const service = new IncidentQueryService({
      incident: { findFirst },
      monitorCheck: { findMany },
    } as never);
    await expect(service.findOne(7, 19)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findMany).not.toHaveBeenCalled();
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 19, monitor: { userId: 7 } },
      select: {
        ...fields,
        analyses: expect.objectContaining({
          take: 1,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      },
    });
  });
});

describe('Incident timeline', () => {
  const startedAt = new Date('2026-01-01T00:00:00Z');
  const resolvedAt = new Date('2026-01-01T00:03:00Z');
  const incident = {
    id: 19,
    monitorId: 42,
    startedAt,
    resolvedAt,
    resolvedByCheckId: 11,
    analyses: [],
  };
  function setup(row: object, checks: object[]) {
    const findMany = jest.fn().mockResolvedValue(checks);
    const service = new IncidentQueryService({
      incident: { findFirst: jest.fn().mockResolvedValue(row) },
      monitorCheck: { findMany },
    } as never);
    return { findMany, service };
  }

  it('bounds the query by owner, monitor and incident and orders failures before recovery', async () => {
    const details = {
      statusCode: 503,
      responseTimeMs: 42,
      errorType: 'UNEXPECTED_STATUS',
    };
    const { service, findMany } = setup(incident, [
      { id: 10, checkedAt: resolvedAt, ...details },
      { id: 9, checkedAt: startedAt, ...details },
      { id: 8, checkedAt: startedAt, ...details, errorMessage: 'private' },
    ]);
    const { events } = await service.findOne(7, 19);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        monitorId: 42,
        monitor: { userId: 7 },
        success: false,
        checkedAt: { gte: startedAt, lte: resolvedAt },
        OR: [{ checkedAt: { lt: resolvedAt } }, { id: { lt: 11 } }],
      },
      select: {
        id: true,
        checkedAt: true,
        errorType: true,
        responseTimeMs: true,
        statusCode: true,
      },
      orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    expect(events).toEqual([
      { type: 'OPENED', timestamp: startedAt },
      { type: 'CHECK_FAILED', checkId: 8, timestamp: startedAt, ...details },
      { type: 'CHECK_FAILED', checkId: 9, timestamp: startedAt, ...details },
      { type: 'CHECK_FAILED', checkId: 10, timestamp: resolvedAt, ...details },
      { type: 'RECOVERED', checkId: 11, timestamp: resolvedAt },
    ]);
  });

  it('keeps the opening marker and 50 recent failures without a recovery on an open incident', async () => {
    const { service, findMany } = setup(
      { ...incident, resolvedAt: null, resolvedByCheckId: null },
      Array.from({ length: 50 }, (_, i) => ({
        id: 100 - i,
        checkedAt: new Date(startedAt.getTime() + (100 - i) * 1000),
        statusCode: null,
        responseTimeMs: null,
        errorType: 'TIMEOUT',
      })),
    );
    const { events } = await service.findOne(7, 19);
    expect(findMany.mock.calls[0][0].where.checkedAt).toEqual({
      gte: startedAt,
      lte: expect.any(Date),
    });
    expect(events).toHaveLength(51);
    expect(events[0].type).toBe('OPENED');
    expect(events[1].checkId).toBe(51);
    expect(events[50]).toMatchObject({
      type: 'CHECK_FAILED',
      checkId: 100,
      statusCode: null,
    });
  });

  it('preserves recovery even when check history has been deleted', async () => {
    const { service } = setup({ ...incident, resolvedByCheckId: null }, []);
    expect((await service.findOne(7, 19)).events).toEqual([
      { type: 'OPENED', timestamp: startedAt },
      { type: 'RECOVERED', timestamp: resolvedAt, checkId: null },
    ]);
  });
});

describe('Incident HTTP routes', () => {
  let app: INestApplication;
  const analyses = {
    request: jest
      .fn()
      .mockResolvedValue({ id: 5, incidentId: 19, status: 'PENDING' }),
  };
  const row = {
    id: 19,
    monitorId: 42,
    status: 'OPEN',
    startedAt: new Date('2026-01-01T00:00:00Z'),
    resolvedAt: null,
    resolvedByCheckId: null,
  };
  const incident = {
    findFirst: jest.fn(({ where }) =>
      where.monitor.userId === 7 && where.id === 19
        ? { ...row, analyses: [] }
        : null,
    ),
    findMany: jest.fn(({ where }) => (where.monitor.userId === 7 ? [row] : [])),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [IncidentsModule],
      controllers: [AnalysisController],
      providers: [{ provide: AnalysisService, useValue: analyses }],
    })
      .overrideProvider(PrismaService)
      .useValue({
        incident,
        monitorCheck: { findMany: jest.fn().mockResolvedValue([]) },
      })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(ctx: ExecutionContext) {
          const req = ctx.switchToHttp().getRequest();
          if (!req.headers.authorization) throw new UnauthorizedException();
          req.user = {
            id: Number(req.headers.authorization),
            type: UserType.User,
          };
          return true;
        },
      })
      .overrideGuard(AccessGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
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
  afterAll(async () => {
    await app.close();
  });

  it('authenticates analysis requests and uses the session owner', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/incidents/19/analyze')
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/incidents/19/analyze')
      .set('Authorization', '7')
      .send({ userId: 8 })
      .expect(202, { id: 5, incidentId: 19, status: 'PENDING' });
    expect(analyses.request).toHaveBeenCalledWith(7, 19);
    expect(analyses.request).toHaveBeenCalledTimes(1);
  });

  it('returns the owner record and rejects another user even with a spoofed userId', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/incidents/19')
      .set('Authorization', '7')
      .expect(200, {
        ...row,
        startedAt: row.startedAt.toISOString(),
        latestAnalysis: null,
        events: [{ type: 'OPENED', timestamp: row.startedAt.toISOString() }],
      });
    await request(app.getHttpServer())
      .get('/api/v1/incidents/19?userId=7')
      .set('Authorization', '8')
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/incidents?monitorId=42&userId=7')
      .set('Authorization', '8')
      .expect(200, []);
    expect(incident.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { monitor: { userId: 8 }, monitorId: 42 },
        skip: 0,
        take: 20,
        select: fields,
      }),
    );
  });

  it.each(['/api/v1/incidents', '/api/v1/incidents/19'])(
    'requires authentication at %s',
    async (path) => {
      await request(app.getHttpServer()).get(path).expect(401);
    },
  );

  it.each([
    '?limit=101',
    '?page=0',
    '?monitorId=-1',
    '?status=INVALID',
    '/invalid',
  ])('rejects invalid input %s', async (suffix) => {
    await request(app.getHttpServer())
      .get('/api/v1/incidents' + suffix)
      .set('Authorization', '7')
      .expect(400);
  });

  it('documents the filters and ID in Swagger', () => {
    const { paths } = SwaggerModule.createDocument(app, {
      openapi: '3.0.0',
      info: { title: 'Tests', version: '1' },
    });
    expect(paths['/api/v1/incidents'].get?.parameters).toEqual(
      expect.arrayContaining(
        ['page', 'limit', 'monitorId', 'status'].map((name) =>
          expect.objectContaining({ name, in: 'query' }),
        ),
      ),
    );
    expect(paths['/api/v1/incidents/{id}'].get?.parameters).toContainEqual(
      expect.objectContaining({ name: 'id', in: 'path' }),
    );
    expect(
      paths['/api/v1/incidents/{id}/analyze'].post?.responses,
    ).toHaveProperty('202');
  });
});
