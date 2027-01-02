import { ApiProperty } from '@nestjs/swagger';
import { CheckErrorType, IncidentStatus } from '../../generated/prisma/client';

export class IncidentResponseDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  monitorId: number;

  @ApiProperty({ enum: IncidentStatus })
  status: IncidentStatus;

  @ApiProperty()
  startedAt: Date;

  @ApiProperty({ type: Date, nullable: true })
  resolvedAt: Date | null;

  @ApiProperty({ type: Number, nullable: true })
  resolvedByCheckId: number | null;

  @ApiProperty({ type: Number, nullable: true })
  durationSeconds: number | null;

  @ApiProperty()
  failureCount: number;

  @ApiProperty({ enum: CheckErrorType, nullable: true })
  lastErrorType: CheckErrorType | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
