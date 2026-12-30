import type { BatchEventWithAuthor } from '@/common/repositories/batch-event.repository';
import { encodePageCursor } from '@/modules/reading/reading-page';
import type {
  BatchEventListResponseDto,
  BatchEventResponseDto,
} from './dto/batch-event-response.dto';

// Who is looking: decides `editableUntil` (author + the permission of the
// event's type; batch:write alone does not open the edit window).
export interface BatchEventViewer {
  userId: string;
  canCreateEvent: boolean;
  canSale: boolean;
  editWindowMs: number;
}

function canEditType(viewer: BatchEventViewer, type: string): boolean {
  return type === 'sale' ? viewer.canSale : viewer.canCreateEvent;
}

export function toBatchEventResponse(
  event: BatchEventWithAuthor,
  viewer: BatchEventViewer,
): BatchEventResponseDto {
  const mine =
    event.deletedAt === null &&
    event.createdBy.id === viewer.userId &&
    canEditType(viewer, event.type);
  return {
    id: event.id,
    type: event.type,
    occurredAt: event.occurredAt.toISOString(),
    payload: event.payload as Record<string, unknown>,
    createdBy: event.createdBy,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
    editableUntil: mine
      ? new Date(event.createdAt.getTime() + viewer.editWindowMs).toISOString()
      : null,
  };
}

export function toBatchEventPage(
  rows: BatchEventWithAuthor[],
  limit: number,
  viewer: BatchEventViewer,
): BatchEventListResponseDto {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items: items.map((row) => toBatchEventResponse(row, viewer)),
    nextCursor:
      rows.length > limit && last
        ? encodePageCursor(last.occurredAt, last.id)
        : null,
  };
}
