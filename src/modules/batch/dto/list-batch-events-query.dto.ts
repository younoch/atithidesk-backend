import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ORG_READINGS_PAGE_DEFAULT, ORG_READINGS_PAGE_MAX } from '@/modules/reading/reading.constants';

export class ListBatchEventsQueryDto {
  @ApiPropertyOptional({
    default: ORG_READINGS_PAGE_DEFAULT,
    minimum: 1,
    maximum: ORG_READINGS_PAGE_MAX,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ORG_READINGS_PAGE_MAX)
  limit: number = ORG_READINGS_PAGE_DEFAULT;

  @ApiPropertyOptional({
    description:
      'The nextCursor of the previous page, unchanged; newest first by occurredAt, ties by id',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}
