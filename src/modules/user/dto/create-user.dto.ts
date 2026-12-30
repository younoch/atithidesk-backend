import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsCustomStrongPassword } from '@/common/decorators/is-strong-password.decorator';
import {
  EMAIL_SCHEMA,
  PASSWORD_SCHEMA,
  PHONE_SCHEMA,
  USERNAME_SCHEMA,
  UUID_SCHEMA,
} from '@/common/swagger/constraints';
import { ADDRESS_MAX, NAME_MAX, PASSWORD_MIN } from '@/common/validation/limits';
import {
  IsUsername,
  toLowerTrimmed,
} from '@/common/decorators/is-username.decorator';
import { IsPhone, toTrimmed } from '@/common/decorators/is-phone.decorator';

export class CreateUserDto {
  @ApiProperty({ example: 'rahim', ...USERNAME_SCHEMA })
  @IsUsername()
  username: string;

  @ApiPropertyOptional({ example: 'rahim@hatchery.example', ...EMAIL_SCHEMA })
  @IsOptional()
  @Transform(toLowerTrimmed)
  @IsEmail()
  email?: string;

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

  @ApiProperty(UUID_SCHEMA)
  @IsUUID()
  roleId: string;

  @ApiProperty({ example: 'temp1234', ...PASSWORD_SCHEMA })
  @IsString()
  @MinLength(PASSWORD_MIN)
  @IsCustomStrongPassword()
  temporaryPassword: string;

  @ApiPropertyOptional({ description: 'Super admin only', ...UUID_SCHEMA })
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}
