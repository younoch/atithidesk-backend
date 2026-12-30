import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UUID_SCHEMA } from '@/common/swagger/constraints';

export class AddTankToBatchDto {
  @ApiProperty({ ...UUID_SCHEMA, description: 'An active tank of the organization' })
  @IsUUID()
  tankId: string;

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-10T00:00:00.000Z',
    description:
      'ISO 8601 with a time zone; defaults to now; not before the batch start, not before 2020-01-01, not beyond the future tolerance',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  startedAt?: string;
}
