import { HttpCheckerModule } from '../http-checker/http-checker.module';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma';
import { MonitorsController } from './monitors.controller';
import { MonitorsService } from './monitors.service';
import { MonitorAnalyticsService } from './monitor-analytics.service';

@Module({
  imports: [PrismaModule, HttpCheckerModule],
  controllers: [MonitorsController],
  providers: [MonitorsService, MonitorAnalyticsService],
  exports: [MonitorsService],
})
export class MonitorsModule {}
