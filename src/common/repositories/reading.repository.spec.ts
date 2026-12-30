import { ReadingRepository } from './reading.repository';
import { PrismaService } from '@/common/prisma/prisma.service';
import { SyncMarkerRepository } from './sync-marker.repository';

const d = (iso: string) => new Date(iso);

describe('ReadingRepository.findPageForBatch', () => {
  let repository: ReadingRepository;
  let findMany: jest.Mock;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);
    repository = new ReadingRepository(
      { reading: { findMany } } as unknown as PrismaService,
      {} as SyncMarkerRepository,
    );
  });

  const assignments = [
    {
      tankId: 'tank-1',
      startedAt: d('2026-12-01T00:00:00.000Z'),
      endedAt: d('2026-12-10T00:00:00.000Z'),
    },
    {
      tankId: 'tank-2',
      startedAt: d('2026-12-05T00:00:00.000Z'),
      endedAt: null,
    },
  ];

  function where() {
    return findMany.mock.calls[0][0].where;
  }

  it('builds one bounded OR over the assignments: start inclusive, end exclusive', async () => {
    await repository.findPageForBatch({
      organizationId: 'org-1',
      assignments,
      order: 'desc',
      take: 11,
    });
    const clause = where();
    expect(clause.deletedAt).toBeNull();
    expect(clause.tank).toEqual({ organizationId: 'org-1' });
    // gte startedAt includes the start boundary; lt endedAt excludes the
    // end boundary; an open assignment has no upper bound.
    expect(clause.OR).toEqual([
      {
        tankId: 'tank-1',
        recordedAt: {
          gte: d('2026-12-01T00:00:00.000Z'),
          lt: d('2026-12-10T00:00:00.000Z'),
        },
      },
      {
        tankId: 'tank-2',
        recordedAt: { gte: d('2026-12-05T00:00:00.000Z') },
      },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
        take: 11,
      }),
    );
  });

  it('keeps only live readings of the batch organization', async () => {
    await repository.findPageForBatch({
      organizationId: 'org-1',
      assignments,
      order: 'asc',
      take: 5,
    });
    const clause = where();
    expect(clause.deletedAt).toBeNull();
    expect(clause.tank).toEqual({ organizationId: 'org-1' });
  });

  it('merges from/to and the keyset cursor like the organization list', async () => {
    await repository.findPageForBatch({
      organizationId: 'org-1',
      assignments,
      from: d('2026-12-02T00:00:00.000Z'),
      to: d('2026-12-20T00:00:00.000Z'),
      after: { recordedAt: d('2026-12-08T00:00:00.000Z'), id: 'r-9' },
      order: 'desc',
      take: 3,
    });
    const clause = where();
    expect(clause.recordedAt).toEqual({
      gte: d('2026-12-02T00:00:00.000Z'),
      lt: d('2026-12-20T00:00:00.000Z'),
    });
    expect(clause.AND).toEqual([
      {
        OR: [
          { recordedAt: { lt: d('2026-12-08T00:00:00.000Z') } },
          {
            recordedAt: d('2026-12-08T00:00:00.000Z'),
            id: { lt: 'r-9' },
          },
        ],
      },
    ]);
  });

  it('narrows to tankId, so a tank outside the batch matches nothing', async () => {
    await repository.findPageForBatch({
      organizationId: 'org-1',
      assignments,
      tankId: 'tank-foreign',
      order: 'desc',
      take: 10,
    });
    const clause = where();
    // The tankId filter sits next to an OR that only covers the batch's
    // tanks, so a foreign tank can never match.
    expect(clause.tankId).toBe('tank-foreign');
    expect(clause.OR.map((branch: { tankId: string }) => branch.tankId)).toEqual(
      ['tank-1', 'tank-2'],
    );
  });
});
