import { promises as dns } from 'node:dns';
import net from 'node:net';
import { Injectable } from '@nestjs/common';

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedUrlError';
  }
}

export class DnsTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DnsTimeoutError';
  }
}

export type SafeTarget = {
  url: URL;
  address: string;
  family: 4 | 6;
};

const blockedV4 = new net.BlockList();
for (const [ip, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedV4.addSubnet(ip, prefix, 'ipv4');
}

const publicV6 = new net.BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

const specialV6 = new net.BlockList();
specialV6.addSubnet('2001::', 32, 'ipv6'); // Teredo
specialV6.addSubnet('2001:db8::', 32, 'ipv6'); // documentation
specialV6.addSubnet('2002::', 16, 'ipv6'); // 6to4

@Injectable()
export class UrlGuardService {
  isBlockedIp(ip: string): boolean {
    const version = net.isIP(ip);
    if (version === 4) return blockedV4.check(ip, 'ipv4');
    if (version === 6) {
      return !publicV6.check(ip, 'ipv6') || specialV6.check(ip, 'ipv6');
    }
    return true;
  }

  async resolveSafeTarget(
    rawUrl: string,
    timeoutMs: number,
  ): Promise<SafeTarget> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new BlockedUrlError('Invalid URL');
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new BlockedUrlError(`Protocol "${url.protocol}" is not allowed`);
    }
    if (url.username || url.password) {
      throw new BlockedUrlError('URL credentials are not allowed');
    }

    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname === ''
    ) {
      throw new BlockedUrlError(`Hostname "${hostname}" is blocked`);
    }

    // Direct IP literal
    const ipVersion = net.isIP(hostname);
    if (ipVersion === 4 || ipVersion === 6) {
      if (this.isBlockedIp(hostname)) {
        throw new BlockedUrlError(`IP address "${hostname}" is blocked`);
      }
      return { url, address: hostname, family: ipVersion };
    }

    // DNS lookup bounded by timeoutMs
    let timer: NodeJS.Timeout | undefined;
    const records = await Promise.race([
      dns.lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new DnsTimeoutError('DNS lookup timed out')),
          Math.max(1, timeoutMs),
        );
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    if (!records.length) {
      throw new Error(`DNS lookup returned no addresses for "${hostname}"`);
    }

    // Check EVERY resolved IP before allowing any connection
    for (const record of records) {
      if (this.isBlockedIp(record.address)) {
        throw new BlockedUrlError(
          `Resolved IP "${record.address}" for "${hostname}" is blocked`,
        );
      }
    }

    const chosen = records[0];
    return {
      url,
      address: chosen.address,
      family: chosen.family === 6 ? 6 : 4,
    };
  }
}
