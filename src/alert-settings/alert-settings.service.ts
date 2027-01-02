import { Injectable } from '@nestjs/common';
import { IncidentStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  AlertSettingsResponseDto,
  UpdateAlertSettingsDto,
} from './dto/alert-settings.dto';

export type AlertSettingsFlags = {
  emailEnabled: boolean;
  notifyOnDown: boolean;
  notifyOnRecovery: boolean;
};

export const DEFAULT_ALERT_SETTINGS: Readonly<AlertSettingsFlags> = {
  emailEnabled: true,
  notifyOnDown: true,
  notifyOnRecovery: true,
};

export function shouldSendIncidentAlert(
  monitorAlertsEnabled: boolean,
  settings: AlertSettingsFlags | null | undefined,
  status: IncidentStatus,
): boolean {
  if (!monitorAlertsEnabled) return false;
  const effective = settings ?? DEFAULT_ALERT_SETTINGS;
  if (!effective.emailEnabled) return false;
  if (status === IncidentStatus.RESOLVED) return effective.notifyOnRecovery;
  return effective.notifyOnDown;
}

const SETTINGS_SELECT = {
  emailEnabled: true,
  notifyOnDown: true,
  notifyOnRecovery: true,
} as const;

@Injectable()
export class AlertSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: number): Promise<AlertSettingsResponseDto> {
    const row = await this.prisma.userAlertSetting.findUnique({
      where: { userId },
      select: SETTINGS_SELECT,
    });
    return row ?? { ...DEFAULT_ALERT_SETTINGS };
  }

  async update(
    userId: number,
    dto: UpdateAlertSettingsDto,
  ): Promise<AlertSettingsResponseDto> {
    return this.prisma.userAlertSetting.upsert({
      where: { userId },
      create: {
        userId,
        emailEnabled: dto.emailEnabled ?? DEFAULT_ALERT_SETTINGS.emailEnabled,
        notifyOnDown: dto.notifyOnDown ?? DEFAULT_ALERT_SETTINGS.notifyOnDown,
        notifyOnRecovery:
          dto.notifyOnRecovery ?? DEFAULT_ALERT_SETTINGS.notifyOnRecovery,
      },
      update: {
        ...(dto.emailEnabled !== undefined && {
          emailEnabled: dto.emailEnabled,
        }),
        ...(dto.notifyOnDown !== undefined && {
          notifyOnDown: dto.notifyOnDown,
        }),
        ...(dto.notifyOnRecovery !== undefined && {
          notifyOnRecovery: dto.notifyOnRecovery,
        }),
      },
      select: SETTINGS_SELECT,
    });
  }
}
