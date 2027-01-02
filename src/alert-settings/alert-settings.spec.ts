import { ROLES_KEY, UserType } from '@Common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IncidentStatus } from '../generated/prisma/client';
import { CreateMonitorDto, UpdateMonitorDto } from '../monitors/dto';
import { AlertSettingsController } from './alert-settings.controller';
import {
  AlertSettingsService,
  DEFAULT_ALERT_SETTINGS,
  shouldSendIncidentAlert,
} from './alert-settings.service';
import { UpdateAlertSettingsDto } from './dto/alert-settings.dto';

jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));

describe('AlertSettingsService', () => {
  function setup(existing: unknown = null) {
    const prisma = {
      userAlertSetting: {
        findUnique: jest.fn().mockResolvedValue(existing),
        upsert: jest.fn().mockImplementation(({ create, update }) => ({
          emailEnabled: update.emailEnabled ?? create.emailEnabled,
          notifyOnDown: update.notifyOnDown ?? create.notifyOnDown,
          notifyOnRecovery: update.notifyOnRecovery ?? create.notifyOnRecovery,
        })),
      },
    };
    return { prisma, service: new AlertSettingsService(prisma as never) };
  }

  it('returns all-true defaults when an existing user has no row yet', async () => {
    const { service, prisma } = setup(null);
    await expect(service.get(42)).resolves.toEqual(DEFAULT_ALERT_SETTINGS);
    expect(prisma.userAlertSetting.findUnique).toHaveBeenCalledWith({
      where: { userId: 42 },
      select: {
        emailEnabled: true,
        notifyOnDown: true,
        notifyOnRecovery: true,
      },
    });
  });

  it('returns saved settings for the requesting user', async () => {
    const saved = {
      emailEnabled: true,
      notifyOnDown: false,
      notifyOnRecovery: true,
    };
    const { service } = setup(saved);
    await expect(service.get(7)).resolves.toEqual(saved);
  });

  it('upserts only provided fields scoped to the authenticated user', async () => {
    const { service, prisma } = setup();
    await service.update(7, { notifyOnDown: false });
    expect(prisma.userAlertSetting.upsert).toHaveBeenCalledWith({
      where: { userId: 7 },
      create: {
        userId: 7,
        emailEnabled: true,
        notifyOnDown: false,
        notifyOnRecovery: true,
      },
      update: { notifyOnDown: false },
      select: {
        emailEnabled: true,
        notifyOnDown: true,
        notifyOnRecovery: true,
      },
    });
  });
});

describe('AlertSettingsController', () => {
  it('restricts access to regular users and scopes calls to req.user.id', async () => {
    expect(Reflect.getMetadata(ROLES_KEY, AlertSettingsController)).toEqual([
      UserType.User,
    ]);
    const service = {
      get: jest.fn().mockResolvedValue(DEFAULT_ALERT_SETTINGS),
      update: jest
        .fn()
        .mockResolvedValue({ ...DEFAULT_ALERT_SETTINGS, emailEnabled: false }),
    };
    const controller = new AlertSettingsController(service as never);
    const req = { user: { id: 15, type: UserType.User } } as never;

    await expect(controller.get(req)).resolves.toEqual(DEFAULT_ALERT_SETTINGS);
    expect(service.get).toHaveBeenCalledWith(15);

    await expect(
      controller.update(req, { emailEnabled: false }),
    ).resolves.toMatchObject({ emailEnabled: false });
    expect(service.update).toHaveBeenCalledWith(15, { emailEnabled: false });
  });
});

describe('strict boolean DTO validation', () => {
  const transformOptions = { enableImplicitConversion: true };

  it('accepts omitted and boolean values on UpdateAlertSettingsDto', async () => {
    const dto = plainToInstance(
      UpdateAlertSettingsDto,
      { emailEnabled: false, notifyOnRecovery: true },
      transformOptions,
    );
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.emailEnabled).toBe(false);
    expect(dto.notifyOnDown).toBeUndefined();
    expect(dto.notifyOnRecovery).toBe(true);
  });

  it.each([null, 'false', 'true', 1, 0, {}])(
    'rejects non-boolean %p on alert and monitor DTOs',
    async (bad) => {
      const alertDto = plainToInstance(
        UpdateAlertSettingsDto,
        { emailEnabled: bad, notifyOnDown: bad, notifyOnRecovery: bad },
        transformOptions,
      );
      const alertErrors = await validate(alertDto);
      expect(alertErrors.map((e) => e.property).sort()).toEqual([
        'emailEnabled',
        'notifyOnDown',
        'notifyOnRecovery',
      ]);

      const monitorDto = plainToInstance(
        UpdateMonitorDto,
        { alertsEnabled: bad },
        transformOptions,
      );
      const monitorErrors = await validate(monitorDto);
      expect(monitorErrors.map((e) => e.property)).toEqual(['alertsEnabled']);
    },
  );

  it('accepts boolean alertsEnabled on CreateMonitorDto and UpdateMonitorDto', async () => {
    const createDto = plainToInstance(
      CreateMonitorDto,
      {
        name: 'API',
        url: 'https://example.org',
        alertsEnabled: false,
      },
      transformOptions,
    );
    expect(await validate(createDto)).toHaveLength(0);
    expect(createDto.alertsEnabled).toBe(false);

    const updateDto = plainToInstance(
      UpdateMonitorDto,
      { alertsEnabled: true },
      transformOptions,
    );
    expect(await validate(updateDto)).toHaveLength(0);
    expect(updateDto.alertsEnabled).toBe(true);
  });
});

describe('shouldSendIncidentAlert', () => {
  it.each([
    [false, DEFAULT_ALERT_SETTINGS, IncidentStatus.OPEN, false],
    [false, DEFAULT_ALERT_SETTINGS, IncidentStatus.RESOLVED, false],
    [true, null, IncidentStatus.OPEN, true],
    [true, null, IncidentStatus.RESOLVED, true],
    [
      true,
      { emailEnabled: false, notifyOnDown: true, notifyOnRecovery: true },
      IncidentStatus.OPEN,
      false,
    ],
    [
      true,
      { emailEnabled: false, notifyOnDown: true, notifyOnRecovery: true },
      IncidentStatus.RESOLVED,
      false,
    ],
    [
      true,
      { emailEnabled: true, notifyOnDown: false, notifyOnRecovery: true },
      IncidentStatus.OPEN,
      false,
    ],
    [
      true,
      { emailEnabled: true, notifyOnDown: false, notifyOnRecovery: true },
      IncidentStatus.RESOLVED,
      true,
    ],
    [
      true,
      { emailEnabled: true, notifyOnDown: true, notifyOnRecovery: false },
      IncidentStatus.OPEN,
      true,
    ],
    [
      true,
      { emailEnabled: true, notifyOnDown: true, notifyOnRecovery: false },
      IncidentStatus.RESOLVED,
      false,
    ],
  ])(
    'monitor=%s settings=%j status=%s -> %s',
    (monitorAlertsEnabled, settings, status, expected) => {
      expect(
        shouldSendIncidentAlert(monitorAlertsEnabled, settings, status),
      ).toBe(expected);
    },
  );
});
