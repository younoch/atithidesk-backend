import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  Length,
  Matches,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { LOGIN_PASSWORD_MIN } from '@/common/validation/limits';
import { DEVICE_NAME_MAX } from '../auth.constants';

const toLowerTrimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const toTrimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// No C0/C1 control characters or DEL.
// eslint-disable-next-line no-control-regex
const NO_CONTROL_CHARS = /^[^\x00-\x1F\x7F-\x9F]*$/;
export class LoginDto {
  @ApiProperty({ example: 'admin' })
  @Transform(toLowerTrimmed)
  @IsString()
  @IsNotEmpty()
  username: string;

  @ApiProperty({ example: 'test1234', minLength: LOGIN_PASSWORD_MIN })
  @IsString()
  @MinLength(LOGIN_PASSWORD_MIN)
  password: string;

  @ApiProperty({
    required: false,
    maxLength: DEVICE_NAME_MAX,
    example: 'Office desktop',
    description:
      'Label of the device starting the session; derived from the User-Agent when absent',
  })
  @IsOptional()
  @Transform(toTrimmed)
  @IsString()
  @Length(1, DEVICE_NAME_MAX)
  @Matches(NO_CONTROL_CHARS)
  deviceName?: string;

  @ApiProperty({
    required: false,
    format: 'uuid',
    description:
      'Session id (from GET /auth/sessions) to end so this login can proceed when the session limit is reached',
  })
  @IsOptional()
  @IsUUID()
  revokeSessionId?: string;
}
