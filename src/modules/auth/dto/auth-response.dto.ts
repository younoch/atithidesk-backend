import { ApiProperty } from '@nestjs/swagger';

export class AccessTokenResponseDto {
  @ApiProperty()
  access_token: string;
}

export class PasswordChangedResponseDto {
  @ApiProperty({ example: 'Password updated successfully' })
  message: string;

  @ApiProperty()
  access_token: string;
}

export class SessionResponseDto {
  @ApiProperty({ description: 'The session (refresh-token family) id' })
  id: string;

  @ApiProperty({ example: 'Chrome on Windows' })
  deviceName: string;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  startedAt: string;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  lastUsedAt: string;

  @ApiProperty({ description: 'True for the session of the access token used' })
  current: boolean;
}
