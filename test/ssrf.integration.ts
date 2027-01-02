import http from 'node:http';
import { promises as dns } from 'node:dns';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { HttpCheckerService } from '../src/http-checker/http-checker.service';
import { UrlGuardService } from '../src/http-checker/url-guard.service';

const guard = new UrlGuardService();
const checker = new HttpCheckerService(guard);
const check = (url: string) =>
  checker.check({
    url,
    method: 'GET',
    timeoutMs: 2000,
    expectedStatusMin: 200,
    expectedStatusMax: 299,
  });
afterEach(() => {
  jest.restoreAllMocks();
});

it.each([
  '127.0.0.1',
  '10.0.0.1',
  '169.254.169.254',
  '[::1]',
  '[fd00:ec2::254]',
  '[fe80::1]',
  'mixed.example.org',
])('blocks %s before HTTP dispatch', async (host) => {
  jest.spyOn(dns, 'lookup').mockResolvedValue([
    { address: '192.0.2.1', family: 4 },
    { address: '10.0.0.1', family: 4 },
  ] as never);
  const send = jest.spyOn(http, 'request').mockImplementation(() => {
    throw new Error('unexpected request');
  });
  expect(await check('http://' + host + '/')).toMatchObject({
    success: false,
    errorType: 'BLOCKED_URL',
  });
  expect(send).not.toHaveBeenCalled();
});

it('returns a 302 without following the redirect', async () => {
  const paths: string[] = [];
  const server = http.createServer((req, res) => {
    paths.push(req.url!);
    if (req.url === '/') res.writeHead(302, { Location: '/target' });
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const resolve = jest
      .spyOn(guard, 'resolveSafeTarget')
      .mockResolvedValueOnce({
        url: new URL(url),
        address: '127.0.0.1',
        family: 4,
      });
    expect(await check(url)).toMatchObject({
      success: false,
      statusCode: 302,
      errorType: 'UNEXPECTED_STATUS',
    });
    expect(paths).toEqual(['/']);
    expect(resolve).toHaveBeenCalledTimes(1);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});
