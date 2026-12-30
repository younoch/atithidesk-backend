import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { UUID_SCHEMA } from '@/common/swagger/constraints';
import {
  BATCH_PAGE_DEFAULT,
  BATCH_PAGE_MAX,
  BATCH_STATUSES,
} from '../batch.constants';

export class ListBatchesQueryDto {
  @ApiPropertyOptional({
    description: 'Required for the super admin; others may only name their own',
    ...UUID_SCHEMA,
  })
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional({ enum: BATCH_STATUSES, example: 'active' })
  @IsOptional()
  @IsIn(BATCH_STATUSES)
  status?: string;

  @ApiPropertyOptional({
    description: 'Only batches with an assignment of this tank',
    ...UUID_SCHEMA,
  })
  @IsOptional()
  @IsUUID()
  tankId?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-01T00:00:00.000Z',
    description:
      'Inclusive lower bound of startedAt; ISO 8601 with a time zone (Z or ±hh:mm)',
  })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-08T00:00:00.000Z',
    description:
      'Exclusive upper bound of startedAt; ISO 8601 with a time zone; must be after from',
  })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({
    default: BATCH_PAGE_DEFAULT,
    minimum: 1,
    maximum: BATCH_PAGE_MAX,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(BATCH_PAGE_MAX)
  pageSize: number = BATCH_PAGE_DEFAULT;
}
