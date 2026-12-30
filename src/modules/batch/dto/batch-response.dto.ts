import { ApiProperty } from '@nestjs/swagger';
import { UUID_SCHEMA } from '@/common/swagger/constraints';
import { BATCH_STATUSES, BATCH_STAGES } from '../batch.constants';
import { BatchEventResponseDto } from './batch-event-response.dto';

export class BatchCreatedByDto {
  @ApiProperty(UUID_SCHEMA)
  id: string;

  @ApiProperty({ example: 'rahim' })
  username: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;
}

export class BatchResponseDto {
  @ApiProperty(UUID_SCHEMA)
  id: string;

  @ApiProperty({ example: 'B-001', maxLength: 30 })
  code: string;

  @ApiProperty({ example: 'Vannamei PL' })
  source: string;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  startedAt: string;

  @ApiProperty({ minimum: 1 })
  initialCount: number;

  @ApiProperty({ enum: BATCH_STAGES, example: 'nauplius' })
  initialStage: string;

  @ApiProperty({ enum: BATCH_STATUSES, example: 'active' })
  status: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  closedAt: string | null;

  @ApiProperty({ type: String, nullable: true })
  closeNote: string | null;

  @ApiProperty({ type: () => BatchCreatedByDto })
  createdBy: BatchCreatedByDto;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  updatedAt: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Tanks with an open assignment',
  })
  openTankIds: string[];

  @ApiProperty({ enum: BATCH_STAGES, example: 'nauplius' })
  currentStage: string;

  @ApiProperty({ minimum: 0 })
  currentCount: number;

  @ApiProperty({ minimum: 0 })
  soldCount: number;

  @ApiProperty({
    description:
      '(currentCount + soldCount) / initialCount * 100, one decimal, not clamped',
    example: 100,
  })
  survivalPercent: number;
}

export class BatchAssignmentResponseDto {
  @ApiProperty(UUID_SCHEMA)
  id: string;

  @ApiProperty(UUID_SCHEMA)
  tankId: string;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  startedAt: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'UTC; null while the assignment is open',
  })
  endedAt: string | null;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  updatedAt: string;
}

export class BatchDetailResponseDto extends BatchResponseDto {
  @ApiProperty({ type: () => BatchAssignmentResponseDto, isArray: true })
  assignments: BatchAssignmentResponseDto[];

  @ApiProperty({
    type: () => BatchEventResponseDto,
    isArray: true,
    description: 'The last 20 events, newest first; same item shape as GET /batches/{id}/events',
  })
  recentEvents: BatchEventResponseDto[];
}
