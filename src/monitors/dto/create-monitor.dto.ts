import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  MaxLength,
  IsOptional,
  IsIn,
  IsInt,
  IsString,
  IsUrl,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { StrictOptionalBoolean } from '../../alert-settings/dto/alert-settings.dto';

// Optional means "may be omitted"; null is still rejected
const Optional = () => ValidateIf((_, value) => value !== undefined);

export class CreateMonitorDto {
  @IsString()
  @Length(1, 100)
  name: string;

  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
    require_tld: false,
  })
  url: string;

  @Optional()
  @IsIn(['Production', 'Staging', 'Development', 'Testing'])
  environment?: string;

  @Optional()
  @IsIn(['REST API', 'GraphQL', 'Website', 'Other'])
  type?: string;

  @Optional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string | null;

  @Optional()
  @IsIn(['GET', 'HEAD'])
  method?: string;

  @Optional()
  @IsInt()
  @Min(60)
  @Max(86400)
  intervalSeconds?: number;

  @Optional()
  @IsInt()
  @Min(1000)
  @Max(10000)
  timeoutMs?: number;

  @Optional()
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatusMin?: number;

  @Optional()
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatusMax?: number;

  @Optional()
  @IsInt()
  @Min(1)
  @Max(10)
  failureThreshold?: number;

  @ApiPropertyOptional({ type: Boolean, default: true })
  @StrictOptionalBoolean()
  alertsEnabled?: boolean;
}
