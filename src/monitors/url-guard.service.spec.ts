import { BlockedUrlError, UrlGuardService } from './url-guard.service';

describe('UrlGuardService', () => {
  let service: UrlGuardService;

  beforeEach(() => {
    service = new UrlGuardService();
  });

  describe('isBlockedIp', () => {
    it.each([
      '0.0.0.0',
      '0.1.2.3',
      '10.0.0.1',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '224.0.0.1',
      '::',
      '::1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '::ffff:8.8.8.8',
      '64:ff9b::a9fe:a9fe',
      '2001::1',
      '2001:db8::1',
      '2002::1',
    ])('blocks %s', (ip) => {
      expect(service.isBlockedIp(ip)).toBe(true);
    });

    it.each(['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'])(
      'allows public IP %s',
      (ip) => {
        expect(service.isBlockedIp(ip)).toBe(false);
      },
    );
  });

  describe('resolveSafeTarget', () => {
    it('blocks non-http(s) protocols', async () => {
      await expect(
        service.resolveSafeTarget('file:///etc/passwd', 1000),
      ).rejects.toThrow(BlockedUrlError);
    });

    it('blocks URLs with embedded credentials', async () => {
      await expect(
        service.resolveSafeTarget('https://user:pass@8.8.8.8/', 1000),
      ).rejects.toThrow(BlockedUrlError);
    });

    it('blocks localhost hostname', async () => {
      await expect(
        service.resolveSafeTarget('http://localhost:3000/health', 1000),
      ).rejects.toThrow(BlockedUrlError);
    });

    it('blocks private IPv4 literals', async () => {
      await expect(
        service.resolveSafeTarget('http://127.0.0.1:9001/', 1000),
      ).rejects.toThrow(BlockedUrlError);
    });

    it('allows public IPv4 literals', async () => {
      const target = await service.resolveSafeTarget('https://8.8.8.8/', 1000);
      expect(target.address).toBe('8.8.8.8');
      expect(target.family).toBe(4);
    });
  });
});
