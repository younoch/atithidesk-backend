import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PHONE_SCHEMA, UUID_SCHEMA } from '@/common/swagger/constraints';
import { ADDRESS_MAX, NAME_MAX } from '@/common/validation/limits';
import { IsPhone, toTrimmed } from '@/common/decorators/is-phone.decorator';

export class UpdateUserDto {
  @ApiPropertyOptional(UUID_SCHEMA)
  @IsOptional()
  @IsUUID()
  roleId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'Rahim Uddin', maxLength: NAME_MAX })
  @IsOptional()
  @IsString()
  @MaxLength(NAME_MAX)
  name?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '+8801712345678',
    ...PHONE_SCHEMA,
  })
  @IsOptional()
  @IsPhone()
  phone?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'House 12, Road 5',
    maxLength: ADDRESS_MAX,
  })
  @IsOptional()
  @Transform(toTrimmed)
  @IsString()
  @MaxLength(ADDRESS_MAX)
  address?: string | null;
}
