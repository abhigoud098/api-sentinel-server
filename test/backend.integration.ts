import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module';
import { configureApiRoutes } from '../src/api-paths';
import { AllExceptionsFilter } from '../src/all-exceptions.filter';
import { PrismaService } from '../src/prisma';
import { ChecksService } from '../src/checks/checks.service';
import { MonitorsScheduler } from '../src/monitors/schedulers/monitors.scheduler';
import { MONITOR_QUEUE } from '../src/monitors/constants/monitor-queue.constants';
import { HttpCheckerService } from '../src/http-checker/http-checker.service';
import { AI_PROVIDER, ANALYSIS_QUEUE } from '../src/incidents/ai/ai.provider';
import { MailService } from '../src/mail/mail.service';
import { MAIL_QUEUE } from '../src/mail/mail.constants';

const ai = { enabled: true, name: 'fake', model: 'test', analyze: jest.fn() };
const check = jest.fn();
const mail = jest.fn();
const bad = {
  success: false,
  statusCode: 503,
  responseTimeMs: 50,
  errorType: 'UNEXPECTED_STATUS',
  errorMessage: 'Unavailable',
};
const good = {
  success: true,
  statusCode: 200,
  responseTimeMs: 20,
  errorType: null,
  errorMessage: null,
};
const password = 'Example-pass9!';
let app: INestApplication;
let db: PrismaService;
let owner: string;
let other: string;
const api = () => request(app.getHttpServer());
const monitors = '/api/v1/monitors';
const incidents = '/api/v1/incidents';
const auth = '/api/v1/auth';

async function register(email: string) {
  await api()
    .post(auth + '/send-code')
    .send({ type: 'register', email })
    .expect(201);
  const otp = await db.otp.findFirstOrThrow({ where: { target: email } });
  await api()
    .post(auth + '/register')
    .send({
      firstname: 'Test',
      lastname: 'User',
      email,
      password,
      country: 'IN',
      emailVerificationCode: otp.code,
    })
    .expect(201);
  const { body } = await api()
    .post(auth + '/login')
    .send({ email, password })
    .expect(200);
  expect(body.accessToken).toEqual(expect.any(String));
  return 'Bearer ' + body.accessToken;
}

beforeAll(async () => {
  if (
    process.env.SENTINEL_INTEGRATION !== 'isolated' ||
    new URL(process.env.DATABASE_URL!).pathname !== '/sentinel_integration'
  )
    throw new Error('Use npm run test:integration');
  const ref = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MonitorsScheduler)
    .useValue({})
    .overrideProvider(HttpCheckerService)
    .useValue({ check })
    .overrideProvider(MailService)
    .useValue({ send: mail })
    .overrideProvider(AI_PROVIDER)
    .useValue(ai)
    .compile();
  app = ref.createNestApplication();
  configureApiRoutes(app);
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidUnknownValues: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter(app.get(HttpAdapterHost)));
  await app.init();
  db = app.get(PrismaService);
  owner = await register('owner@example.org');
  other = await register('other@example.org');
});
afterAll(async () => {
  if (!app) return;
  const clients = await Promise.all(
    [MAIL_QUEUE, MONITOR_QUEUE, ANALYSIS_QUEUE].map(
      (name) => app.get<Queue>(getQueueToken(name)).client,
    ),
  );
  await app.close();
  for (const client of clients) client.disconnect();
});

async function create() {
  const { body } = await api()
    .post(monitors)
    .set('Authorization', owner)
    .send({
      name: 'Orders',
      // Public-format documentation address avoids external DNS. HTTP is mocked.
      url: 'https://192.0.2.1/orders',
      failureThreshold: 2,
    })
    .expect(201);
  return body.id as number;
}

it('rejects bad credentials and unsigned requests and returns only the signed-in profile', async () => {
  await api()
    .post(auth + '/login')
    .send({ email: 'owner@example.org', password: 'wrong' })
    .expect(401);
  await api().get(monitors).expect(401);
  await api().get(monitors).set('Authorization', 'Bearer invalid').expect(401);
  const { body } = await api()
    .get('/api/v1/users/me')
    .set('Authorization', owner)
    .expect(200);
  expect(body.email).toBe('owner@example.org');
  expect(body).not.toHaveProperty('passwordHash');
});

