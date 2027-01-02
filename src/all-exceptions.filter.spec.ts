import {
  BadRequestException,
  Controller,
  Get,
  HttpException,
  INestApplication,
  InternalServerErrorException,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { requestLogging, REQUEST_ID_HEADER } from './http-response';

@Controller()
class TestController {
  @Get('ok')
  ok() {
    return { ok: true };
  }
  @Post('invalid')
  invalid() {
    throw new BadRequestException(['Invalid email', 'Missing name']);
  }
  @Get('limited')
  limited() {
    throw new HttpException('Please wait', 429);
  }
  @Get('registration')
  registration() {
    throw new UnprocessableEntityException({
      message: 'Invalid verification code',
      meta: { email: { retries: 1 } },
    });
  }
  @Get('failure')
  failure() {
    throw new Error('private database message');
  }
  @Get('explicit')
  explicit() {
    throw new InternalServerErrorException({
      message: 'private exception',
      stack: 'private stack',
      requestId: 'forged',
      code: 'private code',
    });
  }
}

describe('HTTP error format', () => {
  let app: INestApplication;
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TestController],
    }).compile();
    app = moduleRef.createNestApplication();
    app.use(requestLogging(logger));
    app.enableCors({ exposedHeaders: [REQUEST_ID_HEADER] });
    app.useGlobalFilters(new AllExceptionsFilter(app.get(HttpAdapterHost)));
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => jest.clearAllMocks());

  it.each(['/failure', '/explicit'])(
    'hides 500 details and correlates body, header and log at %s',
    async (path) => {
      const { headers, body } = await request(app.getHttpServer())
        .get(path + '?token=private')
        .set('X-Request-Id', 'forged')
        .expect(500);
      expect(headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/);
      expect(body).toStrictEqual({
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
        requestId: headers['x-request-id'],
      });
      expect(logger.error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          requestId: body.requestId,
          statusCode: 500,
          code: body.code,
        }),
      );
      expect(JSON.stringify(logger.error.mock.calls)).not.toContain('private');
    },
  );
  it('preserves validation errors and exposes the response header to browsers', async () => {
    const { body, headers } = await request(app.getHttpServer())
      .post('/invalid')
      .set('Origin', 'https://example.org')
      .expect(400);
    expect(headers['access-control-expose-headers']).toContain('X-Request-Id');
    expect(body).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: ['Invalid email', 'Missing name'],
      requestId: headers['x-request-id'],
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ requestId: body.requestId }),
    );
  });
  it('handles invalid JSON before route handlers', async () => {
    const { headers, body } = await request(app.getHttpServer())
      .post('/invalid')
      .type('json')
      .send('{')
      .expect(400);
    expect(body).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: expect.any(String),
      requestId: headers['x-request-id'],
    });
  });
  it('wraps string exceptions and generated 404s', async () => {
    const limited = await request(app.getHttpServer())
      .get('/limited')
      .expect(429);
    expect(limited.body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
      message: 'Please wait',
      requestId: limited.headers['x-request-id'],
    });
    const missing = await request(app.getHttpServer())
      .get('/missing')
      .expect(404);
    expect(missing.body).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: expect.any(String),
      requestId: missing.headers['x-request-id'],
    });
    expect(limited.body.requestId).not.toBe(missing.body.requestId);
  });
  it('preserves verification metadata', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/registration')
      .expect(422);
    expect(body.meta).toEqual({ email: { retries: 1 } });
    expect(body.statusCode).toBe(422);
  });
  it('keeps success bodies unchanged and logs the request ID', async () => {
    const { headers } = await request(app.getHttpServer())
      .get('/ok')
      .expect(200, { ok: true });
    expect(logger.info).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        requestId: headers['x-request-id'],
        statusCode: 200,
      }),
    );
  });
});
