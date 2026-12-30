import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { UUID_SCHEMA } from '@/common/swagger/constraints';
import { BATCH_EVENT_TYPES } from '../batch.constants';
import { BatchCreatedByDto } from './batch-response.dto';
import {
  CountUpdateEventPayloadDto,
  NoteEventPayloadDto,
  SaleEventPayloadDto,
  StageChangeEventPayloadDto,
} from './batch-event-payload.dto';

@ApiExtraModels(
  NoteEventPayloadDto,
  StageChangeEventPayloadDto,
  CountUpdateEventPayloadDto,
  SaleEventPayloadDto,
)
export class BatchEventResponseDto {
  @ApiProperty(UUID_SCHEMA)
  id: string;

  @ApiProperty({ enum: BATCH_EVENT_TYPES, example: 'note' })
  type: string;

  @ApiProperty({
    format: 'date-time',
    description: 'UTC; not before the batch start',
  })
  occurredAt: string;

  @ApiProperty({
    description:
      'Which schema applies is decided by the sibling `type` field: note, stage_change, count_update or sale',
    oneOf: [
      { $ref: getSchemaPath(NoteEventPayloadDto) },
      { $ref: getSchemaPath(StageChangeEventPayloadDto) },
      { $ref: getSchemaPath(CountUpdateEventPayloadDto) },
      { $ref: getSchemaPath(SaleEventPayloadDto) },
    ],
    example: { text: 'First feeding done' },
  })
  payload: Record<string, unknown>;

  @ApiProperty({ type: () => BatchCreatedByDto })
  createdBy: BatchCreatedByDto;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  updatedAt: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'UTC. Until when the author may change it (createdAt + the edit window); null when the caller cannot edit this event. May lie in the past',
  })
  editableUntil: string | null;
}

export class BatchEventListResponseDto {
  @ApiProperty({ type: () => BatchEventResponseDto, isArray: true })
  items: BatchEventResponseDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null on the last page',
  })
  nextCursor: string | null;
}

export class CreateBatchEventResponseDto {
  @ApiProperty({ enum: ['created', 'duplicate'], example: 'created' })
  status: 'created' | 'duplicate';

  @ApiPropertyOptional({
    description:
      'Only on duplicate: whether the stored event equals what was sent',
  })
  identical?: boolean;

  @ApiProperty({ type: () => BatchEventResponseDto })
  event: BatchEventResponseDto;

  @ApiPropertyOptional({
    description:
      'Only on duplicate: the stored event was soft-deleted; its id stays taken',
  })
  deleted?: boolean;
}