it('isolates monitor CRUD, checks and analytics between two users', async () => {
  const id = await create();
  const path = monitors + '/' + id;
  await api().get(monitors).set('Authorization', other).expect(200, []);
  for (const url of [path, path + '/checks', path + '/analytics'])
    await api().get(url).set('Authorization', other).expect(404);
  for (const action of ['pause', 'resume', 'check'])
    await api()
      .post(path + '/' + action)
      .set('Authorization', other)
      .expect(404);
  await api()
    .patch(path)
    .set('Authorization', other)
    .send({ name: 'Other' })
    .expect(404);
  await api().delete(path).set('Authorization', other).expect(404);
  await api()
    .patch(path)
    .set('Authorization', owner)
    .send({ name: 'Changed' })
    .expect(200);
  const read = await api().get(path).set('Authorization', owner).expect(200);
  expect(read.body.name).toBe('Changed');
  await api().delete(path).set('Authorization', owner).expect(204);
  await api().get(path).set('Authorization', owner).expect(404);
});

it('persists checks, opens one incident at threshold, preserves it on pause and resolves on success', async () => {
  const id = await create();
  const path = monitors + '/' + id;
  const scheduled = () => app.get(ChecksService).runScheduledCheck(id);
  check.mockReset().mockResolvedValue(bad);
  mail.mockClear();
  const manual = await api()
    .post(path + '/check')
    .set('Authorization', owner)
    .expect(201);
  expect(manual.body.check).toMatchObject(bad);
  await api()
    .post(path + '/check')
    .set('Authorization', owner)
    .expect(429);
  expect(await db.incident.count({ where: { monitorId: id } })).toBe(0);
  await scheduled();
  const incident = await db.incident.findFirstOrThrow({
    where: { monitorId: id },
  });
  expect(incident).toMatchObject({ status: 'OPEN', failureCount: 2 });
  await scheduled();
  const detail = incidents + '/' + incident.id;
  await api().get(detail).set('Authorization', other).expect(404);
  await api()
    .get(incidents + '?monitorId=' + id)
    .set('Authorization', other)
    .expect(200, []);
  await api()
    .get(path + '/checks/' + manual.body.check.id)
    .set('Authorization', other)
    .expect(404);
  await api()
    .post(path + '/pause')
    .set('Authorization', owner)
    .expect(200);
  await api()
    .post(path + '/check')
    .set('Authorization', owner)
    .expect(409);
  await scheduled();
  expect(check).toHaveBeenCalledTimes(3);
  expect(
    await db.incident.findMany({ where: { monitorId: id } }),
  ).toMatchObject([{ id: incident.id, status: 'OPEN', failureCount: 3 }]);
  await api()
    .post(path + '/resume')
    .set('Authorization', owner)
    .expect(200);
  check.mockResolvedValue(good);
  await scheduled();
  const history = await api()
    .get(path + '/checks?limit=2&page=1')
    .set('Authorization', owner)
    .expect(200);
  expect(history.body).toHaveLength(2);
  expect(history.body[0]).toMatchObject(good);
  const recovered = await api()
    .get(detail)
    .set('Authorization', owner)
    .expect(200);
  expect(recovered.body).toMatchObject({
    status: 'RESOLVED',
    resolvedByCheckId: history.body[0].id,
    durationSeconds: expect.any(Number),
  });
  expect(
    recovered.body.events.map((event: { type: string }) => event.type),
  ).toEqual(['OPENED', 'CHECK_FAILED', 'CHECK_FAILED', 'RECOVERED']);
  expect(mail.mock.calls.map(([message]) => message.subject)).toEqual([
    'API DOWN',
    'API RECOVERED',
  ]);
});

it('enforces page and limit bounds on all paginated routes', async () => {
  const id = await create();
  for (const path of [monitors, monitors + '/' + id + '/checks', incidents]) {
    for (const query of ['limit=101', 'limit=0', 'page=0', 'page=1.5']) {
      await api()
        .get(path + '?' + query)
        .set('Authorization', owner)
        .expect(400);
    }
    await api()
      .get(path + '?limit=100&page=1')
      .set('Authorization', owner)
      .expect(200);
  }
});

