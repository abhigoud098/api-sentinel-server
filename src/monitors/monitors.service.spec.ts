import { ConflictException } from '@nestjs/common';
import { MAX_MONITORS_PER_USER, MonitorsService } from './monitors.service';

jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));

describe('monitor limit per user', () => {
  const dto = { name: 'Example', url: 'https://example.org' };
  function setup(count: number) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 7 }]),
      monitor: {
        count: jest.fn().mockResolvedValue(count),
        create: jest.fn().mockResolvedValue({ id: 25 }),
      },
    };
    const prisma = { $transaction: jest.fn((run) => run(tx)) };
    return {
      service: new MonitorsService(
        prisma as never,
        { resolveSafeTarget: jest.fn().mockResolvedValue({}) } as never,
      ),
      prisma,
      tx,
    };
  }

  it('locks the owner before counting and allows the last available slot', async () => {
    const { service, prisma, tx } = setup(MAX_MONITORS_PER_USER - 1);
    await expect(service.create(7, dto)).resolves.toEqual({ id: 25 });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'ReadCommitted',
    });
    const [sql, owner] = tx.$queryRaw.mock.calls[0];
    expect(sql.join('?')).toContain('FROM "user" WHERE id = ? FOR UPDATE');
    expect(owner).toBe(7);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.monitor.count.mock.invocationCallOrder[0],
    );
    expect(tx.monitor.count).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(tx.monitor.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ ...dto, userId: 7 }),
    });
  });

  it.each([MAX_MONITORS_PER_USER, MAX_MONITORS_PER_USER + 1])(
    'rejects %i existing monitors, including paused ones',
    async (count) => {
      const { service, tx } = setup(count);
      const result = service.create(7, dto);
      await expect(result).rejects.toBeInstanceOf(ConflictException);
      await expect(result).rejects.toMatchObject({
        status: 409,
        message: expect.stringContaining(String(MAX_MONITORS_PER_USER)),
      });
      expect(tx.monitor.count).toHaveBeenCalledWith({ where: { userId: 7 } });
      expect(tx.monitor.create).not.toHaveBeenCalled();
    },
  );

  it('does not count or insert without a matching owner', async () => {
    const { service, tx } = setup(0);
    tx.$queryRaw.mockResolvedValue([]);
    await expect(service.create(7, dto)).rejects.toMatchObject({ status: 404 });
    expect(tx.monitor.count).not.toHaveBeenCalled();
    expect(tx.monitor.create).not.toHaveBeenCalled();
  });

  it('waits for the lock and sees a slot taken by a concurrent request', async () => {
    const { service, tx } = setup(MAX_MONITORS_PER_USER - 1);
    let release!: () => void;
    tx.$queryRaw.mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve([{ id: 7 }]);
      }),
    );
    const waiting = service.create(7, dto);
    expect(tx.monitor.count).not.toHaveBeenCalled();
    await service.create(7, dto);
    tx.monitor.count.mockResolvedValue(MAX_MONITORS_PER_USER);
    release();
    await expect(waiting).rejects.toMatchObject({ status: 409 });
    expect(tx.monitor.create).toHaveBeenCalledTimes(1);
  });
});
