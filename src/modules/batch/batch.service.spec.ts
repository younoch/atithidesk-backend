import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { BatchService } from './batch.service';
import { PrismaService } from '@/common/prisma/prisma.service';
import { BatchRepository } from '@/common/repositories/batch.repository';
import { BatchEventRepository } from '@/common/repositories/batch-event.repository';
import { ReadingRepository } from '@/common/repositories/reading.repository';
import { TankRepository } from '@/common/repositories/tank.repository';
import { UserPermissionResolver } from '@/common/permissions/user-permission.resolver';
import { AdminActionLogger } from '@/common/audit/admin-action-logger';
import type { JwtUser } from '@/common/types/jwt-user.type';
import { ErrorCode } from '@/common/errors/error-codes';

const caller: JwtUser = {
  userId: 'user-1',
  email: null,
  isSuperAdmin: false,
  mustChangePassword: false,
  organizationId: 'org-1',
  sessionId: null,
};

const startedAt = new Date('2026-12-01T00:00:00.000Z');
const updatedAt = new Date('2026-12-02T00:00:00.000Z');

const assignment = {
  id: 'assignment-1',
  tankId: 'tank-1',
  startedAt,
  endedAt: null,
  updatedAt,
};

const batchRow = {
  id: 'batch-1',
  organizationId: 'org-1',
  code: 'B-001',
  source: 'Vannamei',
  startedAt,
  initialCount: 100,
  initialStage: 'nauplius',
  status: 'active',
  closedAt: null,
  closeNote: null,
  createdById: 'user-1',
  createdAt: startedAt,
  updatedAt,
  createdBy: { id: 'user-1', username: 'worker', name: null },
  assignments: [assignment],
};

const createDto = {
  source: 'Vannamei',
  startedAt: startedAt.toISOString(),
  initialCount: 100,
  initialStage: 'nauplius',
  tankIds: ['tank-1'],
};

const tanks: Record<string, unknown> = {
  'tank-1': {
    id: 'tank-1',
    organizationId: 'org-1',
    name: 'Tank 1',
    isActive: true,
  },
  'tank-2': {
    id: 'tank-2',
    organizationId: 'org-1',
    name: 'Tank 2',
    isActive: true,
  },
  'tank-inactive': {
    id: 'tank-inactive',
    organizationId: 'org-1',
    name: 'Tank X',
    isActive: false,
  },
  'tank-other-org': {
    id: 'tank-other-org',
    organizationId: 'org-2',
    name: 'Tank Y',
    isActive: true,
  },
};

const eventRow = (over: Record<string, unknown> = {}) => ({
  id: 'evt-1',
  batchId: 'batch-1',
  type: 'note',
  occurredAt: new Date('2026-12-05T00:00:00.000Z'),
  payload: { text: 'hi' },
  createdById: 'user-1',
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  createdBy: { id: 'user-1', username: 'worker', name: null },
  ...over,
});

function readingRow(id: string, recordedAtIso: string) {
  return {
    id,
    tankId: 'tank-1',
    recordedAt: new Date(recordedAtIso),
    ph: 8,
    temperatureC: 28,
    salinityPpt: 15,
    oxygenMgL: 6,
    note: null,
    syncedAt: new Date('2026-12-03T00:00:00.000Z'),
    updatedAt: new Date('2026-12-03T00:00:00.000Z'),
    createdBy: { id: 'user-1', username: 'worker', name: null },
  };
}

