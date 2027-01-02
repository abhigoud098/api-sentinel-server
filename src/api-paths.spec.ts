import { ExecutionContext } from '@nestjs/common';
import { Response } from 'express';
import { AppCacheInterceptor } from './app-cache.interceptor';
import { BrowserSessions } from './auth/browser-sessions.service';
import { GoogleStrategy } from './auth/strategies/google.strategy';
import * as session from './common/browser-session';

describe('API v1 integrations', () => {
  afterEach(() => jest.restoreAllMocks());

  it('bypasses the response cache for public auth redirects', () => {
    const request = { url: '/api/v1/auth/google?code=example' };
    const ctx = {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    expect(AppCacheInterceptor.prototype.trackBy(ctx)).toBeUndefined();
  });

  it('uses the versioned Google callback with a trailing slash on the server origin', () => {
    const strategy = new GoogleStrategy(
      { serverUrl: 'https://api.example.org/' } as never,
      {
        oauth: { clientId: 'test', secret: 'test', scope: ['email'] },
      } as never,
      {} as never,
    );
    expect(strategy).toHaveProperty(
      '_callbackURL',
      'https://api.example.org/api/v1/auth/google/callback',
    );
  });

  it('sets and clears cookies at the same API and refresh paths', async () => {
    jest.spyOn(session, 'browserRequest').mockReturnValue(true);
    const sessions = new BrowserSessions(
      { client: { set: jest.fn() } } as never,
      {
        verifyAsync: jest.fn().mockResolvedValue({ sub: 7, type: 'user' }),
        signAsync: jest.fn().mockResolvedValue('test'),
      } as never,
    );
    const res = {
      req: { cookies: {} },
      set: jest.fn(),
      cookie: jest.fn(),
      clearCookie: jest.fn(),
    };
    await sessions.start(res as unknown as Response, 'test');
    await sessions.end(res as unknown as Response);
    for (const [key, path] of [
      ['session', '/api/v1'],
      ['authToken', '/api/v1'],
      ['refreshToken', '/api/v1/auth'],
    ]) {
      expect(res.cookie).toHaveBeenCalledWith(
        key,
        expect.any(String),
        expect.objectContaining({ path, httpOnly: true }),
      );
      expect(res.clearCookie).toHaveBeenCalledWith(
        key,
        expect.objectContaining({ path }),
      );
    }
  });
});
