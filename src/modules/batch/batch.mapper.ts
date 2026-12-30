import type { BatchWithRelations } from '@/common/repositories/batch.repository';
import type { BatchEventWithAuthor } from '@/common/repositories/batch-event.repository';
import type { BatchDerivedValues } from './batch-derived';
import {
  toBatchEventResponse,
  type BatchEventViewer,
} from './batch-event.mapper';
import type {
  BatchDetailResponseDto,
  BatchResponseDto,
} from './dto/batch-response.dto';

export function toBatchResponse(
  batch: BatchWithRelations,
  derived: BatchDerivedValues,
): BatchResponseDto {
  return {
    id: batch.id,
    code: batch.code,
    source: batch.source,
    startedAt: batch.startedAt.toISOString(),
    initialCount: batch.initialCount,
    initialStage: batch.initialStage,
    status: batch.status,
    closedAt: batch.closedAt?.toISOString() ?? null,
    closeNote: batch.closeNote,
    createdBy: batch.createdBy,
    createdAt: batch.createdAt.toISOString(),
    updatedAt: batch.updatedAt.toISOString(),
    openTankIds: batch.assignments
      .filter((assignment) => assignment.endedAt === null)
      .map((assignment) => assignment.tankId),
    ...derived,
  };
}

export function toBatchDetailResponse(
  batch: BatchWithRelations,
  derived: BatchDerivedValues,
  recentEvents: BatchEventWithAuthor[],
  viewer: BatchEventViewer,
): BatchDetailResponseDto {
  return {
    ...toBatchResponse(batch, derived),
    assignments: batch.assignments.map((assignment) => ({
      id: assignment.id,
      tankId: assignment.tankId,
      startedAt: assignment.startedAt.toISOString(),
      endedAt: assignment.endedAt?.toISOString() ?? null,
      updatedAt: assignment.updatedAt.toISOString(),
    })),
    recentEvents: recentEvents.map((event) =>
      toBatchEventResponse(event, viewer),
    ),
  };
}
