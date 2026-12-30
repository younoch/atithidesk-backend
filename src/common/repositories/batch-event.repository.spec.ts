import { BatchEventRepository } from './batch-event.repository';
import { SyncMarkerRepository } from './sync-marker.repository';
import { PrismaService } from '@/common/prisma/prisma.service';

const d = (iso: string) => new Date(iso);

describe('BatchEventRepository', () => {
  let repository: BatchEventRepository;
  let touch: jest.Mock;

  beforeEach(() => {
    touch = jest.fn().mockResolvedValue(1);
    repository = new BatchEventRepository({} as PrismaService, {
      touch,
    } as unknown as SyncMarkerRepository);
  });

  function txWith() {
    return {
      batchEvent: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'evt-1' }),
        count: jest.fn().mockResolvedValue(0),
      },
    } as never;
  }

  describe('findPageForBatch', () => {
    it('pages newest first on (occurredAt, id) and excludes deleted', async () => {
      const prisma = {
        batchEvent: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const repo = new BatchEventRepository(prisma as never, {
        touch,
      } as unknown as SyncMarkerRepository);
      const after = { occurredAt: d('2026-12-05T00:00:00.000Z'), id: 'e-9' };
      await repo.findPageForBatch({ batchId: 'b-1', after, take: 11 });
      expect(prisma.batchEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            batchId: 'b-1',
            deletedAt: null,
            OR: [
              { occurredAt: { lt: after.occurredAt } },
              { occurredAt: after.occurredAt, id: { lt: 'e-9' } },
            ],
          },
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
          take: 11,
        }),
      );
    });
  });

  describe('findDerivedForBatches', () => {
    it('fetches only the three derived types of live events, in one query', async () => {
      const prisma = {
        batchEvent: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const repo = new BatchEventRepository(prisma as never, {
        touch,
      } as unknown as SyncMarkerRepository);
      await repo.findDerivedForBatches(['b-1', 'b-2']);
      expect(prisma.batchEvent.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.batchEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            batchId: { in: ['b-1', 'b-2'] },
            deletedAt: null,
            type: { in: ['stage_change', 'count_update', 'sale'] },
          },
        }),
      );
    });

    it('answers empty without querying for an empty page', async () => {
      const prisma = {
        batchEvent: { findMany: jest.fn() },
      };
      const repo = new BatchEventRepository(prisma as never, {
        touch,
      } as unknown as SyncMarkerRepository);
      await expect(repo.findDerivedForBatches([])).resolves.toEqual([]);
      expect(prisma.batchEvent.findMany).not.toHaveBeenCalled();
    });
  });

  describe('existsOccurredBefore', () => {
    it('counts live events before the date', async () => {
      const tx = txWith();
      const client = tx as unknown as {
        batchEvent: { count: jest.Mock };
      };
      client.batchEvent.count.mockResolvedValue(2);
      const date = d('2026-12-10T00:00:00.000Z');
      await expect(
        repository.existsOccurredBefore('b-1', date, tx),
      ).resolves.toBe(true);
      expect(client.batchEvent.count).toHaveBeenCalledWith({
        where: { batchId: 'b-1', deletedAt: null, occurredAt: { lt: date } },
      });
    });
  });

  describe('writes', () => {
    it('create stores the event and moves the batches marker', async () => {
      const tx = {
        batchEvent: {
          create: jest.fn().mockResolvedValue({ id: 'evt-1' }),
        },
      } as never;
      const occurredAt = d('2026-12-05T00:00:00.000Z');
      const event = await repository.create(
        {
          id: 'evt-1',
          batchId: 'b-1',
          type: 'note',
          occurredAt,
          payload: { text: 'hi' },
          createdById: 'u-1',
        },
        'org-1',
        tx,
      );
      expect(event).toEqual({ id: 'evt-1' });
      const client = tx as unknown as {
        batchEvent: { create: jest.Mock };
      };
      const call = (client.batchEvent.create.mock.calls as unknown[][])[0]?.[0] as {
        data: Record<string, unknown>;
      };
      expect(call.data).toMatchObject({ id: 'evt-1', type: 'note' });
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });

    it('update is conditional on updatedAt and moves the marker', async () => {
      const tx = txWith();
      const expected = d('2026-12-03T00:00:00.000Z');
      const updated = await repository.update(
        'evt-1',
        'b-1',
        { payload: { text: 'new' } },
        expected,
        'org-1',
        tx,
      );
      expect(updated).toEqual({ id: 'evt-1' });
      const client = tx as unknown as {
        batchEvent: { updateMany: jest.Mock };
      };
      expect(client.batchEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'evt-1',
            batchId: 'b-1',
            updatedAt: expected,
            deletedAt: null,
          },
        }),
      );
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });

    it('update answers null and touches nothing when stale', async () => {
      const tx = txWith();
      const client = tx as unknown as {
        batchEvent: { updateMany: jest.Mock };
      };
      client.batchEvent.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.update(
          'evt-1',
          'b-1',
          { occurredAt: d('2026-12-06T00:00:00.000Z') },
          d('2026-12-03T00:00:00.000Z'),
          'org-1',
          tx,
        ),
      ).resolves.toBeNull();
      expect(touch).not.toHaveBeenCalled();
    });

    it('softDelete only touches a live event and moves the marker', async () => {
      const tx = txWith();
      await expect(
        repository.softDelete('evt-1', 'b-1', 'org-1', tx),
      ).resolves.toBe(true);
      const client = tx as unknown as {
        batchEvent: { updateMany: jest.Mock };
      };
      const call = (client.batchEvent.updateMany.mock.calls as unknown[][])[0]?.[0] as {
        where: Record<string, unknown>;
        data: { deletedAt?: Date };
      };
      expect(call.where).toEqual({
        id: 'evt-1',
        batchId: 'b-1',
        deletedAt: null,
      });
      expect(call.data.deletedAt).toBeInstanceOf(Date);
      expect(touch).toHaveBeenCalledWith('org-1', 'batches', tx);
    });

    it('softDelete answers false when already deleted', async () => {
      const tx = txWith();
      const client = tx as unknown as {
        batchEvent: { updateMany: jest.Mock };
      };
      client.batchEvent.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.softDelete('evt-1', 'b-1', 'org-1', tx),
      ).resolves.toBe(false);
      expect(touch).not.toHaveBeenCalled();
    });
  });
});
