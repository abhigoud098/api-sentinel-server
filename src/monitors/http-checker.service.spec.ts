import http from 'node:http';
import { AddressInfo } from 'node:net';
import { HttpCheckerService } from './http-checker.service';
import { UrlGuardService } from './url-guard.service';

describe('HttpCheckerService', () => {
  it('handles hostname URLs when Node calls lookup with options.all = true', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });

    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;

    const urlGuard = {
      resolveSafeTarget: jest.fn(async (rawUrl: string) => ({
        url: new URL(rawUrl),
        address: '127.0.0.1',
        family: 4 as const,
      })),
    } as unknown as UrlGuardService;

    const checker = new HttpCheckerService(urlGuard);

    try {
      const result = await checker.check({
        url: `http://check.example.test:${port}/health`,
        method: 'GET',
        timeoutMs: 3000,
        expectedStatusMin: 200,
        expectedStatusMax: 299,
      });

      expect(result.success).toBe(true);
      expect(result.statusCode).toBe(200);
      expect(result.errorType).toBeNull();
      expect(result.errorMessage).toBeNull();
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
