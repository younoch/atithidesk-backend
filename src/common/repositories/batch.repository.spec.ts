import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BatchRepository } from './batch.repository';
import { SyncMarkerRepository } from './sync-marker.repository';
import { PrismaService } from '@/common/prisma/prisma.service';

const d = (iso: string) => new Date(iso);

describe('BatchRepository', () => {
  let repository: BatchRepository;
  let touch: jest.Mock;

  beforeEach(() => {
    touch = jest.fn().mockResolvedValue(1);
    repository = new BatchRepository({} as PrismaService, {
      touch,
    } as unknown as SyncMarkerRepository);
  });

  function txWith(rows: unknown[]) {
    return {
      batchTank: {
        findMany: jest.fn().mockResolvedValue(rows),
        create: jest.fn().mockResolvedValue({ id: 'assignment-new' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      batch: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ organizationId: 'org-1' }),
      },
    } as never;
  }

  describe('findOccupiedTankIds', () => {
    it('detects an open overlap', async () => {
      const tx = txWith([
        {
          tankId: 'tank-1',
          startedAt: d('2026-12-05T00:00:00.000Z'),
          endedAt: null,
        },
      ]);
      await expect(
        repository.findOccupiedTankIds(
          ['tank-1'],
          d('2026-12-10T00:00:00.000Z'),
          null,
          tx,
        ),
      ).resolves.toEqual(['tank-1']);
    });

    it('detects a backdated overlap with a closed assignment', async () => {
      const tx = txWith([
        {
          tankId: 'tank-1',
          startedAt: d('2026-12-01T00:00:00.000Z'),
          endedAt: d('2026-12-15T00:00:00.000Z'),
        },
      ]);
      await expect(
        repository.findOccupiedTankIds(
          ['tank-1'],
          d('2026-12-10T00:00:00.000Z'),
          null,
          tx,
        ),
      ).resolves.toEqual(['tank-1']);
    });

    it('allows touching intervals (half-open)', async () => {
      const tx = txWith([
        {
          tankId: 'tank-1',
          startedAt: d('2026-12-01T00:00:00.000Z'),
          endedAt: d('2026-12-10T00:00:00.000Z'),
        },
      ]);
      await expect(
        repository.findOccupiedTankIds(
          ['tank-1'],
          d('2026-12-10T00:00:00.000Z'),
          null,
          tx,
        ),
      ).resolves.toEqual([]);
    });

    it('excludes the assignment being edited in the query', async () => {
      const tx = txWith([]);
      const client = tx as unknown as {
        batchTank: { findMany: jest.Mock };
      };
      // The database applies the id exclusion, so no row comes back.
      client.batchTank.findMany.mockResolvedValue([]);
      await expect(
        repository.findOccupiedTankIds(
          ['tank-1'],
          d('2026-12-05T00:00:00.000Z'),
          null,
          tx,
          'assignment-1',
        ),
      ).resolves.toEqual([]);
      expect(client.batchTank.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tankId: { in: ['tank-1'] }, id: { not: 'assignment-1' } },
        }),
      );
    });
  });

  describe('assignment writes', () => {
    it('updateAssignment is conditional on updatedAt and moves the marker', async () => {
      const tx = txWith([]);
      const expected = d('2026-12-02T00:00:00.000Z');
      await expect(
        repository.updateAssignment(
          'assignment-1',
          'batch-1',
          { endedAt: d('2026-12-10T00:00:00.000Z') },
          expected,
          'org-1',
          tx,
        ),
      ).resolves.toBe(true);
      const client = tx as unknown as {
        batchTank: { updateMany: jest.Mock };
      };
      expect(client.batchTank.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'assignment-1',
            batchId: 'batch-1',
            updatedAt: expected,
          },
        }),
      );
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });

    it('updateAssignment answers false and touches nothing when stale', async () => {
      const tx = txWith([]);
      const client = tx as unknown as {
        batchTank: { updateMany: jest.Mock };
      };
      client.batchTank.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.updateAssignment(
          'assignment-1',
          'batch-1',
          { endedAt: d('2026-12-10T00:00:00.000Z') },
          d('2026-12-02T00:00:00.000Z'),
          'org-1',
          tx,
        ),
      ).resolves.toBe(false);
      expect(touch).not.toHaveBeenCalled();
    });

    it('deleteAssignment hard-deletes inside the batch and moves the marker', async () => {
      const tx = txWith([]);
      await expect(
        repository.deleteAssignment('assignment-1', 'batch-1', 'org-1', tx),
      ).resolves.toBe(true);
      const client = tx as unknown as {
        batchTank: { deleteMany: jest.Mock };
      };
      expect(client.batchTank.deleteMany).toHaveBeenCalledWith({
        where: { id: 'assignment-1', batchId: 'batch-1' },
      });
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });

    it('deleteAssignment answers false when the pair does not exist', async () => {
      const tx = txWith([]);
      const client = tx as unknown as {
        batchTank: { deleteMany: jest.Mock };
      };
      client.batchTank.deleteMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.deleteAssignment('assignment-1', 'batch-1', 'org-1', tx),
      ).resolves.toBe(false);
      expect(touch).not.toHaveBeenCalled();
    });

    it('endAssignment only closes an open assignment', async () => {
      const tx = txWith([]);
      const at = d('2026-12-15T00:00:00.000Z');
      await expect(
        repository.endAssignment('assignment-1', at, 'org-1', tx),
      ).resolves.toBe(true);
      const client = tx as unknown as {
        batchTank: { updateMany: jest.Mock };
      };
      expect(client.batchTank.updateMany).toHaveBeenCalledWith({
        where: { id: 'assignment-1', endedAt: null },
        data: { endedAt: at },
      });
    });

    it('addAssignment creates the row and moves the marker', async () => {
      const tx = txWith([]);
      const startedAt = d('2026-12-10T00:00:00.000Z');
      await repository.addAssignment(
        { batchId: 'batch-1', tankId: 'tank-2', startedAt },
        'org-1',
        tx,
      );
      const client = tx as unknown as {
        batchTank: { create: jest.Mock };
      };
      expect(client.batchTank.create).toHaveBeenCalledWith({
        data: { batchId: 'batch-1', tankId: 'tank-2', startedAt },
      });
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });
  });

  describe('close', () => {
    it('ends every open assignment at closedAt and moves the marker', async () => {
      const tx = txWith([]);
      const closedAt = d('2026-12-20T00:00:00.000Z');
      const previousUpdatedAt = d('2026-12-02T00:00:00.000Z');
      await expect(
        repository.close(
          'batch-1',
          { status: 'completed', closedAt, closeNote: null },
          previousUpdatedAt,
          tx,
        ),
      ).resolves.toBe(true);
      const client = tx as unknown as {
        batchTank: { updateMany: jest.Mock };
        batch: { updateMany: jest.Mock };
      };
      expect(client.batch.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'batch-1', status: 'active' } }),
      );
      expect(client.batchTank.updateMany).toHaveBeenCalledWith({
        where: { batchId: 'batch-1', endedAt: null },
        data: { endedAt: closedAt },
      });
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });
  });

  describe('reopen', () => {
    it('clears the close fields and restores no assignment', async () => {
      const tx = txWith([]);
      const previousUpdatedAt = d('2026-12-02T00:00:00.000Z');
      await expect(
        repository.reopen('batch-1', previousUpdatedAt, tx),
      ).resolves.toBe(true);
      const client = tx as unknown as {
        batch: { updateMany: jest.Mock };
        batchTank: { updateMany: jest.Mock };
      };
      expect(client.batch.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'batch-1', status: { not: 'active' } },
          data: expect.objectContaining({
            status: 'active',
            closedAt: null,
            closeNote: null,
          }),
        }),
      );
      expect(client.batchTank.updateMany).not.toHaveBeenCalled();
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });
  });
});

describe('batch permission backfill migration', () => {
  const sql = readFileSync(
    join(
      __dirname,
      '../../../prisma/migrations/20261217130000_backfill_batch_role_permissions/migration.sql',
    ),
    'utf8',
  );

  it('only appends keys that are missing, so it is idempotent', () => {
    // Every UPDATE is guarded by a missing-keys subquery; a rerun finds
    // nothing to add and moves no marker.
    const guards = sql.match(/NOT \(v\.key = ANY\(o\."permissions"\)\)/g) ?? [];
    expect(guards.length).toBe(2);
    expect(sql.match(/UPDATE "OrganizationRole"/g)?.length).toBe(2);
    expect(sql).toContain("'organizationRoles'::\"SyncResource\"");
    expect(sql).not.toContain('SET "permissions" = ARRAY[');
  });
});
