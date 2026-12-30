import { Injectable } from '@nestjs/common';
import { Prisma, BatchStatus } from '@prisma/client';
import { PrismaService } from '@/common/prisma/prisma.service';
import { runInTransaction } from '@/common/prisma/run-in-transaction';
import { SyncMarkerRepository } from './sync-marker.repository';

const BATCH_INCLUDE = {
  createdBy: { select: { id: true, username: true, name: true } },
  assignments: {
    select: {
      id: true,
      tankId: true,
      startedAt: true,
      endedAt: true,
      updatedAt: true,
    },
    orderBy: { startedAt: 'asc' },
  },
} satisfies Prisma.BatchInclude;

export type BatchWithRelations = Prisma.BatchGetPayload<{
  include: typeof BATCH_INCLUDE;
}>;

export interface BatchPageWhere {
  organizationId: string;
  status?: BatchStatus;
  tankId?: string;
  from?: Date;
  to?: Date;
}

function pageWhere(params: BatchPageWhere): Prisma.BatchWhereInput {
  const { organizationId, status, tankId, from, to } = params;
  return {
    organizationId,
    ...(status ? { status } : {}),
    ...(tankId ? { assignments: { some: { tankId } } } : {}),
    ...(from || to
      ? {
          startedAt: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lt: to } : {}),
          },
        }
      : {}),
  };
}

