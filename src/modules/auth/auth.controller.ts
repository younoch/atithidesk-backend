import {
  Controller,
  Post,
  Get,
  Delete,
  Param,
  Query,
  Body,
  HttpCode,
  HttpStatus,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Request, Response, CookieOptions } from 'express';
import { AllowMustChangePassword } from '@/common/decorators/allow-must-change-password.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import type { JwtUser } from '@/common/types/jwt-user.type';
import { LoginDto } from './dto/auth.dto';
import { AuthService } from './auth.service';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { EmailEnabledGuard } from '@/common/guards/email-enabled.guard';
import { REFRESH_COOKIE_NAME } from './auth.constants';
import { refreshCookieOptions } from './refresh-cookie';
import {
  ApiAllowedWhileMustChangePassword,
  ApiEnvelope,
  ApiErrors,
  REFRESH_COOKIE_CLEARED_HEADER,
  REFRESH_COOKIE_HEADER,
} from '@/common/swagger/api-envelope';
import {
  ERRORS_PUBLIC,
  ERRORS_SESSION_TEMP_PASSWORD_OK,
} from '@/common/swagger/error-sets';
import { MessageResponseDto } from '@/common/swagger/message-response.dto';
import {
  AccessTokenResponseDto,
  SessionResponseDto,
} from './dto/auth-response.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private configService: ConfigService,
  ) {}

  @ApiEnvelope(AccessTokenResponseDto, { headers: REFRESH_COOKIE_HEADER })
  @ApiErrors(
    ...ERRORS_PUBLIC,
    'validation_failed',
    'invalid_credentials',
    'user_inactive',
    'session_limit_reached',
  )
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const tokens = await this.authService.login(
      dto.username,
      dto.password,
      dto.deviceName,
      request.headers['user-agent'],
      dto.revokeSessionId,
    );
    response.cookie(
      REFRESH_COOKIE_NAME,
      tokens.refresh_token,
      this.refreshCookieOptions(),
    );
    return { access_token: tokens.access_token };
  }
  @UseGuards(EmailEnabledGuard)
  @ApiEnvelope(MessageResponseDto)
  @ApiErrors(
    ...ERRORS_PUBLIC,
    'email_disabled',
    'validation_failed',
    'bad_request',
  )
  @Get('verify-email')
  verifyEmail(@Query() query: VerifyEmailDto) {
    return this.authService.verifyEmail(query.token);
  }

  @UseGuards(EmailEnabledGuard)
  @ApiEnvelope(MessageResponseDto, { status: 201 })
  @ApiErrors(...ERRORS_PUBLIC, 'email_disabled', 'validation_failed')
  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @UseGuards(EmailEnabledGuard)
  @ApiEnvelope(MessageResponseDto, { status: 201 })
  @ApiErrors(
    ...ERRORS_PUBLIC,
    'email_disabled',
    'validation_failed',
    'bad_request',
  )
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.newPassword);
  }

  @ApiEnvelope(AccessTokenResponseDto, { headers: REFRESH_COOKIE_HEADER })
  @ApiErrors(
    ...ERRORS_PUBLIC,
    'unauthorized',
    'user_inactive',
    'session_revoked',
  )
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('refresh-cookie')
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = (
      request.cookies as unknown as Record<string, unknown> | undefined
    )?.[REFRESH_COOKIE_NAME];
    if (typeof refreshToken !== 'string' || !refreshToken) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const tokens = await this.authService.refresh(refreshToken);
    response.cookie(
      REFRESH_COOKIE_NAME,
      tokens.refresh_token,
      this.refreshCookieOptions(),
    );
    return { access_token: tokens.access_token };
  }

  @ApiEnvelope(MessageResponseDto)
  @ApiErrors(...ERRORS_PUBLIC)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('refresh-cookie')
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = (
      request.cookies as unknown as Record<string, unknown> | undefined
    )?.[REFRESH_COOKIE_NAME];
    const result =
      typeof refreshToken === 'string' && refreshToken
        ? await this.authService.logout(refreshToken)
        : { message: 'Logged out successfully' };

    response.clearCookie(REFRESH_COOKIE_NAME, this.refreshCookieOptions(false));
    return result;
  }

  @AllowMustChangePassword()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiEnvelope(SessionResponseDto, { isArray: true })
  @ApiAllowedWhileMustChangePassword()
  @ApiErrors(...ERRORS_SESSION_TEMP_PASSWORD_OK)
  @Get('sessions')
  listSessions(@CurrentUser() currentUser: JwtUser) {
    return this.authService.listSessions(
      currentUser.userId,
      currentUser.sessionId,
    );
  }

  @AllowMustChangePassword()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiEnvelope(MessageResponseDto)
  @ApiAllowedWhileMustChangePassword()
  @ApiErrors(...ERRORS_SESSION_TEMP_PASSWORD_OK, 'not_found')
  @Delete('sessions/:id')
  revokeSession(
    @Param('id') id: string,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.authService.revokeSession(currentUser.userId, id);
  }

  @ApiEnvelope(MessageResponseDto, { headers: REFRESH_COOKIE_CLEARED_HEADER })
  @ApiErrors(...ERRORS_PUBLIC)
  @Post('refresh/logout')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('refresh-cookie')
  logoutFromRefreshRoute(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.logout(request, response);
  }

  private refreshCookieOptions(includeMaxAge = true): CookieOptions {
    return refreshCookieOptions(this.configService, includeMaxAge);
  }
}
