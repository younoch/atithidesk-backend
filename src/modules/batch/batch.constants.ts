import { PAGE_SIZE_MAX } from '@/common/validation/limits';

export const BATCH_CODE_MAX = 30;
export const BATCH_SOURCE_MAX = 100;
export const BATCH_CLOSE_NOTE_MAX = 500;
export const BATCH_PAGE_DEFAULT = 10;
export const BATCH_PAGE_MAX = PAGE_SIZE_MAX;

// Server constant, extendable (progress.md → Production batches → Model).
export const BATCH_STAGES = [
  'nauplius',
  'zoea',
  'mysis',
  'pl',
  'other',
] as const;
export type BatchStage = (typeof BATCH_STAGES)[number];

export const BATCH_STATUSES = ['active', 'completed', 'discarded'] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export const BATCH_STARTED_AT_FLOOR = new Date('2020-01-01T00:00:00.000Z');

export const BATCH_EVENT_TYPES = [
  'note',
  'stage_change',
  'count_update',
  'sale',
] as const;
export type BatchEventType = (typeof BATCH_EVENT_TYPES)[number];

export const BATCH_EVENT_NOTE_MAX = 500;
export const BATCH_EVENT_BUYER_MAX = 100;
export const BATCH_COUNT_MAX = 1_000_000_000;
export const BATCH_EVENT_COUNT_METHODS = [
  'sample',
  'estimate',
  'harvest',
] as const;
export type BatchEventCountMethod =
  (typeof BATCH_EVENT_COUNT_METHODS)[number];

// Types allowed per batch status for add, edit and delete
// (progress.md → Production batches → Events).
export const BATCH_EVENT_TYPES_BY_STATUS: Record<
  BatchStatus,
  readonly BatchEventType[]
> = {
  active: BATCH_EVENT_TYPES,
  completed: ['note', 'sale'],
  discarded: ['note'],
};

export const BATCH_RECENT_EVENTS = 20;

// ISO 8601 datetime with a time zone (same shape as recordedAt).
export const BATCH_DATETIME_FORMAT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
