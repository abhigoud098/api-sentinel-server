import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Response } from 'express';
import { errorBody } from './http-response';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') return;
    const { httpAdapter } = this.httpAdapterHost;
    const response = host.switchToHttp().getResponse<Response>();
    if (httpAdapter.isHeadersSent(response)) {
      httpAdapter.end(response);
      return;
    }

    const httpError =
      exception instanceof HttpException ? exception : undefined;
    const status = httpError?.getStatus() ?? HttpStatus.INTERNAL_SERVER_ERROR;
    const payload = httpError?.getResponse();
    const details =
      typeof payload === 'object' && payload !== null
        ? (payload as Record<string, unknown>)
        : {};
    const message = typeof payload === 'string' ? payload : details.message;
    const publicMessage =
      typeof message === 'string' ||
      (Array.isArray(message) &&
        message.every((item) => typeof item === 'string'))
        ? message
        : undefined;

    // Keep the documented registration and readiness fields only.
    const body = errorBody(response, status, publicMessage);
    if (status === 422 && details.meta)
      Object.assign(body, { meta: details.meta });
    if (
      status === 503 &&
      details.status === 'not_ready' &&
      typeof details.timestamp === 'string'
    ) {
      Object.assign(body, {
        status: details.status,
        timestamp: details.timestamp,
      });
    }
    httpAdapter.reply(response, body, status);
  }
}
