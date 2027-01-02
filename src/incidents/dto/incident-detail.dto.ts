import { ApiProperty } from '@nestjs/swagger';
import {
  AnalysisStatus,
  CheckErrorType,
  Severity,
} from '../../generated/prisma/client';
import { IncidentResponseDto } from './incident-response.dto';

class AnalysisDto {
  @ApiProperty() id: number;
  @ApiProperty({ enum: AnalysisStatus }) status: AnalysisStatus;
  @ApiProperty({ type: String, nullable: true }) summary: string | null;
  @ApiProperty({ enum: Severity, nullable: true }) severity: Severity | null;
  @ApiProperty({ type: [String], nullable: true }) possibleCauses:
    | string[]
    | null;
  @ApiProperty({ type: [String], nullable: true }) investigationSteps:
    | string[]
    | null;
  @ApiProperty({ type: String, nullable: true }) errorMessage: string | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}

export const TIMELINE_CHECK_LIMIT = 50;

export class IncidentEventDto {
  @ApiProperty({ enum: ['OPENED', 'CHECK_FAILED', 'RECOVERED'] })
  type: 'OPENED' | 'CHECK_FAILED' | 'RECOVERED';

  @ApiProperty()
  timestamp: Date;

  @ApiProperty({ required: false, type: Number, nullable: true })
  checkId?: number | null;

  @ApiProperty({ required: false, type: Number, nullable: true })
  statusCode?: number | null;

  @ApiProperty({ required: false, type: Number, nullable: true })
  responseTimeMs?: number | null;

  @ApiProperty({ required: false, enum: CheckErrorType, nullable: true })
  errorType?: CheckErrorType | null;
}

export class IncidentDetailDto extends IncidentResponseDto {
  @ApiProperty({ type: AnalysisDto, nullable: true })
  latestAnalysis: AnalysisDto | null;

  @ApiProperty({
    type: [IncidentEventDto],
    maxItems: TIMELINE_CHECK_LIMIT + 2,
    description:
      'Oldest first, including the latest 50 failed checks during the incident.',
  })
  events: IncidentEventDto[];
}
