import { OrganizationRepository } from './organization.repository';
import { SyncMarkerRepository } from '@/common/repositories/sync-marker.repository';
import { PrismaService } from '@/common/prisma/prisma.service';

const d = (iso: string) => new Date(iso);

describe('OrganizationRepository.findAll', () => {
  let repository: OrganizationRepository;
  let prisma: {
    organization: { findMany: jest.Mock; count: jest.Mock };
    batch: { groupBy: jest.Mock };
    reading: { groupBy: jest.Mock };
    tank: { findMany: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      organization: { findMany: jest.fn(), count: jest.fn() },
      batch: { groupBy: jest.fn() },
      reading: { groupBy: jest.fn() },
      tank: { findMany: jest.fn() },
    };
    repository = new OrganizationRepository(
      prisma as unknown as PrismaService,
      {} as SyncMarkerRepository,
    );
  });

  it('maps counts and lastReadingAt for each organization', async () => {
    prisma.organization.findMany.mockResolvedValue([
      {
        id: 'org-1',
        name: 'Alpha',
        _count: { users: 4, tanks: 3 },
      },
      {
        id: 'org-2',
        name: 'Beta',
        _count: { users: 1, tanks: 1 },
      },
    ]);
    prisma.batch.groupBy.mockImplementation((args: {
      where: { status?: string };
    }) =>
      Promise.resolve(
        args.where.status === 'active'
          ? [{ organizationId: 'org-1', _count: { _all: 2 } }]
          : [
              { organizationId: 'org-1', _count: { _all: 5 } },
              { organizationId: 'org-2', _count: { _all: 1 } },
            ],
      ),
    );
    prisma.reading.groupBy.mockResolvedValue([
      { tankId: 'tank-1', _count: { _all: 7 }, _max: { recordedAt: d('2026-12-20T10:00:00.000Z') } },
      { tankId: 'tank-2', _count: { _all: 3 }, _max: { recordedAt: d('2026-12-21T08:30:00.000Z') } },
      { tankId: 'tank-3', _count: { _all: 2 }, _max: { recordedAt: d('2026-12-19T09:00:00.000Z') } },
    ]);
    prisma.tank.findMany.mockResolvedValue([
      { id: 'tank-1', organizationId: 'org-1' },
      { id: 'tank-2', organizationId: 'org-1' },
      { id: 'tank-3', organizationId: 'org-2' },
    ]);

    const items = await repository.findAll(0, 20);

    expect(items).toEqual([
      {
        id: 'org-1',
        name: 'Alpha',
        userCount: 4,
        tankCount: 3,
        batchCount: 5,
        activeBatchCount: 2,
        readingCount: 10,
        lastReadingAt: d('2026-12-21T08:30:00.000Z'),
      },
      {
        id: 'org-2',
        name: 'Beta',
        userCount: 1,
        tankCount: 1,
        batchCount: 1,
        activeBatchCount: 0,
        readingCount: 2,
        lastReadingAt: d('2026-12-19T09:00:00.000Z'),
      },
    ]);
    expect(prisma.organization.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 20, orderBy: { name: 'asc' } }),
    );
    const calls = prisma.reading.groupBy.mock.calls as unknown as [
      { by: string[]; where: { deletedAt: Date | null } },
    ][];
    const readingArgs = calls[0][0];
    expect(readingArgs.by).toEqual(['tankId']);
    expect(readingArgs.where.deletedAt).toBeNull();
  });

  it('returns lastReadingAt null and zero reading count when an organization has no readings', async () => {
    prisma.organization.findMany.mockResolvedValue([
      { id: 'org-1', name: 'Alpha', _count: { users: 2, tanks: 1 } },
    ]);
    prisma.batch.groupBy.mockResolvedValue([]);
    prisma.reading.groupBy.mockResolvedValue([]);
    prisma.tank.findMany.mockResolvedValue([{ id: 'tank-1', organizationId: 'org-1' }]);

    const items = await repository.findAll(0, 20);

    expect(items).toEqual([
      {
        id: 'org-1',
        name: 'Alpha',
        userCount: 2,
        tankCount: 1,
        batchCount: 0,
        activeBatchCount: 0,
        readingCount: 0,
        lastReadingAt: null,
      },
    ]);
  });

  it('skips the aggregate queries for an empty page', async () => {
    prisma.organization.findMany.mockResolvedValue([]);

    const items = await repository.findAll(40, 20);

    expect(items).toEqual([]);
    expect(prisma.batch.groupBy).not.toHaveBeenCalled();
    expect(prisma.reading.groupBy).not.toHaveBeenCalled();
    expect(prisma.tank.findMany).not.toHaveBeenCalled();
  });
});
