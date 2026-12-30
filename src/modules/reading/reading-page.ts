import { HttpStatus } from '@nestjs/common';
import { Reading } from '@prisma/client';
import { AppException, FieldError } from '@/common/errors/app.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { RECORDED_AT_FORMAT } from './reading.constants';
import type { ReadingWithAuthor } from '@/common/repositories/reading.repository';
import { toReadingResponse, type ReadingViewer } from './reading.mapper';
import type { ReadingListResponseDto } from './dto/reading-response.dto';

export interface ReadingPageQuery {
  from?: string;
  to?: string;
  cursor?: string;
}

export interface ReadingPageParams {
  from?: Date;
  to?: Date;
  after?: { recordedAt: Date; id: string };
}

// Shared by GET /readings*, GET /batches/{id}/readings: from/to on
// recordedAt, keyset cursor, limit handled by the caller.
export function parseReadingPageQuery(
  query: ReadingPageQuery,
): ReadingPageParams {
  const errors: FieldError[] = [];
  const from = parseBound('from', query.from, errors);
  const to = parseBound('to', query.to, errors);
  const after = decodeReadingCursor(query.cursor, errors);
  if (from && to && from >= to) {
    errors.push({ field: 'to', code: ErrorCode.OUT_OF_RANGE });
  }
  if (errors.length > 0) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      'Validation failed',
      errors,
    );
  }
  return { from, to, after };
}

export function toReadingPage(
  rows: ReadingWithAuthor[],
  limit: number,
  viewer: ReadingViewer,
): ReadingListResponseDto {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items: items.map((row) => toReadingResponse(row, viewer)),
    nextCursor:
      rows.length > limit && last ? encodeReadingCursor(last) : null,
  };
}

function parseBound(
  field: string,
  value: string | undefined,
  errors: FieldError[],
): Date | undefined {
  if (value === undefined) return undefined;
  const date = new Date(value);
  if (!RECORDED_AT_FORMAT.test(value) || Number.isNaN(date.getTime())) {
    errors.push({ field, code: ErrorCode.INVALID_DATETIME });
    return undefined;
  }
  return date;
}

export function encodePageCursor(date: Date, id: string): string {
  return Buffer.from(
    JSON.stringify([date.toISOString(), id]),
  ).toString('base64url');
}

export function decodePageCursor(
  cursor: string | undefined,
  errors: FieldError[],
): { date: Date; id: string } | undefined {
  if (cursor === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    );
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string'
    ) {
      const date = new Date(parsed[0]);
      if (!Number.isNaN(date.getTime())) {
        return { date, id: parsed[1] };
      }
    }
  } catch {
    // falls through to the error below
  }
  errors.push({ field: 'cursor', code: ErrorCode.INVALID_FORMAT });
  return undefined;
}

export function encodeReadingCursor(reading: Reading): string {
  return encodePageCursor(reading.recordedAt, reading.id);
}

export function decodeReadingCursor(
  cursor: string | undefined,
  errors: FieldError[],
): { recordedAt: Date; id: string } | undefined {
  const decoded = decodePageCursor(cursor, errors);
  return decoded && { recordedAt: decoded.date, id: decoded.id };
}
