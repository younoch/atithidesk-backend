import { IsNotEmpty, IsOptional, IsString, ValidateIf } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateAssignmentDto {
  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-10T00:00:00.000Z',
    description:
      'ISO 8601 with a time zone; not before the batch start; the effective interval must not overlap the tank',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  startedAt?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    example: '2026-12-20T00:00:00.000Z',
    description:
      'ISO 8601 with a time zone; release = set endedAt; must be after the effective startedAt and not beyond the future tolerance; cannot be null',
  })
  @ValidateIf((dto: UpdateAssignmentDto) => dto.endedAt !== undefined)
  @IsString()
  @IsNotEmpty()
  endedAt?: string;

  @ApiProperty({
    format: 'date-time',
    description:
      'The updatedAt of the assignment as last read; a mismatch answers 409 stale_assignment',
  })
  @IsString()
  @IsNotEmpty()
  expectedUpdatedAt: string;
}
