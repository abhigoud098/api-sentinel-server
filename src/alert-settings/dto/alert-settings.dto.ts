import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, ValidateIf } from 'class-validator';

// Keep raw values so global enableImplicitConversion does not turn "false" or 1 into true.
export const StrictOptionalBoolean = () => {
  const transform = Transform(({ obj, key }) =>
    obj && typeof obj === 'object' ? obj[key] : undefined,
  );
  const validateIf = ValidateIf((_, value) => value !== undefined);
  const isBoolean = IsBoolean();
  return (target: object, propertyKey: string | symbol) => {
    transform(target, propertyKey);
    validateIf(target, propertyKey);
    isBoolean(target, propertyKey);
  };
};

export class AlertSettingsResponseDto {
  @ApiProperty({ example: true })
  emailEnabled: boolean;

  @ApiProperty({ example: true })
  notifyOnDown: boolean;

  @ApiProperty({ example: true })
  notifyOnRecovery: boolean;
}

export class UpdateAlertSettingsDto {
  @ApiPropertyOptional({ type: Boolean })
  @StrictOptionalBoolean()
  emailEnabled?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @StrictOptionalBoolean()
  notifyOnDown?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @StrictOptionalBoolean()
  notifyOnRecovery?: boolean;
}
