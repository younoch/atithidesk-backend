import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/common/prisma/prisma.service';
import { runInTransaction } from '@/common/prisma/run-in-transaction';
import { SyncMarkerRepository } from '@/common/repositories/sync-marker.repository';

export interface OrganizationListItem {
  id: string;
  name: string;
  userCount: number;
  tankCount: number;
  batchCount: number;
  activeBatchCount: number;
  readingCount: number;
  lastReadingAt: Date | null;
}

@Injectable()
export class OrganizationRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncMarkers: SyncMarkerRepository,
  ) {}

  create(name: string, tx?: Prisma.TransactionClient) {
    return runInTransaction(this.prisma, tx, async (client) => {
      const organization = await client.organization.create({
        data: { name },
      });
      await this.syncMarkers.touch(organization.id, 'organization', client);
      return organization;
    });
  }

  // Serializes concurrent admin transfers of one organization.
  async lockById(id: string, tx: Prisma.TransactionClient) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Organization" WHERE id = ${id} FOR UPDATE
    `;
    return rows.length > 0;
  }

  async findAll(skip: number, take: number): Promise<OrganizationListItem[]> {
    const organizations = await this.prisma.organization.findMany({
      skip,
      take,
      orderBy: { name: 'asc' },
      include: { _count: { select: { users: true, tanks: true } } },
    });
    const ids = organizations.map((organization) => organization.id);
    if (ids.length === 0) {
      return [];
    }

    const [batchGroups, activeBatchGroups, readingGroups, tanks] =
      await Promise.all([
        this.prisma.batch.groupBy({
          by: ['organizationId'],
          where: { organizationId: { in: ids } },
          _count: { _all: true },
        }),
        this.prisma.batch.groupBy({
          by: ['organizationId'],
          where: { organizationId: { in: ids }, status: 'active' },
          _count: { _all: true },
        }),
        // Readings reach the organization through their tank; one groupBy for
        // the whole page, soft-deleted rows excluded like the readings list.
        this.prisma.reading.groupBy({
          by: ['tankId'],
          where: {
            deletedAt: null,
            tank: { organizationId: { in: ids } },
          },
          _count: { _all: true },
          _max: { recordedAt: true },
        }),
        this.prisma.tank.findMany({
          where: { organizationId: { in: ids } },
          select: { id: true, organizationId: true },
        }),
      ]);

    const stats = new Map<
      string,
      {
        batchCount: number;
        activeBatchCount: number;
        readingCount: number;
        lastReadingAt: Date | null;
      }
    >();
    const statFor = (organizationId: string) => {
      let stat = stats.get(organizationId);
      if (!stat) {
        stat = {
          batchCount: 0,
          activeBatchCount: 0,
          readingCount: 0,
          lastReadingAt: null,
        };
        stats.set(organizationId, stat);
      }
      return stat;
    };
    for (const group of batchGroups) {
      statFor(group.organizationId).batchCount = group._count._all;
    }
    for (const group of activeBatchGroups) {
      statFor(group.organizationId).activeBatchCount = group._count._all;
    }
    const tankOrganization = new Map(
      tanks.map((tank) => [tank.id, tank.organizationId]),
    );
    for (const group of readingGroups) {
      const organizationId = tankOrganization.get(group.tankId);
      if (!organizationId) {
        continue;
      }
      const stat = statFor(organizationId);
      stat.readingCount += group._count._all;
      const latest = group._max.recordedAt;
      if (latest && (!stat.lastReadingAt || latest > stat.lastReadingAt)) {
        stat.lastReadingAt = latest;
      }
    }

    return organizations.map((organization) => {
      const stat = stats.get(organization.id);
      return {
        id: organization.id,
        name: organization.name,
        userCount: organization._count.users,
        tankCount: organization._count.tanks,
        batchCount: stat?.batchCount ?? 0,
        activeBatchCount: stat?.activeBatchCount ?? 0,
        readingCount: stat?.readingCount ?? 0,
        lastReadingAt: stat?.lastReadingAt ?? null,
      };
    });
  }

  count() {
    return this.prisma.organization.count();
  }
}
