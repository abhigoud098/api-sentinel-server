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
    const service = new IncidentQueryService({
      incident: { findFirst },
    } as never);
    await expect(service.findOne(7, 19)).rejects.toBeInstanceOf(
      NotFoundException,
    );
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

describe('Incident HTTP routes', () => {
  let app: INestApplication;
  const analyses = {
    request: jest
      .fn()
      .mockResolvedValue({ id: 5, incidentId: 19, status: 'PENDING' }),
  };
  const row = { id: 19, monitorId: 42, status: 'OPEN' };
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
      .useValue({ incident })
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
      .expect(200, { ...row, latestAnalysis: null });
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
