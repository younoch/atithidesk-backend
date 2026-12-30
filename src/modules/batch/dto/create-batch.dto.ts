import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UUID_SCHEMA } from '@/common/swagger/constraints';
import {
  BATCH_CODE_MAX,
  BATCH_COUNT_MAX,
  BATCH_SOURCE_MAX,
  BATCH_STAGES,
} from '../batch.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateBatchDto {
  @ApiPropertyOptional({
    example: 'B-001',
    maxLength: BATCH_CODE_MAX,
    description:
      'Optional; generated as B-001, B-002… per organization when absent. Unique per organization ignoring case',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(BATCH_CODE_MAX)
  code?: string;

  @ApiProperty({ example: 'Vannamei PL', maxLength: BATCH_SOURCE_MAX })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(BATCH_SOURCE_MAX)
  source: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-01T00:00:00.000Z',
    description: 'ISO 8601 with a time zone; not before 2020-01-01',
  })
  @IsString()
  @IsNotEmpty()
  startedAt: string;

  @ApiProperty({ minimum: 1, maximum: BATCH_COUNT_MAX, example: 50000 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(BATCH_COUNT_MAX)
  initialCount: number;

  @ApiProperty({ enum: BATCH_STAGES, example: 'nauplius' })
  @IsIn(BATCH_STAGES)
  initialStage: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    description: 'Active tanks of the organization; one open assignment each',
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('all', { each: true })
  tankIds: string[];

  @ApiPropertyOptional({
    description: 'Required for the super admin; others may only name their own',
    ...UUID_SCHEMA,
  })
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}
