import { STATUS_CODES } from 'node:http';
import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import type { RequestHandler, Response } from 'express';
import type { LoggerService } from './common/providers/logger.service';

export const REQUEST_ID_HEADER = 'X-Request-Id';

export function requestIdFor(response: Response): string {
  const current = response.getHeader(REQUEST_ID_HEADER);
  if (typeof current === 'string') return current;
  const id = randomUUID();
  response.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

function errorCode(status: number) {
  return HttpStatus[status] ?? 'HTTP_' + status;
}

export function requestLogging(
  logger: Pick<LoggerService, 'info' | 'warn' | 'error'>,
): RequestHandler {
  return (req, res, next) => {
    const requestId = requestIdFor(res);
    res.once('finish', () => {
      const statusCode = res.statusCode;
      const level =
        statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
      logger[level]('HTTP request completed', {
        requestId,
        statusCode,
        method: req.method,
        route: req.route?.path,
        ...(statusCode >= 400 && { code: errorCode(statusCode) }),
      });
    });
    next();
  };
}

export function errorBody(
  response: Response,
  statusCode: number,
  message?: string | string[],
) {
  const fallback = STATUS_CODES[statusCode] ?? 'Request failed';
  return {
    statusCode,
    code: errorCode(statusCode),
    message:
      statusCode === 500
        ? 'Internal server error'
        : statusCode >= 500
          ? fallback
          : (message ?? fallback),
    requestId: requestIdFor(response),
  };
}
