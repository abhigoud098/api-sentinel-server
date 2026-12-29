import { Module } from '@nestjs/common';
import { HttpCheckerService } from './http-checker.service';
import { UrlGuardService } from './url-guard.service';

@Module({
  providers: [UrlGuardService, HttpCheckerService],
  exports: [UrlGuardService, HttpCheckerService],
})
export class HttpCheckerModule {}
