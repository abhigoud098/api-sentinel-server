import { Module } from '@nestjs/common';
import { ChecksService } from './checks.service';
import { HttpCheckerService } from './http-checker.service';
import { MonitorsController } from './monitors.controller';
import { MonitorsService } from './monitors.service';
import { UrlGuardService } from './url-guard.service';

@Module({
  controllers: [MonitorsController],
  providers: [
    MonitorsService,
    UrlGuardService,
    HttpCheckerService,
    ChecksService,
  ],
  exports: [
    MonitorsService,
    UrlGuardService,
    HttpCheckerService,
    ChecksService,
  ],
})
export class MonitorsModule {}
