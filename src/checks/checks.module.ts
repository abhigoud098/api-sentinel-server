import { Module } from '@nestjs/common';
import { RedisModule } from '../redis';
import { PrismaModule } from '../prisma';
import { HttpCheckerModule } from '../http-checker';
import { MonitorsModule } from '../monitors';
import { ChecksController } from './checks.controller';
import { ChecksService } from './checks.service';

@Module({
  imports: [MonitorsModule, HttpCheckerModule, RedisModule, PrismaModule],
  controllers: [ChecksController],
  providers: [ChecksService],
  exports: [ChecksService],
})
export class ChecksModule {}
