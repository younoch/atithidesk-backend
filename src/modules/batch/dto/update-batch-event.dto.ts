import { IsNotEmpty, IsObject, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateBatchEventDto {
  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-06T00:00:00.000Z',
    description:
      'ISO 8601 with a time zone; same bounds as on create; the type can never change',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  occurredAt?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'Validated against the stored type; send the whole payload, not a patch',
  })
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;

  @ApiProperty({
    format: 'date-time',
    description:
      'The updatedAt of the event as last read; a mismatch answers 409 stale_event',
  })
  @IsString()
  @IsNotEmpty()
  expectedUpdatedAt: string;
}
