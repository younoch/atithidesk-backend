import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/common/prisma/prisma.service';
import { runInTransaction } from '@/common/prisma/run-in-transaction';
import { SyncMarkerRepository } from '@/common/repositories/sync-marker.repository';

export interface OrganizationListItem {
  id: string;
  name: string;
  userCount: number;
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
      include: { _count: { select: { users: true } } },
    });

    return organizations.map((organization) => ({
      id: organization.id,
      name: organization.name,
      userCount: organization._count.users,
    }));
  }

  count() {
    return this.prisma.organization.count();
  }
}
