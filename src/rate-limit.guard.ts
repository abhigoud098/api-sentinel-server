import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RedisService } from './redis/redis.service';

export const StrictRateLimit = Reflector.createDecorator<void>();
const WINDOW_SECONDS = 60;
const GENERAL_LIMIT = 120;
const AUTH_LIMIT = 5;

// Expire the counter atomically so a worker exit cannot leave a permanent ban.
const COUNT_REQUEST = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  if count > tonumber(ARGV[2]) then return redis.call('TTL', KEYS[1]) end
  return -1
`;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private probeWindow = 0;
  private readonly probes = new Map<string, number>();

  constructor(
    private readonly redis: RedisService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    if (context.getType() !== 'http') return true;
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const ip = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const handler = context.getHandler();
    const strict = this.reflector.get(StrictRateLimit, handler) !== undefined;
    let retryAfter: number;

    // Liveness and readiness must still respond during a Redis outage.
    if (request.route.path === '/health' || request.route.path === '/ready') {
      retryAfter = this.countProbe(ip);
    } else {
      if (this.redis.client.status !== 'ready')
        throw new ServiceUnavailableException();
      const scope = strict ? `auth:${handler.name}` : 'api';
      try {
        retryAfter = Number(
          await this.redis.client.eval(
            COUNT_REQUEST,
            1,
            `rate:${scope}:${ip}`,
            WINDOW_SECONDS,
            strict ? AUTH_LIMIT : GENERAL_LIMIT,
          ),
        );
      } catch {
        throw new ServiceUnavailableException();
      }
    }

    if (retryAfter >= 0) {
      http
        .getResponse<Response>()
        .setHeader('Retry-After', Math.max(1, retryAfter));
      throw new HttpException(
        'Too many requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  private countProbe(ip: string) {
    const now = Math.floor(Date.now() / 1000);
    if (now >= this.probeWindow) {
      this.probes.clear();
      this.probeWindow = now + WINDOW_SECONDS;
    }
    const count = (this.probes.get(ip) ?? 0) + 1;
    this.probes.set(ip, count);
    return count > GENERAL_LIMIT ? this.probeWindow - now : -1;
  }
}
