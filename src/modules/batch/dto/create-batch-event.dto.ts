import { IsIn, IsNotEmpty, IsObject, IsString, IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { UUID_SCHEMA } from '@/common/swagger/constraints';
import { BATCH_EVENT_TYPES } from '../batch.constants';

export class CreateBatchEventDto {
  @ApiProperty({
    description: 'Client UUID; also the idempotency key',
    ...UUID_SCHEMA,
  })
  @IsUUID('4')
  id: string;

  @ApiProperty({ enum: BATCH_EVENT_TYPES, example: 'note' })
  @IsIn(BATCH_EVENT_TYPES)
  type: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-05T00:00:00.000Z',
    description:
      'ISO 8601 with a time zone; not before 2020-01-01, not beyond the future tolerance and not before the batch start',
  })
  @IsString()
  @IsNotEmpty()
  occurredAt: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description:
      'Per type: note {text}; stage_change {stage}; count_update {count, method}; sale {count, buyer?}',
    example: { text: 'First feeding done' },
  })
  @IsObject()
  payload: Record<string, unknown>;
}
