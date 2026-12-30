import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BatchStatus, Prisma } from '@prisma/client';
import { AppException, FieldError } from '@/common/errors/app.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import type { JwtUser } from '@/common/types/jwt-user.type';
import { PrismaService } from '@/common/prisma/prisma.service';
import {
  BatchRepository,
  type BatchWithRelations,
} from '@/common/repositories/batch.repository';
import {
  BatchEventRepository,
  type BatchEventWithAuthor,
} from '@/common/repositories/batch-event.repository';
import { ReadingRepository } from '@/common/repositories/reading.repository';
import { TankRepository } from '@/common/repositories/tank.repository';
import { UserPermissionResolver } from '@/common/permissions/user-permission.resolver';
import { AdminActionLogger } from '@/common/audit/admin-action-logger';
import { resolveOrganizationId } from '@/common/tenant/resolve-organization-id';
import { paginate } from '@/common/helpers/paginate.helper';
import type { PaginatedResult } from '@/common/dto/paginated-result.dto';
import {
  parseReadingPageQuery,
  toReadingPage,
  decodePageCursor,
} from '@/modules/reading/reading-page';
import type { ReadingListResponseDto } from '@/modules/reading/dto/reading-response.dto';
import type { ReadingViewer } from '@/modules/reading/reading.mapper';
import { toBatchDetailResponse, toBatchResponse } from './batch.mapper';
import {
  toBatchEventPage,
  toBatchEventResponse,
  type BatchEventViewer,
} from './batch-event.mapper';
import {
  deriveBatchValues,
  type BatchDerivedEvent,
} from './batch-derived';
import { CreateBatchDto } from './dto/create-batch.dto';
import { UpdateBatchDto } from './dto/update-batch.dto';
import { CloseBatchDto } from './dto/close-batch.dto';
import { AddTankToBatchDto } from './dto/add-tank-to-batch.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { TransferBatchDto } from './dto/transfer-batch.dto';
import { ListBatchReadingsQueryDto } from './dto/list-batch-readings-query.dto';
import { ListBatchesQueryDto } from './dto/list-batches-query.dto';
import { ListBatchEventsQueryDto } from './dto/list-batch-events-query.dto';
import { CreateBatchEventDto } from './dto/create-batch-event.dto';
import { UpdateBatchEventDto } from './dto/update-batch-event.dto';
import type {
  BatchEventListResponseDto,
  BatchEventResponseDto,
  CreateBatchEventResponseDto,
} from './dto/batch-event-response.dto';
import {
  BATCH_COUNT_MAX,
  BATCH_DATETIME_FORMAT,
  BATCH_EVENT_BUYER_MAX,
  BATCH_EVENT_COUNT_METHODS,
  BATCH_EVENT_NOTE_MAX,
  BATCH_EVENT_TYPES_BY_STATUS,
  BATCH_RECENT_EVENTS,
  BATCH_STAGES,
  BATCH_STARTED_AT_FLOOR,
  type BatchEventType,
} from './batch.constants';
import type {
  BatchDetailResponseDto,
  BatchResponseDto,
} from './dto/batch-response.dto';

