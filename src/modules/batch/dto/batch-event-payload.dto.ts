import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BATCH_COUNT_MAX,
  BATCH_EVENT_BUYER_MAX,
  BATCH_EVENT_COUNT_METHODS,
  BATCH_EVENT_NOTE_MAX,
  BATCH_STAGES,
} from '../batch.constants';

// Documentation-only shapes of BatchEvent.payload per type; runtime
// validation stays in BatchService.normalizeEventPayload.

export class NoteEventPayloadDto {
  @ApiProperty({
    minLength: 1,
    maxLength: BATCH_EVENT_NOTE_MAX,
    example: 'First feeding done',
  })
  text: string;
}

export class StageChangeEventPayloadDto {
  @ApiProperty({ enum: BATCH_STAGES, example: 'zoea' })
  stage: string;
}

export class CountUpdateEventPayloadDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: BATCH_COUNT_MAX,
    example: 50000,
  })
  count: number;

  @ApiProperty({ enum: BATCH_EVENT_COUNT_METHODS, example: 'sample' })
  method: string;
}

export class SaleEventPayloadDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: BATCH_COUNT_MAX,
    example: 2000,
  })
  count: number;

  @ApiPropertyOptional({
    maxLength: BATCH_EVENT_BUYER_MAX,
    example: 'Local buyer',
    description: 'Optional; trimmed, empty becomes absent',
  })
  buyer?: string;
}
