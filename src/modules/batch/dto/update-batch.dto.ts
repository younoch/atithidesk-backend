import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BATCH_CODE_MAX,
  BATCH_COUNT_MAX,
  BATCH_SOURCE_MAX,
  BATCH_STAGES,
} from '../batch.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateBatchDto {
  @ApiPropertyOptional({
    example: 'B-001',
    maxLength: BATCH_CODE_MAX,
    description: 'Unique per organization ignoring case',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(BATCH_CODE_MAX)
  code?: string;

  @ApiPropertyOptional({ example: 'Vannamei PL', maxLength: BATCH_SOURCE_MAX })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(BATCH_SOURCE_MAX)
  source?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-01T00:00:00.000Z',
    description:
      'ISO 8601 with a time zone; must leave every assignment inside the batch window',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  startedAt?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: BATCH_COUNT_MAX })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(BATCH_COUNT_MAX)
  initialCount?: number;

  @ApiPropertyOptional({ enum: BATCH_STAGES })
  @IsOptional()
  @IsIn(BATCH_STAGES)
  initialStage?: string;

  @ApiProperty({
    format: 'date-time',
    description:
      'The updatedAt of the batch as last read; a mismatch answers 409 stale_batch',
  })
  @IsString()
  @IsNotEmpty()
  expectedUpdatedAt: string;
}
