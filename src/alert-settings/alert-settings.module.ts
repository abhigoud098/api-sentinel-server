import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma';
import { AlertSettingsController } from './alert-settings.controller';
import { AlertSettingsService } from './alert-settings.service';

@Module({
  imports: [PrismaModule],
  controllers: [AlertSettingsController],
  providers: [AlertSettingsService],
  exports: [AlertSettingsService],
})
export class AlertSettingsModule {}
