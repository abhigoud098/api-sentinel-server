import { Module } from '@nestjs/common';
import { RedisModule } from '../redis';
import { PrismaModule } from '../prisma';
import { HttpCheckerModule } from '../http-checker';
import { MonitorsModule } from '../monitors';
import { IncidentsModule } from '../incidents/incidents.module';
import { MailModule } from '../mail';
import { ChecksController } from './checks.controller';
import { ChecksService } from './checks.service';

@Module({
  imports: [
    MonitorsModule,
    HttpCheckerModule,
    RedisModule,
    PrismaModule,
    IncidentsModule,
    MailModule,
  ],
  controllers: [ChecksController],
  providers: [ChecksService],
  exports: [ChecksService],
})
export class ChecksModule {}
