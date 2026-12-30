import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/common/prisma/prisma.service';
import { runInTransaction } from '@/common/prisma/run-in-transaction';
import { SyncMarkerRepository } from './sync-marker.repository';

const EVENT_WITH_AUTHOR = {
  createdBy: { select: { id: true, username: true, name: true } },
} satisfies Prisma.BatchEventInclude;

export type BatchEventWithAuthor = Prisma.BatchEventGetPayload<{
  include: typeof EVENT_WITH_AUTHOR;
}>;

const DERIVED_TYPES = ['stage_change', 'count_update', 'sale'] as const;

@Injectable()
export class BatchEventRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncMarkers: SyncMarkerRepository,
  ) {}

  // Includes soft-deleted events: their ids stay taken (same rule as
  // readings). The service decides whether a deleted row is visible.
  findById(id: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;
    return client.batchEvent.findUnique({
      where: { id },
      include: EVENT_WITH_AUTHOR,
    });
  }

  // Newest first by occurredAt, ties by id; keyset on (occurredAt, id).
  findPageForBatch(params: {
    batchId: string;
    after?: { occurredAt: Date; id: string };
    take: number;
  }) {
    const { batchId, after, take } = params;
    return this.prisma.batchEvent.findMany({
      where: {
        batchId,
        deletedAt: null,
        ...(after
          ? {
              OR: [
                { occurredAt: { lt: after.occurredAt } },
                {
                  occurredAt: after.occurredAt,
                  id: { lt: after.id },
                },
              ],
            }
          : {}),
      },
      include: EVENT_WITH_AUTHOR,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  // The last events of a batch for the detail response, newest first.
  findRecent(batchId: string, take: number) {
    return this.prisma.batchEvent.findMany({
      where: { batchId, deletedAt: null },
      include: EVENT_WITH_AUTHOR,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  // Every live event the derived values need, for a whole page of batches in
  // one query on the [batchId, occurredAt, id] index.
  findDerivedForBatches(batchIds: string[]) {
    if (batchIds.length === 0) return Promise.resolve([]);
    return this.prisma.batchEvent.findMany({
      where: {
        batchId: { in: batchIds },
        deletedAt: null,
        type: { in: [...DERIVED_TYPES] },
      },
      select: {
        id: true,
        batchId: true,
        type: true,
        occurredAt: true,
        createdAt: true,
        payload: true,
      },
    });
  }

  // True when a live event sits before `date`; used by PATCH /batches when
  // startedAt moves. Call inside the write transaction.
  async existsOccurredBefore(
    batchId: string,
    date: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const count = await tx.batchEvent.count({
      where: { batchId, deletedAt: null, occurredAt: { lt: date } },
    });
    return count > 0;
  }

  create(
    data: {
      id: string;
      batchId: string;
      type: string;
      occurredAt: Date;
      payload: Prisma.InputJsonValue;
      createdById: string;
    },
    organizationId: string,
    tx?: Prisma.TransactionClient,
  ) {
    return runInTransaction(this.prisma, tx, async (client) => {
      const event = await client.batchEvent.create({
        data,
        include: EVENT_WITH_AUTHOR,
      });
      await this.syncMarkers.touch(organizationId, 'batches', client);
      return event;
    });
  }

  // False (null) when the event changed since expectedUpdatedAt was read.
  update(
    id: string,
    batchId: string,
    data: { occurredAt?: Date; payload?: Prisma.InputJsonValue },
    expectedUpdatedAt: Date,
    organizationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<BatchEventWithAuthor | null> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const updatedAt = new Date(
        Math.max(Date.now(), expectedUpdatedAt.getTime() + 1),
      );
      const result = await client.batchEvent.updateMany({
        where: { id, batchId, updatedAt: expectedUpdatedAt, deletedAt: null },
        data: { ...data, updatedAt },
      });
      if (result.count === 0) return null;
      await this.syncMarkers.touch(organizationId, 'batches', client);
      return client.batchEvent.findUniqueOrThrow({
        where: { id },
        include: EVENT_WITH_AUTHOR,
      });
    });
  }

  // False (null) when the event was already deleted.
  softDelete(
    id: string,
    batchId: string,
    organizationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const result = await client.batchEvent.updateMany({
        where: { id, batchId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (result.count === 0) return false;
      await this.syncMarkers.touch(organizationId, 'batches', client);
      return true;
    });
  }
}
