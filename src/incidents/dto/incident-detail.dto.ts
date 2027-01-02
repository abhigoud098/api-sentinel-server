import { ApiProperty } from '@nestjs/swagger';
import { AnalysisStatus, Severity } from '../../generated/prisma/client';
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

export class IncidentDetailDto extends IncidentResponseDto {
  @ApiProperty({ type: AnalysisDto, nullable: true })
  latestAnalysis: AnalysisDto | null;
}