// Stable JSON for the `identical` comparison: object keys sorted recursively
// so key order never decides equality.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson(
            (value as Record<string, unknown>)[key],
          )}`,
      );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

@Injectable()
export class BatchService {
  private readonly futureToleranceMs: number;
  private readonly editWindowMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly batchRepository: BatchRepository,
    private readonly batchEventRepository: BatchEventRepository,
    private readonly readingRepository: ReadingRepository,
    private readonly tankRepository: TankRepository,
    private readonly permissionResolver: UserPermissionResolver,
    private readonly adminActionLogger: AdminActionLogger,
    configService: ConfigService,
  ) {
    this.futureToleranceMs = configService.getOrThrow<number>(
      'READING_FUTURE_TOLERANCE_MS',
    );
    this.editWindowMs =
      configService.getOrThrow<number>('READING_EDIT_WINDOW_HOURS') * 3_600_000;
  }

  async list(
    query: ListBatchesQueryDto,
    caller: JwtUser,
  ): Promise<PaginatedResult<BatchResponseDto>> {
    const organizationId = resolveOrganizationId(caller, query.organizationId);
    const { from, to } = this.parseRange(query);
    const where = {
      organizationId,
      status: query.status as BatchStatus | undefined,
      tankId: query.tankId,
      from,
      to,
    };
    const result = await paginate(
      () =>
        this.batchRepository.findPage({
          ...where,
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      () => this.batchRepository.count(where),
      query.page,
      query.pageSize,
    );
    // One bounded query for every batch of the page (the
    // [batchId, occurredAt, id] index), then the pure calculation per batch —
    // no per-batch or per-event queries.
    const eventRows = await this.batchEventRepository.findDerivedForBatches(
      result.items.map((batch) => batch.id),
    );
    const eventsByBatch = new Map<string, BatchDerivedEvent[]>();
    for (const row of eventRows) {
      const list = eventsByBatch.get(row.batchId) ?? [];
      list.push(row);
      eventsByBatch.set(row.batchId, list);
    }
    return {
      items: result.items.map((batch) =>
        toBatchResponse(
          batch,
          deriveBatchValues(batch, eventsByBatch.get(batch.id) ?? []),
        ),
      ),
      meta: result.meta,
    };
  }

  async create(dto: CreateBatchDto, caller: JwtUser) {
    const organizationId = resolveOrganizationId(caller, dto.organizationId);
    const startedAt = this.parseStartedAt('startedAt', dto.startedAt);
    const tankIds = [...new Set(dto.tankIds)];
    await this.assertTanksAssignable(organizationId, tankIds);

    const batch = await this.prisma.$transaction(async (tx) => {
      const locked = await this.batchRepository.lockOrganization(
        organizationId,
        tx,
      );
      if (!locked) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.NOT_FOUND,
          'Organization not found',
        );
      }
      const code =
        dto.code ?? (await this.batchRepository.nextCode(organizationId, tx));
      if (dto.code) {
        const taken = await this.batchRepository.findByCodeIgnoringCase(
          organizationId,
          dto.code,
          undefined,
          tx,
        );
        if (taken) throw this.codeTaken();
      }
      const occupied = await this.batchRepository.findOccupiedTankIds(
        tankIds,
        startedAt,
        null,
        tx,
      );
      if (occupied.length > 0) throw this.tankOccupied(occupied);
      return this.batchRepository.create(
        {
          organizationId,
          code,
          source: dto.source,
          startedAt,
          initialCount: dto.initialCount,
          initialStage: dto.initialStage,
          createdById: caller.userId,
          tankIds,
        },
        tx,
      );
    });

    this.adminActionLogger.log({
      action: 'batch.create',
      actorId: caller.userId,
      organizationId,
      targetId: batch.id,
      details: { code: batch.code },
    });
    return this.detailOf(batch.id, caller);
  }

  async getOne(id: string, caller: JwtUser): Promise<BatchDetailResponseDto> {
    await this.requireBatch(id, caller);
    return this.detailOf(id, caller);
  }

  async update(id: string, dto: UpdateBatchDto, caller: JwtUser) {
    const batch = await this.requireBatch(id, caller);

    const expectedUpdatedAt = this.parseExpectedUpdatedAt(dto.expectedUpdatedAt);
    const changeFields = (
      ['code', 'source', 'startedAt', 'initialCount', 'initialStage'] as const
    ).filter((field) => dto[field] !== undefined);
    if (changeFields.length === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.BAD_REQUEST,
        'Provide at least one of code, source, startedAt, initialCount, initialStage',
      );
    }

    let startedAt: Date | undefined;
    if (dto.startedAt !== undefined) {
      startedAt = this.parseStartedAt('startedAt', dto.startedAt);
    }

    const fresh = await this.lockedWrite(batch.organizationId, async (tx) => {
      const current = await this.activeBatch(batch.id, tx);
      // Every assignment and event must stay inside the batch window.
      if (
        startedAt &&
        (current.assignments.some((a) => a.startedAt < startedAt) ||
          (await this.batchEventRepository.existsOccurredBefore(
            batch.id,
            startedAt,
            tx,
          )))
      ) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'Validation failed',
          [{ field: 'startedAt', code: ErrorCode.OUT_OF_RANGE }],
        );
      }
      if (dto.code !== undefined) {
        const taken = await this.batchRepository.findByCodeIgnoringCase(
          batch.organizationId,
          dto.code,
          batch.id,
          tx,
        );
        if (taken) throw this.codeTaken();
      }
      if (current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
        throw this.staleBatch();
      }
      const updated = await this.batchRepository.update(
        batch.id,
        {
          code: dto.code,
          source: dto.source,
          startedAt,
          initialCount: dto.initialCount,
          initialStage: dto.initialStage,
        },
        expectedUpdatedAt,
        tx,
      );
      if (!updated) throw this.staleBatch();
      return current;
    });

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (dto.code !== undefined && dto.code !== fresh.code) {
      changes.code = { from: fresh.code, to: dto.code };
    }
    if (dto.source !== undefined && dto.source !== fresh.source) {
      changes.source = { from: fresh.source, to: dto.source };
    }
    if (startedAt && startedAt.getTime() !== fresh.startedAt.getTime()) {
      changes.startedAt = {
        from: fresh.startedAt.toISOString(),
        to: startedAt.toISOString(),
      };
    }
    if (
      dto.initialCount !== undefined &&
      dto.initialCount !== fresh.initialCount
    ) {
      changes.initialCount = { from: fresh.initialCount, to: dto.initialCount };
    }
    if (
      dto.initialStage !== undefined &&
      dto.initialStage !== fresh.initialStage
    ) {
      changes.initialStage = {
        from: fresh.initialStage,
        to: dto.initialStage,
      };
    }
    if (Object.keys(changes).length > 0) {
      this.adminActionLogger.log({
        action: 'batch.update',
        actorId: caller.userId,
        organizationId: batch.organizationId,
        targetId: batch.id,
        details: changes,
      });
    }
    return this.detailOf(batch.id, caller);
  }

  async close(id: string, dto: CloseBatchDto, caller: JwtUser) {
    const batch = await this.requireBatch(id, caller);

    const closedAt =
      dto.closedAt === undefined
        ? new Date()
        : this.parseDateTime('closedAt', dto.closedAt);

    await this.lockedWrite(batch.organizationId, async (tx) => {
      const fresh = await this.activeBatch(batch.id, tx);
      if (
        closedAt.getTime() <= fresh.startedAt.getTime() ||
        fresh.assignments.some((a) => closedAt.getTime() <= a.startedAt.getTime()) ||
        closedAt.getTime() > Date.now() + this.futureToleranceMs
      ) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'Validation failed',
          [{ field: 'closedAt', code: ErrorCode.OUT_OF_RANGE }],
        );
      }
      const closed = await this.batchRepository.close(
        batch.id,
        { status: dto.status, closedAt, closeNote: dto.closeNote || null },
        fresh.updatedAt,
        tx,
      );
      if (!closed) throw this.batchClosed();
    });

    this.adminActionLogger.log({
      action: 'batch.close',
      actorId: caller.userId,
      organizationId: batch.organizationId,
      targetId: batch.id,
      details: { status: dto.status, closedAt: closedAt.toISOString() },
    });
    return this.detailOf(batch.id, caller);
  }

  async reopen(id: string, caller: JwtUser) {
    const batch = await this.requireBatch(id, caller);

    await this.lockedWrite(batch.organizationId, async (tx) => {
      const fresh = await this.batchRepository.findById(batch.id, tx);
      if (!fresh) throw this.batchNotFound();
      if (fresh.status === 'active') {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'The batch is already active',
        );
      }
      const reopened = await this.batchRepository.reopen(
        batch.id,
        fresh.updatedAt,
        tx,
      );
      if (!reopened) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'The batch is already active',
        );
      }
    });

    this.adminActionLogger.log({
      action: 'batch.reopen',
      actorId: caller.userId,
      organizationId: batch.organizationId,
      targetId: batch.id,
    });
    return this.detailOf(batch.id, caller);
  }

  async addTank(id: string, dto: AddTankToBatchDto, caller: JwtUser) {
    const batch = await this.requireBatch(id, caller);
    const startedAt = this.parseAssignmentTime(
      'startedAt',
      dto.startedAt,
      batch.startedAt,
    );
    await this.assertTankAssignable(
      batch.organizationId,
      dto.tankId,
      'tankId',
    );

    const assignment = await this.lockedWrite(
      batch.organizationId,
      async (tx) => {
        await this.activeBatch(batch.id, tx);
        const occupied = await this.batchRepository.findOccupiedTankIds(
          [dto.tankId],
          startedAt,
          null,
          tx,
        );
        if (occupied.length > 0) throw this.tankOccupied(occupied);
        return this.batchRepository.addAssignment(
          { batchId: batch.id, tankId: dto.tankId, startedAt },
          batch.organizationId,
          tx,
        );
      },
    );

    this.adminActionLogger.log({
      action: 'batch.assignment_add',
      actorId: caller.userId,
      organizationId: batch.organizationId,
      targetId: batch.id,
      details: {
        assignmentId: assignment.id,
        tankId: dto.tankId,
        startedAt: startedAt.toISOString(),
      },
    });
    return this.detailOf(batch.id, caller);
  }

  async updateAssignment(
    id: string,
    assignmentId: string,
    dto: UpdateAssignmentDto,
    caller: JwtUser,
  ) {
    const batch = await this.requireBatch(id, caller);
    const expectedUpdatedAt = this.parseExpectedUpdatedAt(dto.expectedUpdatedAt);
    if (dto.startedAt === undefined && dto.endedAt === undefined) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.BAD_REQUEST,
        'Provide startedAt or endedAt',
      );
    }
    const startedAt =
      dto.startedAt === undefined
        ? undefined
        : this.parseAssignmentTime('startedAt', dto.startedAt, batch.startedAt);
    const endedAt =
      dto.endedAt === undefined
        ? undefined
        : this.parseAssignmentEnd('endedAt', dto.endedAt);

    const assignment = await this.lockedWrite(
      batch.organizationId,
      async (tx) => {
        const fresh = await this.activeBatch(batch.id, tx);
        const current = fresh.assignments.find((a) => a.id === assignmentId);
        if (!current) throw this.assignmentNotFound();
        const nextStartedAt = startedAt ?? current.startedAt;
        const nextEndedAt = endedAt !== undefined ? endedAt : current.endedAt;
        if (
          nextEndedAt !== null &&
          nextEndedAt.getTime() <= nextStartedAt.getTime()
        ) {
          throw new AppException(
            HttpStatus.BAD_REQUEST,
            ErrorCode.VALIDATION_FAILED,
            'Validation failed',
            [
              {
                field: dto.startedAt !== undefined ? 'startedAt' : 'endedAt',
                code: ErrorCode.OUT_OF_RANGE,
              },
            ],
          );
        }
        const occupied = await this.batchRepository.findOccupiedTankIds(
          [current.tankId],
          nextStartedAt,
          nextEndedAt,
          tx,
          current.id,
        );
        if (occupied.length > 0) throw this.tankOccupied(occupied);
        const updated = await this.batchRepository.updateAssignment(
          current.id,
          batch.id,
          { startedAt, endedAt },
          expectedUpdatedAt,
          batch.organizationId,
          tx,
        );
        if (!updated) throw this.staleAssignment();
        return current;
      },
    );

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (
      startedAt &&
      startedAt.getTime() !== assignment.startedAt.getTime()
    ) {
      changes.startedAt = {
        from: assignment.startedAt.toISOString(),
        to: startedAt.toISOString(),
      };
    }
    if (
      endedAt &&
      (!assignment.endedAt ||
        endedAt.getTime() !== assignment.endedAt.getTime())
    ) {
      changes.endedAt = {
        from: assignment.endedAt?.toISOString() ?? null,
        to: endedAt.toISOString(),
      };
    }
    if (Object.keys(changes).length > 0) {
      this.adminActionLogger.log({
        action: 'batch.assignment_update',
        actorId: caller.userId,
        organizationId: batch.organizationId,
        targetId: batch.id,
        details: { assignmentId: assignment.id, changes },
      });
    }
    return this.detailOf(batch.id, caller);
  }

  async deleteAssignment(
    id: string,
    assignmentId: string,
    caller: JwtUser,
  ): Promise<{ message: string }> {
    const batch = await this.requireBatch(id, caller);

    const assignment = await this.lockedWrite(
      batch.organizationId,
      async (tx) => {
        const fresh = await this.activeBatch(batch.id, tx);
        const current = fresh.assignments.find((a) => a.id === assignmentId);
        if (!current) throw this.assignmentNotFound();
        const deleted = await this.batchRepository.deleteAssignment(
          current.id,
          batch.id,
          batch.organizationId,
          tx,
        );
        if (!deleted) throw this.assignmentNotFound();
        return current;
      },
    );

    this.adminActionLogger.log({
      action: 'batch.assignment_delete',
      actorId: caller.userId,
      organizationId: batch.organizationId,
      targetId: batch.id,
      details: {
        assignmentId: assignment.id,
        tankId: assignment.tankId,
        startedAt: assignment.startedAt.toISOString(),
        endedAt: assignment.endedAt?.toISOString() ?? null,
      },
    });
    return { message: 'Assignment deleted' };
  }

  async transfer(id: string, dto: TransferBatchDto, caller: JwtUser) {
    const batch = await this.requireBatch(id, caller);
    if (dto.fromTankId === dto.toTankId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Validation failed',
        [{ field: 'fromTankId', code: ErrorCode.NOT_ALLOWED }],
      );
    }
    const at = this.parseAssignmentTime('at', dto.at, batch.startedAt);
    await this.assertTankAssignable(
      batch.organizationId,
      dto.toTankId,
      'toTankId',
    );

    const result = await this.lockedWrite(batch.organizationId, async (tx) => {
      const fresh = await this.activeBatch(batch.id, tx);
      const from = fresh.assignments.find(
        (a) => a.tankId === dto.fromTankId && a.endedAt === null,
      );
      if (!from) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'Validation failed',
          [{ field: 'fromTankId', code: ErrorCode.NOT_ALLOWED }],
        );
      }
      if (at.getTime() <= from.startedAt.getTime()) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'Validation failed',
          [{ field: 'at', code: ErrorCode.OUT_OF_RANGE }],
        );
      }
      const occupied = await this.batchRepository.findOccupiedTankIds(
        [dto.toTankId],
        at,
        null,
        tx,
      );
      if (occupied.length > 0) throw this.tankOccupied(occupied);
      const ended = await this.batchRepository.endAssignment(
        from.id,
        at,
        batch.organizationId,
        tx,
      );
      if (!ended) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'Validation failed',
          [{ field: 'fromTankId', code: ErrorCode.NOT_ALLOWED }],
        );
      }
      const created = await this.batchRepository.addAssignment(
        { batchId: batch.id, tankId: dto.toTankId, startedAt: at },
        batch.organizationId,
        tx,
      );
      return { from, created };
    });

    this.adminActionLogger.log({
      action: 'batch.transfer',
      actorId: caller.userId,
      organizationId: batch.organizationId,
      targetId: batch.id,
      details: {
        fromTankId: dto.fromTankId,
        toTankId: dto.toTankId,
        at: at.toISOString(),
        fromAssignmentId: result.from.id,
        toAssignmentId: result.created.id,
      },
    });
    return this.detailOf(batch.id, caller);
  }

  async listReadings(
    id: string,
    query: ListBatchReadingsQueryDto,
    caller: JwtUser,
  ): Promise<ReadingListResponseDto> {
    const batch = await this.requireBatch(id, caller);
    const { from, to, after } = parseReadingPageQuery(query);
    if (batch.assignments.length === 0) {
      return { items: [], nextCursor: null };
    }
    const viewer: ReadingViewer = {
      userId: caller.userId,
      canCorrect: await this.permissionResolver.hasPermission(
        caller.userId,
        'reading:create',
      ),
      editWindowMs: this.editWindowMs,
    };
    const rows = await this.readingRepository.findPageForBatch({
      organizationId: batch.organizationId,
      assignments: batch.assignments,
      tankId: query.tankId,
      from,
      to,
      after,
      order: query.order,
      take: query.limit + 1,
    });
    return toReadingPage(rows, query.limit, viewer);
  }

  // Every batch write runs in one transaction behind the organization lock,
  // so overlap checks and status checks cannot interleave.
  private async lockedWrite<T>(
    organizationId: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await this.batchRepository.lockOrganization(
        organizationId,
        tx,
      );
      if (!locked) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.NOT_FOUND,
          'Organization not found',
        );
      }
      return work(tx);
    });
  }

  private async activeBatch(
    id: string,
    tx: Prisma.TransactionClient,
  ): Promise<BatchWithRelations> {
    const batch = await this.batchRepository.findById(id, tx);
    if (!batch) throw this.batchNotFound();
    if (batch.status !== 'active') throw this.batchClosed();
    return batch;
  }

  // startedAt/at of an assignment or transfer: defaults handled by the
  // caller, bounds are the batch start, the 2020 floor and the future
  // tolerance.
  private parseAssignmentTime(
    field: string,
    raw: string | undefined,
    batchStartedAt: Date,
  ): Date {
    const errors: FieldError[] = [];
    const date =
      raw === undefined ? new Date() : this.parseBound(field, raw, errors);
    if (date && !Number.isNaN(date.getTime())) {
      if (date.getTime() < BATCH_STARTED_AT_FLOOR.getTime()) {
        errors.push({
          field,
          code: ErrorCode.OUT_OF_RANGE,
          params: { min: BATCH_STARTED_AT_FLOOR.toISOString() },
        });
      }
      if (date.getTime() < batchStartedAt.getTime()) {
        errors.push({ field, code: ErrorCode.OUT_OF_RANGE });
      }
      if (date.getTime() > Date.now() + this.futureToleranceMs) {
        errors.push({ field, code: ErrorCode.OUT_OF_RANGE });
      }
    }
    if (errors.length > 0) this.throwValidation(errors);
    return date as Date;
  }

  private parseAssignmentEnd(field: string, raw: string): Date {
    const errors: FieldError[] = [];
    const date = this.parseBound(field, raw, errors);
    if (date && date.getTime() > Date.now() + this.futureToleranceMs) {
      errors.push({ field, code: ErrorCode.OUT_OF_RANGE });
    }
    if (errors.length > 0) this.throwValidation(errors);
    return date as Date;
  }

  private async assertTankAssignable(
    organizationId: string,
    tankId: string,
    field: string,
  ) {
    const tank = await this.tankRepository.findById(tankId);
    if (!tank || tank.organizationId !== organizationId) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.TANK_NOT_FOUND,
        'Tank not found',
      );
    }
    if (!tank.isActive) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Validation failed',
        [
          {
            field,
            code: ErrorCode.NOT_ALLOWED,
            params: { tankIds: [tankId] },
          },
        ],
      );
    }
  }

  private batchNotFound() {
    return new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.BATCH_NOT_FOUND,
      'Batch not found',
    );
  }

  private assignmentNotFound() {
    return new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.ASSIGNMENT_NOT_FOUND,
      'Assignment not found',
    );
  }

  private staleAssignment() {
    return new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.STALE_ASSIGNMENT,
      'The assignment changed since it was read; fetch the batch again',
    );
  }

  private async requireBatch(
    id: string,
    caller: JwtUser,
  ): Promise<BatchWithRelations> {
    const batch = await this.batchRepository.findById(id);
    if (
      !batch ||
      (!caller.isSuperAdmin && batch.organizationId !== caller.organizationId)
    ) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.BATCH_NOT_FOUND,
        'Batch not found',
      );
    }
    return batch;
  }

  private async detailOf(
    id: string,
    caller: JwtUser,
  ): Promise<BatchDetailResponseDto> {
    const batch = await this.batchRepository.findById(id);
    if (!batch) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.BATCH_NOT_FOUND,
        'Batch not found',
      );
    }
    const [eventRows, recentEvents, viewer] = await Promise.all([
      this.batchEventRepository.findDerivedForBatches([batch.id]),
      this.batchEventRepository.findRecent(batch.id, BATCH_RECENT_EVENTS),
      this.eventViewer(caller),
    ]);
    return toBatchDetailResponse(
      batch,
      deriveBatchValues(batch, eventRows),
      recentEvents,
      viewer,
    );
  }

  async listEvents(
    id: string,
    query: ListBatchEventsQueryDto,
    caller: JwtUser,
  ): Promise<BatchEventListResponseDto> {
    const batch = await this.requireBatch(id, caller);
    const errors: FieldError[] = [];
    const after = decodePageCursor(query.cursor, errors);
    if (errors.length > 0) this.throwValidation(errors);
    const rows = await this.batchEventRepository.findPageForBatch({
      batchId: batch.id,
      after: after && { occurredAt: after.date, id: after.id },
      take: query.limit + 1,
    });
    return toBatchEventPage(rows, query.limit, await this.eventViewer(caller));
  }

  async createEvent(
    id: string,
    dto: CreateBatchEventDto,
    caller: JwtUser,
  ): Promise<CreateBatchEventResponseDto> {
    const batch = await this.requireBatch(id, caller);
    const occurredAt = this.parseAssignmentTime(
      'occurredAt',
      dto.occurredAt,
      batch.startedAt,
    );
    const payload = this.validateEventPayload(
      dto.type as BatchEventType,
      dto.payload,
    );
    const viewer = await this.eventViewer(caller);
    const sent = {
      batchId: batch.id,
      type: dto.type,
      occurredAt,
      payload,
    };

    const existing = await this.batchEventRepository.findById(dto.id);
    if (existing) {
      return this.existingEventResult(existing, sent, caller, viewer);
    }
    await this.assertEventPermission(caller, dto.type as BatchEventType);

    try {
      const outcome: {
        raced?: BatchEventWithAuthor;
        created?: BatchEventWithAuthor;
      } = await this.lockedWrite(batch.organizationId, async (tx) => {
        const fresh = await this.batchRepository.findById(batch.id, tx);
        if (!fresh) throw this.batchNotFound();
        this.assertEventTypeAllowed(fresh.status, dto.type);
        const raced = await this.batchEventRepository.findById(dto.id, tx);
        if (raced) return { raced };
        const created = await this.batchEventRepository.create(
          {
            id: dto.id,
            batchId: batch.id,
            type: dto.type,
            occurredAt,
            payload: payload as Prisma.InputJsonValue,
            createdById: caller.userId,
          },
          batch.organizationId,
          tx,
        );
        return { created };
      });
      if (outcome.raced) {
        return this.existingEventResult(outcome.raced, sent, caller, viewer);
      }
      return {
        status: 'created',
        event: toBatchEventResponse(
          outcome.created as BatchEventWithAuthor,
          viewer,
        ),
      };
    } catch (error) {
      // Two requests with the same id at once: the primary key lets one win.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const raced = await this.batchEventRepository.findById(dto.id);
        if (raced) {
          return this.existingEventResult(raced, sent, caller, viewer);
        }
      }
      throw error;
    }
  }

  async updateEvent(
    id: string,
    eventId: string,
    dto: UpdateBatchEventDto,
    caller: JwtUser,
  ): Promise<BatchEventResponseDto> {
    const batch = await this.requireBatch(id, caller);
    const expectedUpdatedAt = this.parseExpectedUpdatedAt(dto.expectedUpdatedAt);
    if (dto.occurredAt === undefined && dto.payload === undefined) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.BAD_REQUEST,
        'Provide occurredAt or payload',
      );
    }
    const occurredAt =
      dto.occurredAt === undefined
        ? undefined
        : this.parseAssignmentTime('occurredAt', dto.occurredAt, batch.startedAt);

    const event = await this.lockedWrite(batch.organizationId, async (tx) => {
      const fresh = await this.batchRepository.findById(batch.id, tx);
      if (!fresh) throw this.batchNotFound();
      const current = await this.batchEventRepository.findById(eventId, tx);
      if (
        !current ||
        current.batchId !== batch.id ||
        current.deletedAt !== null
      ) {
        throw this.eventNotFound();
      }
      if (current.createdById !== caller.userId) throw this.notAuthor();
      await this.assertEventPermission(caller, current.type as BatchEventType);
      const payload =
        dto.payload === undefined
          ? undefined
          : this.validateEventPayload(
              current.type as BatchEventType,
              dto.payload,
            );
      if (this.eventWindowClosed(current)) throw this.editWindowClosed();
      this.assertEventTypeAllowed(fresh.status, current.type);
      const updated = await this.batchEventRepository.update(
        eventId,
        batch.id,
        {
          occurredAt,
          payload: payload as Prisma.InputJsonValue | undefined,
        },
        expectedUpdatedAt,
        batch.organizationId,
        tx,
      );
      if (!updated) throw this.staleEvent();
      return updated;
    });

    return toBatchEventResponse(event, await this.eventViewer(caller));
  }

  async deleteEvent(
    id: string,
    eventId: string,
    caller: JwtUser,
  ): Promise<{ message: string }> {
    const batch = await this.requireBatch(id, caller);

    const outcome = await this.lockedWrite(batch.organizationId, async (tx) => {
      const fresh = await this.batchRepository.findById(batch.id, tx);
      if (!fresh) throw this.batchNotFound();
      const current = await this.batchEventRepository.findById(eventId, tx);
      if (
        !current ||
        current.batchId !== batch.id ||
        current.deletedAt !== null
      ) {
        throw this.eventNotFound();
      }
      const isAuthor = current.createdById === caller.userId;
      const type = current.type as BatchEventType;
      this.assertEventTypeAllowed(fresh.status, type);
      // The author deletes inside the window with the type's permission;
      // any batch:write holder deletes any event at any time (logged).
      const authorRule =
        isAuthor &&
        (await this.hasEventPermission(caller, type)) &&
        !this.eventWindowClosed(current);
      if (!authorRule) {
        const canWrite = await this.permissionResolver.hasPermission(
          caller.userId,
          'batch:write',
        );
        if (!canWrite) {
          throw isAuthor ? this.editWindowClosed() : this.notAuthor();
        }
      }
      const deleted = await this.batchEventRepository.softDelete(
        eventId,
        batch.id,
        batch.organizationId,
        tx,
      );
      if (!deleted) throw this.eventNotFound();
      return { event: current, logDelete: !authorRule };
    });

    if (outcome.logDelete) {
      this.adminActionLogger.log({
        action: 'batch.event_delete',
        actorId: caller.userId,
        organizationId: batch.organizationId,
        targetId: outcome.event.id,
        details: { batchId: batch.id, type: outcome.event.type },
      });
    }
    return { message: 'Event deleted' };
  }

  // editableUntil is per event type: the permission needed to add a type is
  // needed to change it (progress.md → Production batches → Permissions).
  private async eventViewer(caller: JwtUser): Promise<BatchEventViewer> {
    const [canCreateEvent, canSale] = await Promise.all([
      this.permissionResolver.hasPermission(
        caller.userId,
        'batch-event:create',
      ),
      this.permissionResolver.hasPermission(caller.userId, 'batch:sale'),
    ]);
    return {
      userId: caller.userId,
      canCreateEvent,
      canSale,
      editWindowMs: this.editWindowMs,
    };
  }

  private async hasEventPermission(
    caller: JwtUser,
    type: BatchEventType,
  ): Promise<boolean> {
    const key = type === 'sale' ? 'batch:sale' : 'batch-event:create';
    return this.permissionResolver.hasPermission(caller.userId, key);
  }

  private async assertEventPermission(
    caller: JwtUser,
    type: BatchEventType,
  ): Promise<void> {
    if (!(await this.hasEventPermission(caller, type))) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.PERMISSION_DENIED,
        'Missing permission',
      );
    }
  }

  private assertEventTypeAllowed(status: BatchStatus, type: string): void {
    const allowed = BATCH_EVENT_TYPES_BY_STATUS[status];
    if (!allowed.includes(type as BatchEventType)) {
      throw this.batchClosed();
    }
  }

  private eventWindowClosed(event: BatchEventWithAuthor): boolean {
    return Date.now() > event.createdAt.getTime() + this.editWindowMs;
  }

  // First write wins (same rule as the readings sync): the same id by the
  // same user is a duplicate with `identical`, by another user id_conflict;
  // a deleted id stays taken.
  private existingEventResult(
    existing: BatchEventWithAuthor,
    sent: {
      batchId: string;
      type: string;
      occurredAt: Date;
      payload: Record<string, unknown>;
    },
    caller: JwtUser,
    viewer: BatchEventViewer,
  ): CreateBatchEventResponseDto {
    if (existing.createdById !== caller.userId) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.ID_CONFLICT,
        'This event id was already used by another user',
      );
    }
    const identical =
      existing.batchId === sent.batchId &&
      existing.type === sent.type &&
      existing.occurredAt.getTime() === sent.occurredAt.getTime() &&
      canonicalJson(existing.payload) === canonicalJson(sent.payload);
    return {
      status: 'duplicate',
      identical,
      event: toBatchEventResponse(existing, viewer),
      deleted: existing.deletedAt !== null,
    };
  }

  // Payload rules per type (progress.md → Production batches → Events).
  // Returns the normalized payload that gets stored and compared.
  private validateEventPayload(
    type: BatchEventType,
    payload: Record<string, unknown>,
  ): Record<string, unknown> {
    const errors: FieldError[] = [];
    const normalized = this.normalizeEventPayload(type, payload, errors);
    if (errors.length > 0) this.throwValidation(errors);
    return normalized;
  }

  private normalizeEventPayload(
    type: BatchEventType,
    payload: Record<string, unknown>,
    errors: FieldError[],
  ): Record<string, unknown> {
    const allowedKeys: Record<BatchEventType, readonly string[]> = {
      note: ['text'],
      stage_change: ['stage'],
      count_update: ['count', 'method'],
      sale: ['count', 'buyer'],
    };
    if (Array.isArray(payload)) {
      errors.push({ field: 'payload', code: ErrorCode.INVALID_TYPE });
      return {};
    }
    for (const key of Object.keys(payload)) {
      if (!allowedKeys[type].includes(key)) {
        errors.push({ field: `payload.${key}`, code: ErrorCode.NOT_ALLOWED });
      }
    }
    switch (type) {
      case 'note': {
        const text = payload.text;
        if (text === undefined || text === null) {
          errors.push({ field: 'payload.text', code: ErrorCode.REQUIRED });
        } else if (typeof text !== 'string') {
          errors.push({ field: 'payload.text', code: ErrorCode.INVALID_TYPE });
        } else {
          const trimmed = text.trim();
          if (trimmed.length === 0) {
            errors.push({ field: 'payload.text', code: ErrorCode.REQUIRED });
          } else if (trimmed.length > BATCH_EVENT_NOTE_MAX) {
            errors.push({
              field: 'payload.text',
              code: ErrorCode.TOO_LONG,
              params: { max: BATCH_EVENT_NOTE_MAX },
            });
          } else {
            return { text: trimmed };
          }
        }
        return {};
      }
      case 'stage_change': {
        const stage = payload.stage;
        if (stage === undefined || stage === null) {
          errors.push({ field: 'payload.stage', code: ErrorCode.REQUIRED });
        } else if (
          typeof stage !== 'string' ||
          !(BATCH_STAGES as readonly string[]).includes(stage)
        ) {
          errors.push({ field: 'payload.stage', code: ErrorCode.NOT_ALLOWED });
        } else {
          return { stage };
        }
        return {};
      }
      case 'count_update':
      case 'sale': {
        const min = type === 'sale' ? 1 : 0;
        const count = payload.count;
        let countOk = false;
        if (count === undefined || count === null) {
          errors.push({ field: 'payload.count', code: ErrorCode.REQUIRED });
        } else if (typeof count !== 'number' || !Number.isInteger(count)) {
          errors.push({ field: 'payload.count', code: ErrorCode.INVALID_TYPE });
        } else if (count < min) {
          errors.push({
            field: 'payload.count',
            code: ErrorCode.OUT_OF_RANGE,
            params: { min },
          });
        } else if (count > BATCH_COUNT_MAX) {
          errors.push({
            field: 'payload.count',
            code: ErrorCode.OUT_OF_RANGE,
            params: { max: BATCH_COUNT_MAX },
          });
        } else {
          countOk = true;
        }
        if (type === 'count_update') {
          const method = payload.method;
          if (method === undefined || method === null) {
            errors.push({ field: 'payload.method', code: ErrorCode.REQUIRED });
          } else if (
            typeof method !== 'string' ||
            !(BATCH_EVENT_COUNT_METHODS as readonly string[]).includes(method)
          ) {
            errors.push({
              field: 'payload.method',
              code: ErrorCode.NOT_ALLOWED,
            });
          } else if (countOk) {
            return { count, method };
          }
          return {};
        }
        const buyer = payload.buyer;
        let buyerOk = true;
        let buyerValue: string | null = null;
        if (buyer !== undefined && buyer !== null) {
          if (typeof buyer !== 'string') {
            errors.push({ field: 'payload.buyer', code: ErrorCode.INVALID_TYPE });
            buyerOk = false;
          } else {
            const trimmed = buyer.trim();
            if (trimmed.length > BATCH_EVENT_BUYER_MAX) {
              errors.push({
                field: 'payload.buyer',
                code: ErrorCode.TOO_LONG,
                params: { max: BATCH_EVENT_BUYER_MAX },
              });
              buyerOk = false;
            } else if (trimmed.length > 0) {
              buyerValue = trimmed;
            }
          }
        }
        if (countOk && buyerOk) {
          return buyerValue === null
            ? { count }
            : { count, buyer: buyerValue };
        }
        return {};
      }
    }
  }

  private eventNotFound() {
    return new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.EVENT_NOT_FOUND,
      'Event not found',
    );
  }

  private notAuthor() {
    return new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.NOT_AUTHOR,
      'Only the author can change a batch event',
    );
  }

  private editWindowClosed() {
    return new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.EDIT_WINDOW_CLOSED,
      'The edit window of this event has closed',
    );
  }

  private staleEvent() {
    return new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.STALE_EVENT,
      'The event changed since it was read; fetch the batch again',
    );
  }

  private async assertTanksAssignable(
    organizationId: string,
    tankIds: string[],
  ) {
    const tanks = await this.tankRepository.findManyByIds(tankIds);
    const byId = new Map(tanks.map((tank) => [tank.id, tank]));
    const missing = tankIds.filter((id) => {
      const tank = byId.get(id);
      return !tank || tank.organizationId !== organizationId;
    });
    if (missing.length > 0) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.TANK_NOT_FOUND,
        'Tank not found',
      );
    }
    const inactive = tankIds.filter((id) => !byId.get(id)?.isActive);
    if (inactive.length > 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Validation failed',
        [
          {
            field: 'tankIds',
            code: ErrorCode.NOT_ALLOWED,
            params: { tankIds: inactive },
          },
        ],
      );
    }
  }

  private parseRange(query: { from?: string; to?: string }) {
    const errors: FieldError[] = [];
    const from = this.parseBound('from', query.from, errors);
    const to = this.parseBound('to', query.to, errors);
    if (from && to && from.getTime() >= to.getTime()) {
      errors.push({ field: 'to', code: ErrorCode.OUT_OF_RANGE });
    }
    if (errors.length > 0) this.throwValidation(errors);
    return { from, to };
  }

  private parseBound(
    field: string,
    value: string | undefined,
    errors: FieldError[],
  ): Date | undefined {
    if (value === undefined) return undefined;
    const date = new Date(value);
    if (!BATCH_DATETIME_FORMAT.test(value) || Number.isNaN(date.getTime())) {
      errors.push({ field, code: ErrorCode.INVALID_DATETIME });
      return undefined;
    }
    return date;
  }

  private parseStartedAt(field: string, raw: string): Date {
    const errors: FieldError[] = [];
    const date = this.parseBound(field, raw, errors);
    if (date) {
      if (date.getTime() < BATCH_STARTED_AT_FLOOR.getTime()) {
        errors.push({
          field,
          code: ErrorCode.OUT_OF_RANGE,
          params: { min: BATCH_STARTED_AT_FLOOR.toISOString() },
        });
      } else if (date.getTime() > Date.now() + this.futureToleranceMs) {
        errors.push({
          field,
          code: ErrorCode.OUT_OF_RANGE,
          params: {
            max: new Date(Date.now() + this.futureToleranceMs).toISOString(),
          },
        });
      }
    }
    if (errors.length > 0) this.throwValidation(errors);
    return date as Date;
  }

  private parseDateTime(field: string, raw: string): Date {
    const errors: FieldError[] = [];
    const date = this.parseBound(field, raw, errors);
    if (errors.length > 0) this.throwValidation(errors);
    return date as Date;
  }

  private parseExpectedUpdatedAt(raw: string): Date {
    return this.parseDateTime('expectedUpdatedAt', raw);
  }

  private throwValidation(errors: FieldError[]): never {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      'Validation failed',
      errors,
    );
  }

  private batchClosed() {
    return new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.BATCH_CLOSED,
      'The batch is closed',
    );
  }

  private codeTaken() {
    return new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.CODE_TAKEN,
      'A batch with this code already exists in the organization',
    );
  }

  private tankOccupied(tankIds: string[]) {
    return new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.TANK_OCCUPIED,
      'A tank is already assigned in this period',
      [
        {
          field: 'tankIds',
          code: ErrorCode.TANK_OCCUPIED,
          params: { tankIds },
        },
      ],
    );
  }

  private staleBatch() {
    return new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.STALE_BATCH,
      'The batch changed since it was read; fetch it again',
    );
  }
}
