import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma';
import { IncidentQueryService } from './incident-query.service';
import { IncidentsController } from './incidents.controller';
import { IncidentsService } from './incidents.service';

@Module({
  imports: [PrismaModule],
  controllers: [IncidentsController],
  providers: [IncidentsService, IncidentQueryService],
  exports: [IncidentsService],
})
export class IncidentsModule {}
