import { configureApiRoutes } from '../api-paths';
import { CacheModule } from '@nestjs/cache-manager';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppCacheInterceptor } from '../app-cache.interceptor';
import { PrismaService } from '../prisma';
import { RedisService } from '../redis';
import { HealthModule } from './health.module';
import { HealthService } from './health.service';

describe('GET /health', () => {
  it('serves fresh public responses without external dependencies', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [HealthModule, CacheModule.register({ ttl: 60000 })],
      providers: [{ provide: APP_INTERCEPTOR, useClass: AppCacheInterceptor }],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(RedisService)
      .useValue({})
      .compile();
    const app = moduleRef.createNestApplication();
    configureApiRoutes(app);
    const probe = jest.spyOn(app.get(HealthService), 'getLiveness');
    try {
      await app.init();
      for (let i = 0; i < 2; i++) {
        const response = await request(app.getHttpServer())
          .get('/health')
          .expect(200)
          .expect('Cache-Control', 'no-store');
        expect(response.body).toStrictEqual(probe.mock.results[i].value);
      }
      expect(probe).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
});