@Injectable()
export class BatchRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly syncMarkers: SyncMarkerRepository,
  ) {}

  findPage(params: BatchPageWhere & { skip: number; take: number }) {
    const { skip, take, ...where } = params;
    return this.prisma.batch.findMany({
      where: pageWhere(where),
      include: BATCH_INCLUDE,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  count(params: BatchPageWhere) {
    return this.prisma.batch.count({ where: pageWhere(params) });
  }

  findById(id: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;
    return client.batch.findUnique({
      where: { id },
      include: BATCH_INCLUDE,
    });
  }

  findByCodeIgnoringCase(
    organizationId: string,
    code: string,
    excludeId?: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    return client.batch.findFirst({
      where: {
        organizationId,
        code: { equals: code, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
  }

  // Serializes batch writes of one organization (code generation, overlap
  // checks). Every batch write transaction takes this lock first.
  async lockOrganization(
    organizationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Organization" WHERE id = ${organizationId} FOR UPDATE
    `;
    return rows.length > 0;
  }

  // B-001, B-002… per organization; call inside the organization lock.
  async nextCode(
    organizationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const rows = await tx.batch.findMany({
      where: { organizationId },
      select: { code: true },
    });
    let max = 0;
    for (const { code } of rows) {
      const match = /^B-(\d+)$/i.exec(code);
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `B-${String(max + 1).padStart(3, '0')}`;
  }

  // Tank ids whose existing assignments overlap the half-open interval
  // [startedAt, endedAt); a null endedAt is open-ended. Call inside a
  // transaction after the organization lock, which serializes every batch
  // write of the organization these tanks belong to.
  async findOccupiedTankIds(
    tankIds: string[],
    startedAt: Date,
    endedAt: Date | null,
    tx: Prisma.TransactionClient,
    excludeAssignmentId?: string,
  ): Promise<string[]> {
    const rows = await tx.batchTank.findMany({
      where: {
        tankId: { in: tankIds },
        ...(excludeAssignmentId ? { id: { not: excludeAssignmentId } } : {}),
      },
      select: { tankId: true, startedAt: true, endedAt: true },
    });
    const newEnd = endedAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const newStart = startedAt.getTime();
    const occupied = new Set<string>();
    for (const row of rows) {
      const rowEnd = row.endedAt?.getTime() ?? Number.POSITIVE_INFINITY;
      if (row.startedAt.getTime() < newEnd && newStart < rowEnd) {
        occupied.add(row.tankId);
      }
    }
    return [...occupied];
  }

  create(
    data: {
      organizationId: string;
      code: string;
      source: string;
      startedAt: Date;
      initialCount: number;
      initialStage: string;
      createdById: string;
      tankIds: string[];
    },
    tx: Prisma.TransactionClient,
  ) {
    return runInTransaction(this.prisma, tx, async (client) => {
      const batch = await client.batch.create({
        data: {
          organizationId: data.organizationId,
          code: data.code,
          source: data.source,
          startedAt: data.startedAt,
          initialCount: data.initialCount,
          initialStage: data.initialStage,
          createdById: data.createdById,
        },
      });
      await client.batchTank.createMany({
        data: data.tankIds.map((tankId) => ({
          batchId: batch.id,
          tankId,
          startedAt: data.startedAt,
        })),
      });
      await this.syncMarkers.touch(data.organizationId, 'batches', client);
      return batch;
    });
  }

  // False when the batch changed since expectedUpdatedAt was read.
  update(
    id: string,
    data: {
      code?: string;
      source?: string;
      startedAt?: Date;
      initialCount?: number;
      initialStage?: string;
    },
    expectedUpdatedAt: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const updatedAt = new Date(
        Math.max(Date.now(), expectedUpdatedAt.getTime() + 1),
      );
      const result = await client.batch.updateMany({
        where: { id, updatedAt: expectedUpdatedAt },
        data: { ...data, updatedAt },
      });
      if (result.count === 0) return false;
      const batch = await client.batch.findUniqueOrThrow({
        where: { id },
        select: { organizationId: true },
      });
      await this.syncMarkers.touch(batch.organizationId, 'batches', client);
      return true;
    });
  }

  // False when the batch is no longer active (lost race).
  close(
    id: string,
    data: { status: BatchStatus; closedAt: Date; closeNote: string | null },
    previousUpdatedAt: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const updatedAt = new Date(
        Math.max(Date.now(), previousUpdatedAt.getTime() + 1),
      );
      const result = await client.batch.updateMany({
        where: { id, status: 'active' },
        data: { ...data, updatedAt },
      });
      if (result.count === 0) return false;
      await client.batchTank.updateMany({
        where: { batchId: id, endedAt: null },
        data: { endedAt: data.closedAt },
      });
      const batch = await client.batch.findUniqueOrThrow({
        where: { id },
        select: { organizationId: true },
      });
      await this.syncMarkers.touch(batch.organizationId, 'batches', client);
      return true;
    });
  }

  // False when the assignment changed since expectedUpdatedAt was read.
  updateAssignment(
    id: string,
    batchId: string,
    data: { startedAt?: Date; endedAt?: Date },
    expectedUpdatedAt: Date,
    organizationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const updatedAt = new Date(
        Math.max(Date.now(), expectedUpdatedAt.getTime() + 1),
      );
      const result = await client.batchTank.updateMany({
        where: { id, batchId, updatedAt: expectedUpdatedAt },
        data: { ...data, updatedAt },
      });
      if (result.count === 0) return false;
      await this.syncMarkers.touch(organizationId, 'batches', client);
      return true;
    });
  }

  deleteAssignment(
    id: string,
    batchId: string,
    organizationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const result = await client.batchTank.deleteMany({
        where: { id, batchId },
      });
      if (result.count === 0) return false;
      await this.syncMarkers.touch(organizationId, 'batches', client);
      return true;
    });
  }

  // Ends an open assignment (transfer). False when it is no longer open.
  endAssignment(
    id: string,
    endedAt: Date,
    organizationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const result = await client.batchTank.updateMany({
        where: { id, endedAt: null },
        data: { endedAt },
      });
      if (result.count === 0) return false;
      await this.syncMarkers.touch(organizationId, 'batches', client);
      return true;
    });
  }

  addAssignment(
    data: { batchId: string; tankId: string; startedAt: Date },
    organizationId: string,
    tx?: Prisma.TransactionClient,
  ) {
    return runInTransaction(this.prisma, tx, async (client) => {
      const assignment = await client.batchTank.create({
        data: {
          batchId: data.batchId,
          tankId: data.tankId,
          startedAt: data.startedAt,
        },
      });
      await this.syncMarkers.touch(organizationId, 'batches', client);
      return assignment;
    });
  }

  // False when the batch is already active (lost race).
  reopen(
    id: string,
    previousUpdatedAt: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return runInTransaction(this.prisma, tx, async (client) => {
      const updatedAt = new Date(
        Math.max(Date.now(), previousUpdatedAt.getTime() + 1),
      );
      const result = await client.batch.updateMany({
        where: { id, status: { not: 'active' } },
        data: { status: 'active', closedAt: null, closeNote: null, updatedAt },
      });
      if (result.count === 0) return false;
      const batch = await client.batch.findUniqueOrThrow({
        where: { id },
        select: { organizationId: true },
      });
      await this.syncMarkers.touch(batch.organizationId, 'batches', client);
      return true;
    });
  }
}
