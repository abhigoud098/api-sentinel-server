import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma';
import { RedisService } from '../redis';

const PROBE_TIMEOUT_MS = 1000;

@Injectable()
export class ReadinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getReadiness() {
    const [database, redis] = await Promise.all([
      this.probe(async () => {
        await this.prisma.$queryRaw`SELECT 1`;
        return true;
      }),
      this.probe(async () => {
        const client = this.redis.client;
        return client?.status === 'ready' && (await client.ping()) === 'PONG';
      }),
    ]);

    return {
      status: database && redis ? 'ready' : 'not_ready',
      timestamp: new Date().toISOString(),
      checks: {
        database: database ? 'up' : 'down',
        redis: redis ? 'up' : 'down',
      },
    };
  }

  private async probe(check: () => Promise<boolean>): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), PROBE_TIMEOUT_MS);
    });
    try {
      return await Promise.race([check(), timeout]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
