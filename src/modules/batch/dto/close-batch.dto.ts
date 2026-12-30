import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BATCH_CLOSE_NOTE_MAX,
  BATCH_STATUSES,
} from '../batch.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CloseBatchDto {
  @ApiProperty({ enum: ['completed', 'discarded'], example: 'completed' })
  @IsIn(['completed', 'discarded'])
  status: 'completed' | 'discarded';

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-20T00:00:00.000Z',
    description:
      'Defaults to now; must be after the batch start and every assignment start',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  closedAt?: string;

  @ApiPropertyOptional({ maxLength: BATCH_CLOSE_NOTE_MAX })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(BATCH_CLOSE_NOTE_MAX)
  closeNote?: string;
}
