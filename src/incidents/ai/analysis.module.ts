import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../../prisma';
import { QueueModule } from '../../queue';
import { aiConfig } from './ai.config';
import { AI_PROVIDER, ANALYSIS_QUEUE } from './ai.provider';
import { GroqProvider } from './groq.provider';
import { AnalysisController } from './analysis.controller';
import { AnalysisService } from './analysis.service';
import { AnalysisProcessor } from './analysis.processor';

@Module({
  imports: [
    PrismaModule,
    ConfigModule.forFeature(aiConfig),
    QueueModule.registerAsync(ANALYSIS_QUEUE),
  ],
  controllers: [AnalysisController],
  providers: [
    AnalysisService,
    AnalysisProcessor,
    { provide: AI_PROVIDER, useClass: GroqProvider },
  ],
})
export class AnalysisModule {}
