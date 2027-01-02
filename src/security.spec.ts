import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { SendCodeRequestType } from './auth/dto';
import { OtpTransport } from './generated/prisma/client';
import { PrismaService } from './prisma/prisma.service';
import { RateLimitGuard } from './rate-limit.guard';

describe('auth errors', () => {
  it('returns 400 when neither password recovery contact is supplied', async () => {
    const result = AuthController.prototype.forgotPassword({});
    await expect(result).rejects.toBeInstanceOf(BadRequestException);
    await expect(result).rejects.toMatchObject({ status: 400 });
  });

  it('returns 409 for a registration code sent to an existing email', async () => {
    const service = new AuthService(
      {} as never,
      { isEmailExist: jest.fn().mockResolvedValue(true) } as never,
      {} as never,
    );
    const result = service.sendCode(
      'existing@example.org',
      OtpTransport.Email,
      SendCodeRequestType.Register,
    );
    await expect(result).rejects.toBeInstanceOf(ConflictException);
    await expect(result).rejects.toMatchObject({
      status: 409,
      message: 'Email already in use',
    });
  });
});

describe('rate limiting', () => {
  function setup(handler: object, path = '/api/v1/auth/login') {
    const client = { status: 'ready', eval: jest.fn().mockResolvedValue(-1) };
    const guard = new RateLimitGuard({ client } as never, new Reflector());
    const setHeader = jest.fn();
    const request = {
      ip: '192.0.2.5',
      headers: { 'x-forwarded-for': 'ignored' },
      route: { path },
    };
    const context = {
      getType: () => 'http',
      getHandler: () => handler,
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;
    return { client, setHeader, run: () => guard.canActivate(context) };
  }

  it.each(['login', 'register', 'sendCode', 'forgotPassword'] as const)(
    'limits %s independently by IP',
    async (name) => {
      const { client, setHeader, run } = setup(AuthController.prototype[name]);
      await expect(run()).resolves.toBe(true);
      expect(client.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'rate:auth:' + name + ':192.0.2.5',
        60,
        5,
      );
      client.eval.mockResolvedValue(17);
      await expect(run()).rejects.toMatchObject({ status: 429 });
      expect(setHeader).toHaveBeenCalledWith('Retry-After', 17);
    },
  );

  it('shares a general limit across other routes and hides Redis errors', async () => {
    const { client, run } = setup(
      AuthController.prototype.resetPassword,
      '/api/v1/auth/reset-password',
    );
    await run();
    expect(client.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'rate:api:192.0.2.5',
      60,
      120,
    );
    client.eval.mockRejectedValue(new Error('private'));
    await expect(run()).rejects.toMatchObject({ status: 503 });
  });

  it.each(['/health', '/ready'])(
    'limits %s without depending on Redis and resets after one minute',
    async (path) => {
      const { client, run } = setup(() => {}, path);
      client.status = 'end';
      jest.useFakeTimers();
      try {
        for (let i = 0; i < 120; i++) await run();
        await expect(run()).rejects.toMatchObject({ status: 429 });
        jest.advanceTimersByTime(60000);
        await expect(run()).resolves.toBe(true);
        expect(client.eval).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    },
  );
});

it('logs only timing for slow Prisma queries', async () => {
  const warn = jest.fn();
  const on = jest.fn();
  await PrismaService.prototype.onModuleInit.call({
    logger: { warn },
    $on: on,
    $connect: jest.fn(),
  });
  const query = on.mock.calls.find(([event]) => event === 'query')[1];
  query({ duration: 1000, params: 'private' });
  expect(warn).not.toHaveBeenCalled();
  query({
    duration: 1001,
    params: 'email password token',
    query: 'private SQL',
  });
  expect(warn.mock.calls).toEqual([
    [{ message: 'Query took 1001ms duration', durationMs: 1001 }],
  ]);
});
