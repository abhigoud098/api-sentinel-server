import http from 'node:http';
import https from 'node:https';
import { Injectable } from '@nestjs/common';
import { CheckErrorType } from '../generated/prisma/client';
import {
  BlockedUrlError,
  DnsTimeoutError,
  SafeTarget,
  UrlGuardService,
} from './url-guard.service';

export type MonitorCheckTarget = {
  url: string;
  method: string;
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
};

export type HttpCheckResult = {
  success: boolean;
  statusCode: number | null;
  responseTimeMs: number | null;
  errorType: CheckErrorType | null;
  errorMessage: string | null;
};

const ERROR_MESSAGES = {
  BLOCKED_URL: 'URL is not allowed',
  TIMEOUT: 'Request timed out',
  DNS_ERROR: 'Could not resolve host',
  TLS_ERROR: 'TLS certificate or handshake failed',
  NETWORK_ERROR: 'Could not connect',
} as const;

const TLS_ERROR_CODES = new Set([
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_SSL_WRONG_VERSION_NUMBER',
]);

const DNS_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENODATA']);

@Injectable()
export class HttpCheckerService {
  constructor(private readonly urlGuard: UrlGuardService) {}

  async check(target: MonitorCheckTarget): Promise<HttpCheckResult> {
    const start = Date.now();
    try {
      const safe = await this.urlGuard.resolveSafeTarget(
        target.url,
        target.timeoutMs,
      );
      const signal = AbortSignal.timeout(
        Math.max(0, start + target.timeoutMs - Date.now()),
      );
      const statusCode = await this.sendRequest(safe, target.method, signal);
      if (statusCode === null) {
        return {
          success: false,
          statusCode: null,
          responseTimeMs: Date.now() - start,
          errorType: CheckErrorType.NETWORK_ERROR,
          errorMessage: 'No valid HTTP status received',
        };
      }

      const success =
        statusCode >= target.expectedStatusMin &&
        statusCode <= target.expectedStatusMax;

      return {
        success,
        statusCode,
        responseTimeMs: Date.now() - start,
        errorType: success ? null : CheckErrorType.UNEXPECTED_STATUS,
        errorMessage: success
          ? null
          : `Expected ${target.expectedStatusMin}-${target.expectedStatusMax}, got ${statusCode}`,
      };
    } catch (err) {
      return this.mapError(err, Date.now() - start);
    }
  }

  private sendRequest(
    { url, address, family }: SafeTarget,
    method: string,
    signal: AbortSignal,
  ) {
    const client = url.protocol === 'https:' ? https : http;
    return new Promise<number | null>((resolve, reject) => {
      const req = client.request(
        url,
        {
          method,
          signal,
          agent: false, // fresh connection for every check
          lookup: (_host, options, callback) =>
            options.all
              ? callback(null, [{ address, family }])
              : callback(null, address, family),
        },
        (res) => {
          const code = res.statusCode;
          resolve(
            code !== undefined &&
              Number.isInteger(code) &&
              code >= 100 &&
              code <= 599
              ? code
              : null,
          );
          res.destroy();
        },
      );
      req.on('error', reject);
      req.end();
    });
  }

  private mapError(err: unknown, responseTimeMs: number): HttpCheckResult {
    const code = (err as { code?: string })?.code ?? '';
    const name = err instanceof Error ? err.name : '';

    let errorType: keyof typeof ERROR_MESSAGES = 'NETWORK_ERROR';
    if (err instanceof BlockedUrlError) {
      errorType = 'BLOCKED_URL';
    } else if (
      err instanceof DnsTimeoutError ||
      name === 'TimeoutError' ||
      name === 'AbortError' ||
      code === 'ETIMEDOUT' ||
      code === 'ABORT_ERR'
    ) {
      errorType = 'TIMEOUT';
    } else if (DNS_ERROR_CODES.has(code)) {
      errorType = 'DNS_ERROR';
    } else if (
      TLS_ERROR_CODES.has(code) ||
      code.startsWith('ERR_TLS_') ||
      code.startsWith('ERR_SSL_')
    ) {
      errorType = 'TLS_ERROR';
    }

    return {
      success: false,
      statusCode: null,
      responseTimeMs,
      errorType: CheckErrorType[errorType],
      errorMessage: ERROR_MESSAGES[errorType],
    };
  }
}
