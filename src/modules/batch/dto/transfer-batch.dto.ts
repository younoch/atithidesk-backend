import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UUID_SCHEMA } from '@/common/swagger/constraints';

export class TransferBatchDto {
  @ApiProperty({
    ...UUID_SCHEMA,
    description: 'A tank with an open assignment of this batch',
  })
  @IsUUID()
  fromTankId: string;

  @ApiProperty({
    ...UUID_SCHEMA,
    description: 'An active tank of the organization, different from fromTankId',
  })
  @IsUUID()
  toTankId: string;

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-15T00:00:00.000Z',
    description:
      'ISO 8601 with a time zone; defaults to now; after the open assignment start, not beyond the future tolerance',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  at?: string;
}