it('processes failed and invalid AI responses through BullMQ without breaking monitoring', async () => {
  const id = await create();
  check.mockResolvedValue(bad);
  const checks = app.get(ChecksService);
  await checks.runScheduledCheck(id);
  await checks.runScheduledCheck(id);
  const incident = await db.incident.findFirstOrThrow({
    where: { monitorId: id },
  });
  const url = incidents + '/' + incident.id + '/analyze';
  await api().post(url).set('Authorization', other).expect(404);
  ai.analyze
    .mockRejectedValueOnce(new Error('private provider details'))
    .mockResolvedValueOnce({ summary: 'invalid' });
  for (let attempt = 0; attempt < 2; attempt++) {
    const { body } = await api()
      .post(url)
      .set('Authorization', owner)
      .expect(202);
    const read = () =>
      db.incidentAnalysis.findUniqueOrThrow({ where: { id: body.id } });
    let row = await read();
    for (let i = 0; i < 100 && row.status === 'PENDING'; i++) {
      await sleep(50);
      row = await read();
    }
    expect(row).toMatchObject({
      status: 'FAILED',
      summary: null,
      errorMessage: 'Analysis failed',
    });
  }
  expect(ai.analyze).toHaveBeenCalledTimes(2);
  check.mockResolvedValue(good);
  await checks.runScheduledCheck(id);
  expect(
    (await db.incident.findUniqueOrThrow({ where: { id: incident.id } }))
      .status,
  ).toBe('RESOLVED');
});

it('rejects registration without a requested OTP and hides internal details', async () => {
  const email = 'missing@example.org';
  const response = await api()
    .post(auth + '/register')
    .send({
      firstname: 'Test',
      lastname: 'User',
      email,
      password,
      country: 'IN',
      emailVerificationCode: '111111',
    });
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(response.text).not.toContain(email);
  expect(response.body).not.toHaveProperty('accessToken');
  expect(await db.user.count({ where: { email } })).toBe(0);
});

it('returns defaults and preserves monitor details on list, detail and partial edits', async () => {
  const id = await create();
  const path = monitors + '/' + id;
  const read = () => api().get(path).set('Authorization', owner).expect(200);
  expect((await read()).body).toMatchObject({
    environment: 'Production',
    type: 'REST API',
    tags: [],
    description: null,
  });
  const details = {
    environment: 'Testing',
    type: 'GraphQL',
    tags: Array(10).fill('x'.repeat(30)),
    description: 'a'.repeat(200),
  };
  await api().patch(path).set('Authorization', owner).send(details).expect(200);
  expect((await read()).body).toMatchObject(details);
  const list = await api()
    .get(monitors)
    .set('Authorization', owner)
    .expect(200);
  expect(list.body).toContainEqual(expect.objectContaining({ id, ...details }));
  const cleared = await api()
    .patch(path)
    .set('Authorization', owner)
    .send({ description: null })
    .expect(200);
  expect(cleared.body).toMatchObject({ ...details, description: null });
  const created = await api()
    .post(monitors)
    .set('Authorization', owner)
    .send({ name: 'Docs', url: 'https://192.0.2.1', ...details })
    .expect(201);
  expect(created.body).toMatchObject(details);
});

it('validates details and blocks unsafe URLs on both create and update', async () => {
  const id = await create();
  const path = monitors + '/' + id;
  for (const invalid of [
    { environment: 'prod' },
    { type: 'RPC' },
    { tags: 'tag' },
    { tags: [42] },
    { tags: Array(11).fill('a') },
    { tags: ['x'.repeat(31)] },
    { description: 'x'.repeat(201) },
    { description: 42 },
    { url: 'http://localhost/path' },
    { url: 'http://127.0.0.1' },
    { url: 'http://10.1.2.3' },
    { url: 'http://169.254.169.254' },
    { url: 'http://[::1]' },
  ]) {
    const post = await api()
      .post(monitors)
      .set('Authorization', owner)
      .send({ name: 'Invalid', url: 'https://192.0.2.1', ...invalid })
      .expect(400);
    const patch = await api()
      .patch(path)
      .set('Authorization', owner)
      .send(invalid)
      .expect(400);
    if (invalid.url)
      for (const response of [post, patch])
        expect(response.body.message).toMatch(/public HTTP/);
  }
  expect((await db.monitor.findUniqueOrThrow({ where: { id } })).url).toBe(
    'https://192.0.2.1/orders',
  );
});
