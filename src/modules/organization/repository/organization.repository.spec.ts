import { OrganizationRepository } from './organization.repository';
import { SyncMarkerRepository } from '@/common/repositories/sync-marker.repository';
import { PrismaService } from '@/common/prisma/prisma.service';

describe('OrganizationRepository.findAll', () => {
  let repository: OrganizationRepository;
  let prisma: {
    organization: { findMany: jest.Mock; count: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      organization: { findMany: jest.fn(), count: jest.fn() },
    };
    repository = new OrganizationRepository(
      prisma as unknown as PrismaService,
      {} as SyncMarkerRepository,
    );
  });

  it('returns organizations with user counts', async () => {
    prisma.organization.findMany.mockResolvedValue([
      {
        id: 'org-1',
        name: 'Alpha',
        _count: { users: 4 },
      },
      {
        id: 'org-2',
        name: 'Beta',
        _count: { users: 1 },
      },
    ]);

    const items = await repository.findAll(0, 20);

    expect(items).toEqual([
      {
        id: 'org-1',
        name: 'Alpha',
        userCount: 4,
      },
      {
        id: 'org-2',
        name: 'Beta',
        userCount: 1,
      },
    ]);
    expect(prisma.organization.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 20, orderBy: { name: 'asc' } }),
    );
  });

  it('returns empty array for empty page', async () => {
    prisma.organization.findMany.mockResolvedValue([]);

    const items = await repository.findAll(40, 20);

    expect(items).toEqual([]);
  });
});