describe('BatchService', () => {
  let service: BatchService;
  let transaction: jest.Mock;
  let findByCodeIgnoringCase: jest.Mock;
  let nextCode: jest.Mock;
  let findOccupiedTankIds: jest.Mock;
  let findByIdBatch: jest.Mock;
  let createBatch: jest.Mock;
  let updateBatch: jest.Mock;
  let closeBatch: jest.Mock;
  let reopenBatch: jest.Mock;
  let addAssignment: jest.Mock;
  let updateAssignmentRepo: jest.Mock;
  let deleteAssignmentRepo: jest.Mock;
  let endAssignment: jest.Mock;
  let findPageForBatch: jest.Mock;
  let findEventById: jest.Mock;
  let findEventPage: jest.Mock;
  let findRecentEvents: jest.Mock;
  let findDerivedEvents: jest.Mock;
  let eventExistsBefore: jest.Mock;
  let createEventRepo: jest.Mock;
  let updateEventRepo: jest.Mock;
  let softDeleteEvent: jest.Mock;
  let findPageBatches: jest.Mock;
  let countBatches: jest.Mock;
  let tankFindById: jest.Mock;
  let hasPermission: jest.Mock;
  let log: jest.Mock;

  beforeEach(async () => {
    transaction = jest.fn((work: (tx: unknown) => unknown) => work({}));
    findByCodeIgnoringCase = jest.fn().mockResolvedValue(null);
    nextCode = jest.fn().mockResolvedValue('B-003');
    findOccupiedTankIds = jest.fn().mockResolvedValue([]);
    findByIdBatch = jest.fn().mockResolvedValue(batchRow);
    createBatch = jest.fn().mockResolvedValue({ id: 'batch-1', code: 'B-003' });
    updateBatch = jest.fn().mockResolvedValue(true);
    closeBatch = jest.fn().mockResolvedValue(true);
    reopenBatch = jest.fn().mockResolvedValue(true);
    addAssignment = jest.fn().mockResolvedValue({
      id: 'assignment-2',
      tankId: 'tank-2',
      startedAt: new Date(),
      endedAt: null,
      updatedAt: new Date(),
    });
    updateAssignmentRepo = jest.fn().mockResolvedValue(true);
    deleteAssignmentRepo = jest.fn().mockResolvedValue(true);
    endAssignment = jest.fn().mockResolvedValue(true);
    findPageForBatch = jest.fn().mockResolvedValue([]);
    findEventById = jest.fn().mockResolvedValue(null);
    findEventPage = jest.fn().mockResolvedValue([]);
    findRecentEvents = jest.fn().mockResolvedValue([]);
    findDerivedEvents = jest.fn().mockResolvedValue([]);
    eventExistsBefore = jest.fn().mockResolvedValue(false);
    createEventRepo = jest.fn().mockResolvedValue(eventRow());
    updateEventRepo = jest.fn().mockResolvedValue(eventRow());
    softDeleteEvent = jest.fn().mockResolvedValue(true);
    findPageBatches = jest.fn().mockResolvedValue([batchRow]);
    countBatches = jest.fn().mockResolvedValue(1);
    tankFindById = jest.fn(
      (id: string) => Promise.resolve(tanks[id] ?? null),
    );
    hasPermission = jest.fn().mockResolvedValue(true);
    log = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BatchService,
        { provide: PrismaService, useValue: { $transaction: transaction } },
        {
          provide: BatchRepository,
          useValue: {
            lockOrganization: jest.fn().mockResolvedValue(true),
            findByCodeIgnoringCase,
            nextCode,
            findOccupiedTankIds,
            findById: findByIdBatch,
            create: createBatch,
            findPage: findPageBatches,
            count: countBatches,
            update: updateBatch,
            close: closeBatch,
            reopen: reopenBatch,
            addAssignment,
            updateAssignment: updateAssignmentRepo,
            deleteAssignment: deleteAssignmentRepo,
            endAssignment,
          },
        },
        {
          provide: BatchEventRepository,
          useValue: {
            findById: findEventById,
            findPageForBatch: findEventPage,
            findRecent: findRecentEvents,
            findDerivedForBatches: findDerivedEvents,
            existsOccurredBefore: eventExistsBefore,
            create: createEventRepo,
            update: updateEventRepo,
            softDelete: softDeleteEvent,
          },
        },
        { provide: ReadingRepository, useValue: { findPageForBatch } },
        {
          provide: TankRepository,
          useValue: {
            findManyByIds: jest.fn().mockResolvedValue([tanks['tank-1']]),
            findById: tankFindById,
          },
        },
        { provide: UserPermissionResolver, useValue: { hasPermission } },
        { provide: AdminActionLogger, useValue: { log } },
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: jest.fn((key: string) =>
              key === 'READING_EDIT_WINDOW_HOURS' ? 24 : 600000,
            ),
          },
        },
      ],
    }).compile();

    service = module.get<BatchService>(BatchService);
  });

  it('creates a batch with a generated code', async () => {
    await service.create(createDto, caller);
    expect(nextCode).toHaveBeenCalledWith('org-1', {});
    expect(createBatch).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'B-003', organizationId: 'org-1' }),
      {},
    );
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'batch.create', targetId: 'batch-1' }),
    );
  });

  it('rejects a duplicate code ignoring case', async () => {
    findByCodeIgnoringCase.mockResolvedValue(batchRow);
    await expect(
      service.create({ ...createDto, code: 'b-001' }, caller),
    ).rejects.toMatchObject({ code: ErrorCode.CODE_TAKEN });
    expect(findByCodeIgnoringCase).toHaveBeenCalledWith(
      'org-1',
      'b-001',
      undefined,
      {},
    );
    expect(createBatch).not.toHaveBeenCalled();
  });

  it('rejects with tank_occupied and the tank ids in params', async () => {
    findOccupiedTankIds.mockResolvedValue(['tank-1']);
    await expect(service.create(createDto, caller)).rejects.toMatchObject({
      code: ErrorCode.TANK_OCCUPIED,
      errors: [
        expect.objectContaining({
          field: 'tankIds',
          params: { tankIds: ['tank-1'] },
        }),
      ],
    });
    expect(createBatch).not.toHaveBeenCalled();
  });

  it('rejects a stale expectedUpdatedAt on update', async () => {
    await expect(
      service.update(
        'batch-1',
        { source: 'New', expectedUpdatedAt: '2020-01-01T00:00:00.000Z' },
        caller,
      ),
    ).rejects.toMatchObject({ code: ErrorCode.STALE_BATCH });
    expect(updateBatch).not.toHaveBeenCalled();
  });

  it('returns batch_not_found for another organization', async () => {
    findByIdBatch.mockResolvedValue({ ...batchRow, organizationId: 'org-2' });
    await expect(service.getOne('batch-1', caller)).rejects.toMatchObject({
      code: ErrorCode.BATCH_NOT_FOUND,
    });
  });

  it('closes a batch through the repository', async () => {
    const closedAt = new Date('2026-12-18T00:00:00.000Z');
    await service.close(
      'batch-1',
      { status: 'completed', closedAt: closedAt.toISOString() },
      caller,
    );
    expect(closeBatch).toHaveBeenCalledWith(
      'batch-1',
      { status: 'completed', closedAt, closeNote: null },
      updatedAt,
      {},
    );
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'batch.close' }),
    );
  });

  it('rejects a closedAt beyond the future tolerance', async () => {
    await expect(
      service.close(
        'batch-1',
        { status: 'completed', closedAt: '2999-01-01T00:00:00.000Z' },
        caller,
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: [
        expect.objectContaining({
          field: 'closedAt',
          code: ErrorCode.OUT_OF_RANGE,
        }),
      ],
    });
    expect(closeBatch).not.toHaveBeenCalled();
  });

  it('accepts a closedAt inside the future tolerance', async () => {
    const closedAt = new Date(Date.now() + 5 * 60_000);
    await service.close(
      'batch-1',
      { status: 'completed', closedAt: closedAt.toISOString() },
      caller,
    );
    expect(closeBatch).toHaveBeenCalled();
  });

  it('reopens a closed batch through the repository', async () => {
    findByIdBatch.mockResolvedValue({
      ...batchRow,
      status: 'completed',
      closedAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    await service.reopen('batch-1', caller);
    expect(reopenBatch).toHaveBeenCalledWith('batch-1', updatedAt, {});
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'batch.reopen' }),
    );
  });

  it('rejects reopening an active batch with conflict', async () => {
    await expect(service.reopen('batch-1', caller)).rejects.toMatchObject({
      code: ErrorCode.CONFLICT,
    });
    expect(reopenBatch).not.toHaveBeenCalled();
  });

  describe('addTank', () => {
    it('adds an assignment with a default startedAt of now', async () => {
      await service.addTank('batch-1', { tankId: 'tank-2' }, caller);
      expect(findOccupiedTankIds).toHaveBeenCalledWith(
        ['tank-2'],
        expect.any(Date),
        null,
        {},
      );
      expect(addAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ batchId: 'batch-1', tankId: 'tank-2' }),
        'org-1',
        {},
      );
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'batch.assignment_add' }),
      );
    });

    it('rejects an occupied tank', async () => {
      findOccupiedTankIds.mockResolvedValue(['tank-2']);
      await expect(
        service.addTank('batch-1', { tankId: 'tank-2' }, caller),
      ).rejects.toMatchObject({ code: ErrorCode.TANK_OCCUPIED });
      expect(addAssignment).not.toHaveBeenCalled();
    });

    it('rejects an inactive tank with not_allowed on tankId', async () => {
      await expect(
        service.addTank('batch-1', { tankId: 'tank-inactive' }, caller),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'tankId',
            code: ErrorCode.NOT_ALLOWED,
          }),
        ],
      });
    });

    it('rejects an unknown or other-organization tank', async () => {
      await expect(
        service.addTank('batch-1', { tankId: 'tank-other-org' }, caller),
      ).rejects.toMatchObject({ code: ErrorCode.TANK_NOT_FOUND });
      await expect(
        service.addTank('batch-1', { tankId: 'missing' }, caller),
      ).rejects.toMatchObject({ code: ErrorCode.TANK_NOT_FOUND });
    });

    it('rejects a startedAt before the batch start', async () => {
      await expect(
        service.addTank(
          'batch-1',
          { tankId: 'tank-2', startedAt: '2026-11-01T00:00:00.000Z' },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'startedAt',
            code: ErrorCode.OUT_OF_RANGE,
          }),
        ],
      });
    });
  });

  describe('updateAssignment', () => {
    const dto = {
      endedAt: '2026-12-10T00:00:00.000Z',
      expectedUpdatedAt: updatedAt.toISOString(),
    };

    it('updates an assignment', async () => {
      await service.updateAssignment('batch-1', 'assignment-1', dto, caller);
      expect(updateAssignmentRepo).toHaveBeenCalledWith(
        'assignment-1',
        'batch-1',
        {
          startedAt: undefined,
          endedAt: new Date('2026-12-10T00:00:00.000Z'),
        },
        updatedAt,
        'org-1',
        {},
      );
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'batch.assignment_update' }),
      );
    });

    it('answers stale_assignment when the conditional update loses', async () => {
      updateAssignmentRepo.mockResolvedValue(false);
      await expect(
        service.updateAssignment('batch-1', 'assignment-1', dto, caller),
      ).rejects.toMatchObject({ code: ErrorCode.STALE_ASSIGNMENT });
    });

    it('rejects an assignment of another batch or unknown id', async () => {
      await expect(
        service.updateAssignment('batch-1', 'nope', dto, caller),
      ).rejects.toMatchObject({ code: ErrorCode.ASSIGNMENT_NOT_FOUND });
      expect(updateAssignmentRepo).not.toHaveBeenCalled();
    });

    it('rejects an edit overlapping another assignment of the tank', async () => {
      findOccupiedTankIds.mockResolvedValue(['tank-1']);
      await expect(
        service.updateAssignment('batch-1', 'assignment-1', dto, caller),
      ).rejects.toMatchObject({ code: ErrorCode.TANK_OCCUPIED });
      expect(updateAssignmentRepo).not.toHaveBeenCalled();
    });

    it('rejects startedAt before the batch start', async () => {
      await expect(
        service.updateAssignment(
          'batch-1',
          'assignment-1',
          {
            startedAt: '2026-11-01T00:00:00.000Z',
            expectedUpdatedAt: updatedAt.toISOString(),
          },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'startedAt',
            code: ErrorCode.OUT_OF_RANGE,
          }),
        ],
      });
    });

    it('rejects endedAt not after startedAt', async () => {
      await expect(
        service.updateAssignment(
          'batch-1',
          'assignment-1',
          {
            startedAt: '2026-12-15T00:00:00.000Z',
            endedAt: '2026-12-10T00:00:00.000Z',
            expectedUpdatedAt: updatedAt.toISOString(),
          },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            code: ErrorCode.OUT_OF_RANGE,
          }),
        ],
      });
    });
  });

  describe('deleteAssignment', () => {
    it('deletes an assignment and answers {message}', async () => {
      await expect(
        service.deleteAssignment('batch-1', 'assignment-1', caller),
      ).resolves.toEqual({ message: 'Assignment deleted' });
      expect(deleteAssignmentRepo).toHaveBeenCalledWith(
        'assignment-1',
        'batch-1',
        'org-1',
        {},
      );
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'batch.assignment_delete' }),
      );
    });

    it('answers assignment_not_found for an unknown id', async () => {
      await expect(
        service.deleteAssignment('batch-1', 'nope', caller),
      ).rejects.toMatchObject({ code: ErrorCode.ASSIGNMENT_NOT_FOUND });
    });
  });

  describe('transfer', () => {
    const dto = {
      fromTankId: 'tank-1',
      toTankId: 'tank-2',
      at: '2026-12-15T00:00:00.000Z',
    };

    it('moves the open assignment atomically', async () => {
      await service.transfer('batch-1', dto, caller);
      expect(endAssignment).toHaveBeenCalledWith(
        'assignment-1',
        new Date('2026-12-15T00:00:00.000Z'),
        'org-1',
        {},
      );
      expect(addAssignment).toHaveBeenCalledWith(
        {
          batchId: 'batch-1',
          tankId: 'tank-2',
          startedAt: new Date('2026-12-15T00:00:00.000Z'),
        },
        'org-1',
        {},
      );
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'batch.transfer' }),
      );
    });

    it('rejects fromTankId equal to toTankId', async () => {
      await expect(
        service.transfer(
          'batch-1',
          { fromTankId: 'tank-1', toTankId: 'tank-1' },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'fromTankId',
            code: ErrorCode.NOT_ALLOWED,
          }),
        ],
      });
    });

    it('rejects a fromTankId the batch does not hold open', async () => {
      await expect(
        service.transfer(
          'batch-1',
          { fromTankId: 'tank-9', toTankId: 'tank-2' },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'fromTankId',
            code: ErrorCode.NOT_ALLOWED,
          }),
        ],
      });
      expect(endAssignment).not.toHaveBeenCalled();
    });

    it('rejects at not after the open assignment start', async () => {
      // at == the assignment start (== batch start): passes the general
      // bounds but fails the transfer rule inside the transaction.
      await expect(
        service.transfer(
          'batch-1',
          { ...dto, at: startedAt.toISOString() },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({ field: 'at', code: ErrorCode.OUT_OF_RANGE }),
        ],
      });
    });

    it('rejects an occupied toTankId', async () => {
      findOccupiedTankIds.mockResolvedValue(['tank-2']);
      await expect(service.transfer('batch-1', dto, caller)).rejects.toMatchObject({
        code: ErrorCode.TANK_OCCUPIED,
      });
      expect(endAssignment).not.toHaveBeenCalled();
    });

    it('rejects an inactive or unknown toTankId', async () => {
      await expect(
        service.transfer(
          'batch-1',
          { fromTankId: 'tank-1', toTankId: 'tank-inactive' },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({ field: 'toTankId' }),
        ],
      });
      await expect(
        service.transfer(
          'batch-1',
          { fromTankId: 'tank-1', toTankId: 'missing' },
          caller,
        ),
      ).rejects.toMatchObject({ code: ErrorCode.TANK_NOT_FOUND });
    });
  });

  describe('closed batch refuses writes', () => {
    beforeEach(() => {
      findByIdBatch.mockResolvedValue({
        ...batchRow,
        status: 'completed',
        closedAt: new Date('2026-12-20T00:00:00.000Z'),
      });
    });

    it('addTank', async () => {
      await expect(
        service.addTank('batch-1', { tankId: 'tank-2' }, caller),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
    });

    it('updateAssignment', async () => {
      await expect(
        service.updateAssignment(
          'batch-1',
          'assignment-1',
          {
            endedAt: '2026-12-10T00:00:00.000Z',
            expectedUpdatedAt: updatedAt.toISOString(),
          },
          caller,
        ),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
    });

    it('deleteAssignment', async () => {
      await expect(
        service.deleteAssignment('batch-1', 'assignment-1', caller),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
    });

    it('transfer', async () => {
      await expect(
        service.transfer(
          'batch-1',
          { fromTankId: 'tank-1', toTankId: 'tank-2' },
          caller,
        ),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
    });
  });

  describe('listReadings', () => {
    const readingsQuery = (over: Record<string, unknown> = {}) =>
      ({ order: 'desc' as const, limit: 100, ...over });

    it('pages readings inside the assignment intervals', async () => {
      findPageForBatch.mockResolvedValue([
        readingRow('r-1', '2026-12-05T00:00:00.000Z'),
      ]);
      const result = await service.listReadings('batch-1', readingsQuery({ limit: 10 }), caller);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].id).toBe('r-1');
      expect(result.nextCursor).toBeNull();
      expect(findPageForBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-1',
          assignments: batchRow.assignments,
          order: 'desc',
          take: 11,
        }),
      );
    });

    it('needs only reading:create for editableUntil, never reading:read-all', async () => {
      hasPermission.mockImplementation(
        (_userId: string, key: string) => Promise.resolve(key === 'reading:create'),
      );
      findPageForBatch.mockResolvedValue([
        readingRow('r-1', '2026-12-05T00:00:00.000Z'),
      ]);
      const result = await service.listReadings('batch-1', readingsQuery(), caller);
      expect(hasPermission).toHaveBeenCalledWith('user-1', 'reading:create');
      expect(hasPermission).not.toHaveBeenCalledWith(
        'user-1',
        'reading:read-all',
      );
      expect(result.items[0].editableUntil).not.toBeNull();
    });

    it('returns an empty page without querying when there are no assignments', async () => {
      findByIdBatch.mockResolvedValue({ ...batchRow, assignments: [] });
      const result = await service.listReadings('batch-1', readingsQuery(), caller);
      expect(result).toEqual({ items: [], nextCursor: null });
      expect(findPageForBatch).not.toHaveBeenCalled();
    });

    it('passes the tankId filter through (a foreign tank yields an empty list)', async () => {
      await service.listReadings(
        'batch-1',
        readingsQuery({ tankId: '6f1c2a1e-0000-4000-8000-000000000000' }),
        caller,
      );
      expect(findPageForBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          tankId: '6f1c2a1e-0000-4000-8000-000000000000',
        }),
      );
    });

    it('paginates with nextCursor when a page overflows', async () => {
      findPageForBatch.mockResolvedValue([
        readingRow('r-2', '2026-12-06T00:00:00.000Z'),
        readingRow('r-1', '2026-12-05T00:00:00.000Z'),
      ]);
      const result = await service.listReadings('batch-1', readingsQuery({ limit: 1 }), caller);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].id).toBe('r-2');
      expect(result.nextCursor).toEqual(expect.any(String));
    });

    it('returns batch_not_found for another organization', async () => {
      findByIdBatch.mockResolvedValue({ ...batchRow, organizationId: 'org-2' });
      await expect(
        service.listReadings('batch-1', readingsQuery(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_NOT_FOUND });
    });
  });

  describe('derived values', () => {
    const derivedEvent = (
      type: string,
      occurredAt: string,
      payload: unknown,
    ) => ({
      id: `${type}-${occurredAt}`,
      batchId: 'batch-1',
      type,
      occurredAt: new Date(occurredAt),
      createdAt: new Date(occurredAt),
      payload,
    });

    it('computes derived values for a page of batches in one query', async () => {
      findDerivedEvents.mockResolvedValue([
        derivedEvent('stage_change', '2026-12-05T00:00:00.000Z', {
          stage: 'zoea',
        }),
        derivedEvent('count_update', '2026-12-05T00:00:00.000Z', {
          count: 80,
          method: 'sample',
        }),
        derivedEvent('sale', '2026-12-06T00:00:00.000Z', { count: 10 }),
      ]);
      const result = await service.list(
        { page: 1, pageSize: 10 },
        caller,
      );
      expect(findDerivedEvents).toHaveBeenCalledTimes(1);
      expect(findDerivedEvents).toHaveBeenCalledWith(['batch-1']);
      expect(result.items[0]).toMatchObject({
        currentStage: 'zoea',
        currentCount: 70,
        soldCount: 10,
        survivalPercent: 80,
      });
    });

    it('detail carries derived values and the last 20 recent events', async () => {
      const recent = Array.from({ length: 20 }, (_, i) =>
        eventRow({ id: `evt-${i}`, occurredAt: new Date(2026, 11, 5, i) }),
      );
      findRecentEvents.mockResolvedValue(recent);
      findDerivedEvents.mockResolvedValue([]);
      const detail = await service.getOne('batch-1', caller);
      expect(findRecentEvents).toHaveBeenCalledWith('batch-1', 20);
      expect(detail.recentEvents).toHaveLength(20);
      expect(detail.recentEvents[0].id).toBe('evt-0');
      expect(detail.currentStage).toBe('nauplius');
      expect(detail.currentCount).toBe(100);
      expect(detail.soldCount).toBe(0);
      expect(detail.survivalPercent).toBe(100);
    });
  });

  describe('update startedAt window', () => {
    it('rejects a startedAt that leaves an event outside the window', async () => {
      findByIdBatch.mockResolvedValue({ ...batchRow, assignments: [] });
      eventExistsBefore.mockResolvedValue(true);
      await expect(
        service.update(
          'batch-1',
          {
            startedAt: '2026-12-10T00:00:00.000Z',
            expectedUpdatedAt: updatedAt.toISOString(),
          },
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'startedAt',
            code: ErrorCode.OUT_OF_RANGE,
          }),
        ],
      });
      expect(eventExistsBefore).toHaveBeenCalledWith(
        'batch-1',
        new Date('2026-12-10T00:00:00.000Z'),
        {},
      );
      expect(updateBatch).not.toHaveBeenCalled();
    });
  });

  describe('listEvents', () => {
    const eventsQuery = (over: Record<string, unknown> = {}) =>
      ({ limit: 100, ...over });

    it('pages events newest first with editableUntil for the author', async () => {
      findEventPage.mockResolvedValue([eventRow()]);
      const result = await service.listEvents('batch-1', eventsQuery(), caller);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].editableUntil).not.toBeNull();
      expect(findEventPage).toHaveBeenCalledWith(
        expect.objectContaining({ batchId: 'batch-1', take: 101 }),
      );
    });

    it('answers nextCursor when a page overflows', async () => {
      findEventPage.mockResolvedValue([
        eventRow({ id: 'e-2', occurredAt: new Date('2026-12-06T00:00:00.000Z') }),
        eventRow({ id: 'e-1', occurredAt: new Date('2026-12-05T00:00:00.000Z') }),
      ]);
      const result = await service.listEvents(
        'batch-1',
        eventsQuery({ limit: 1 }),
        caller,
      );
      expect(result.items).toHaveLength(1);
      expect(result.nextCursor).toEqual(expect.any(String));
    });

    it('editableUntil is null without the type permission', async () => {
      hasPermission.mockImplementation(
        (_userId: string, key: string) =>
          Promise.resolve(key !== 'batch-event:create' && key !== 'batch:sale'),
      );
      findEventPage.mockResolvedValue([eventRow()]);
      const result = await service.listEvents('batch-1', eventsQuery(), caller);
      expect(result.items[0].editableUntil).toBeNull();
    });

    it('returns batch_not_found for another organization', async () => {
      findByIdBatch.mockResolvedValue({ ...batchRow, organizationId: 'org-2' });
      await expect(
        service.listEvents('batch-1', eventsQuery(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_NOT_FOUND });
    });
  });

  describe('createEvent', () => {
    const dto = (over: Record<string, unknown> = {}) => ({
      id: '6f1c2a1e-0000-4000-8000-0000000000e1',
      type: 'note',
      occurredAt: '2026-12-05T00:00:00.000Z',
      payload: { text: 'hello' },
      ...over,
    });

    it.each([
      ['note', { text: 'hello' }],
      ['stage_change', { stage: 'zoea' }],
      ['count_update', { count: 50, method: 'sample' }],
      ['sale', { count: 10, buyer: 'Buyer' }],
    ])('creates a %s event', async (type, payload) => {
      await service.createEvent('batch-1', dto({ type, payload }), caller);
      expect(createEventRepo).toHaveBeenCalledWith(
        expect.objectContaining({
          id: dto().id,
          batchId: 'batch-1',
          type,
          payload,
        }),
        'org-1',
        {},
      );
    });

    it.each([
      ['count_update', { count: 1_000_000_001, method: 'sample' }],
      ['sale', { count: 1_000_000_001 }],
    ])('rejects a %s count above the maximum', async (type, payload) => {
      await expect(
        service.createEvent('batch-1', dto({ type, payload }), caller),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'payload.count',
            code: ErrorCode.OUT_OF_RANGE,
            params: { max: 1_000_000_000 },
          }),
        ],
      });
      expect(createEventRepo).not.toHaveBeenCalled();
    });

    it('accepts a count at the maximum', async () => {
      await service.createEvent(
        'batch-1',
        dto({
          type: 'count_update',
          payload: { count: 1_000_000_000, method: 'sample' },
        }),
        caller,
      );
      expect(createEventRepo).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: { count: 1_000_000_000, method: 'sample' },
        }),
        'org-1',
        {},
      );
    });

    it('trims note text and drops an empty sale buyer', async () => {
      await service.createEvent(
        'batch-1',
        dto({ type: 'sale', payload: { count: 5, buyer: '  ' } }),
        caller,
      );
      expect(createEventRepo).toHaveBeenCalledWith(
        expect.objectContaining({ payload: { count: 5 } }),
        'org-1',
        {},
      );
      await service.createEvent(
        'batch-1',
        dto({ payload: { text: '  padded  ' } }),
        caller,
      );
      expect(createEventRepo).toHaveBeenLastCalledWith(
        expect.objectContaining({ payload: { text: 'padded' } }),
        'org-1',
        {},
      );
    });

    it('answers duplicate identical when the same user resends the same id', async () => {
      findEventById.mockResolvedValue(
        eventRow({
          payload: { text: 'hello' },
          occurredAt: new Date('2026-12-05T00:00:00.000Z'),
        }),
      );
      const result = await service.createEvent('batch-1', dto(), caller);
      expect(result.status).toBe('duplicate');
      expect(result.identical).toBe(true);
      expect(result.deleted).toBe(false);
      expect(createEventRepo).not.toHaveBeenCalled();
    });

    it('answers duplicate with identical=false when the payload differs', async () => {
      findEventById.mockResolvedValue(eventRow({ payload: { text: 'other' } }));
      const result = await service.createEvent('batch-1', dto(), caller);
      expect(result).toMatchObject({ status: 'duplicate', identical: false });
    });

    it('a deleted id stays taken and reports deleted', async () => {
      findEventById.mockResolvedValue(
        eventRow({
          payload: { text: 'hello' },
          occurredAt: new Date('2026-12-05T00:00:00.000Z'),
          deletedAt: new Date('2026-12-10T00:00:00.000Z'),
        }),
      );
      const result = await service.createEvent('batch-1', dto(), caller);
      expect(result).toMatchObject({
        status: 'duplicate',
        identical: true,
        deleted: true,
      });
      expect(result.event.editableUntil).toBeNull();
      expect(createEventRepo).not.toHaveBeenCalled();
    });

    it('rejects the same id from another user with id_conflict', async () => {
      findEventById.mockResolvedValue(eventRow({ createdById: 'user-2' }));
      await expect(
        service.createEvent('batch-1', dto(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.ID_CONFLICT });
    });

    it('rejects a sale without batch:sale', async () => {
      hasPermission.mockImplementation(
        (_userId: string, key: string) => Promise.resolve(key !== 'batch:sale'),
      );
      await expect(
        service.createEvent(
          'batch-1',
          dto({ type: 'sale', payload: { count: 3 } }),
          caller,
        ),
      ).rejects.toMatchObject({ code: ErrorCode.PERMISSION_DENIED });
      expect(createEventRepo).not.toHaveBeenCalled();
    });

    it('rejects a wrong stage and a wrong method with not_allowed', async () => {
      await expect(
        service.createEvent(
          'batch-1',
          dto({ type: 'stage_change', payload: { stage: 'megalopa' } }),
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'payload.stage',
            code: ErrorCode.NOT_ALLOWED,
          }),
        ],
      });
      await expect(
        service.createEvent(
          'batch-1',
          dto({
            type: 'count_update',
            payload: { count: 5, method: 'guess' },
          }),
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'payload.method',
            code: ErrorCode.NOT_ALLOWED,
          }),
        ],
      });
    });

    it('rejects occurredAt before the batch start, before 2020 and in the future', async () => {
      for (const occurredAt of [
        '2026-11-01T00:00:00.000Z',
        '2019-01-01T00:00:00.000Z',
        '2999-01-01T00:00:00.000Z',
      ]) {
        await expect(
          service.createEvent('batch-1', dto({ occurredAt }), caller),
        ).rejects.toMatchObject({
          code: ErrorCode.VALIDATION_FAILED,
          errors: expect.arrayContaining([
            expect.objectContaining({
              field: 'occurredAt',
              code: ErrorCode.OUT_OF_RANGE,
            }),
          ]) as unknown[],
        });
      }
      expect(createEventRepo).not.toHaveBeenCalled();
    });

    it('allows a note on a discarded batch but refuses stage_change on completed', async () => {
      findByIdBatch.mockResolvedValue({
        ...batchRow,
        status: 'discarded',
      });
      await service.createEvent('batch-1', dto(), caller);
      expect(createEventRepo).toHaveBeenCalled();

      createEventRepo.mockClear();
      findByIdBatch.mockResolvedValue({
        ...batchRow,
        status: 'completed',
        closedAt: new Date('2026-12-20T00:00:00.000Z'),
      });
      await expect(
        service.createEvent(
          'batch-1',
          dto({ type: 'stage_change', payload: { stage: 'pl' } }),
          caller,
        ),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
      expect(createEventRepo).not.toHaveBeenCalled();
    });
  });

  describe('updateEvent', () => {
    const dto = (over: Record<string, unknown> = {}) => ({
      payload: { text: 'edited' },
      expectedUpdatedAt: updatedAt.toISOString(),
      ...over,
    });

    beforeEach(() => {
      findEventById.mockResolvedValue(eventRow());
    });

    it('edits the payload of an own event inside the window', async () => {
      const updated = eventRow({ payload: { text: 'edited' } });
      updateEventRepo.mockResolvedValue(updated);
      const result = await service.updateEvent('batch-1', 'evt-1', dto(), caller);
      expect(updateEventRepo).toHaveBeenCalledWith(
        'evt-1',
        'batch-1',
        { occurredAt: undefined, payload: { text: 'edited' } },
        updatedAt,
        'org-1',
        {},
      );
      expect(result.payload).toEqual({ text: 'edited' });
    });

    it('answers stale_event when the conditional update loses', async () => {
      updateEventRepo.mockResolvedValue(null);
      await expect(
        service.updateEvent('batch-1', 'evt-1', dto(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.STALE_EVENT });
    });

    it('rejects a non-author', async () => {
      findEventById.mockResolvedValue(eventRow({ createdById: 'user-2' }));
      await expect(
        service.updateEvent('batch-1', 'evt-1', dto(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.NOT_AUTHOR });
    });

    it('rejects an edit after the window', async () => {
      findEventById.mockResolvedValue(
        eventRow({ createdAt: new Date('2020-01-01T00:00:00.000Z') }),
      );
      await expect(
        service.updateEvent('batch-1', 'evt-1', dto(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.EDIT_WINDOW_CLOSED });
    });

    it('rejects a count above the maximum on edit', async () => {
      findEventById.mockResolvedValue(eventRow({ type: 'count_update' }));
      await expect(
        service.updateEvent(
          'batch-1',
          'evt-1',
          dto({ payload: { count: 1_000_000_001, method: 'sample' } }),
          caller,
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'payload.count',
            code: ErrorCode.OUT_OF_RANGE,
            params: { max: 1_000_000_000 },
          }),
        ],
      });
      expect(updateEventRepo).not.toHaveBeenCalled();
    });

    it('validates the payload against the stored type', async () => {
      findEventById.mockResolvedValue(eventRow({ type: 'stage_change' }));
      await expect(
        service.updateEvent('batch-1', 'evt-1', dto(), caller),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: [
          expect.objectContaining({
            field: 'payload.text',
            code: ErrorCode.NOT_ALLOWED,
          }),
          expect.objectContaining({
            field: 'payload.stage',
            code: ErrorCode.REQUIRED,
          }),
        ],
      });
      expect(updateEventRepo).not.toHaveBeenCalled();
    });

    it('answers event_not_found for a deleted or foreign event', async () => {
      findEventById.mockResolvedValue(
        eventRow({ deletedAt: new Date('2026-12-10T00:00:00.000Z') }),
      );
      await expect(
        service.updateEvent('batch-1', 'evt-1', dto(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.EVENT_NOT_FOUND });
      findEventById.mockResolvedValue(eventRow({ batchId: 'batch-2' }));
      await expect(
        service.updateEvent('batch-1', 'evt-1', dto(), caller),
      ).rejects.toMatchObject({ code: ErrorCode.EVENT_NOT_FOUND });
    });

    it('refuses a stage_change edit on a completed batch', async () => {
      findByIdBatch.mockResolvedValue({
        ...batchRow,
        status: 'completed',
        closedAt: new Date('2026-12-20T00:00:00.000Z'),
      });
      findEventById.mockResolvedValue(
        eventRow({
          type: 'stage_change',
          payload: { stage: 'zoea' },
        }),
      );
      await expect(
        service.updateEvent(
          'batch-1',
          'evt-1',
          dto({ payload: { stage: 'mysis' } }),
          caller,
        ),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
    });
  });

  describe('deleteEvent', () => {
    beforeEach(() => {
      findEventById.mockResolvedValue(eventRow());
    });

    it('lets the author delete inside the window', async () => {
      await expect(
        service.deleteEvent('batch-1', 'evt-1', caller),
      ).resolves.toEqual({ message: 'Event deleted' });
      expect(softDeleteEvent).toHaveBeenCalledWith(
        'evt-1',
        'batch-1',
        'org-1',
        {},
      );
      expect(log).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'batch.event_delete' }),
      );
    });

    it('lets a batch:write holder delete another user\'s event and logs it', async () => {
      findEventById.mockResolvedValue(eventRow({ createdById: 'user-2' }));
      await service.deleteEvent('batch-1', 'evt-1', caller);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'batch.event_delete',
          targetId: 'evt-1',
          details: { batchId: 'batch-1', type: 'note' },
        }),
      );
    });

    it('rejects another user without batch:write', async () => {
      findEventById.mockResolvedValue(eventRow({ createdById: 'user-2' }));
      hasPermission.mockImplementation(
        (_userId: string, key: string) => Promise.resolve(key !== 'batch:write'),
      );
      await expect(
        service.deleteEvent('batch-1', 'evt-1', caller),
      ).rejects.toMatchObject({ code: ErrorCode.NOT_AUTHOR });
      expect(softDeleteEvent).not.toHaveBeenCalled();
    });

    it('rejects the author after the window without batch:write', async () => {
      findEventById.mockResolvedValue(
        eventRow({ createdAt: new Date('2020-01-01T00:00:00.000Z') }),
      );
      hasPermission.mockImplementation(
        (_userId: string, key: string) => Promise.resolve(key !== 'batch:write'),
      );
      await expect(
        service.deleteEvent('batch-1', 'evt-1', caller),
      ).rejects.toMatchObject({ code: ErrorCode.EDIT_WINDOW_CLOSED });
      expect(softDeleteEvent).not.toHaveBeenCalled();
    });

    it('lets the author delete after the window when holding batch:write and logs it', async () => {
      findEventById.mockResolvedValue(
        eventRow({ createdAt: new Date('2020-01-01T00:00:00.000Z') }),
      );
      await service.deleteEvent('batch-1', 'evt-1', caller);
      expect(softDeleteEvent).toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'batch.event_delete' }),
      );
    });

    it('rejects the type for everybody when the batch status forbids it', async () => {
      findByIdBatch.mockResolvedValue({ ...batchRow, status: 'discarded' });
      findEventById.mockResolvedValue(eventRow({ type: 'stage_change' }));
      await expect(
        service.deleteEvent('batch-1', 'evt-1', caller),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
      findEventById.mockResolvedValue(
        eventRow({ type: 'stage_change', createdById: 'user-2' }),
      );
      await expect(
        service.deleteEvent('batch-1', 'evt-1', caller),
      ).rejects.toMatchObject({ code: ErrorCode.BATCH_CLOSED });
      expect(softDeleteEvent).not.toHaveBeenCalled();
    });

    it('answers event_not_found for an already deleted event', async () => {
      findEventById.mockResolvedValue(
        eventRow({ deletedAt: new Date('2026-12-10T00:00:00.000Z') }),
      );
      await expect(
        service.deleteEvent('batch-1', 'evt-1', caller),
      ).rejects.toMatchObject({ code: ErrorCode.EVENT_NOT_FOUND });
    });
  });
});
