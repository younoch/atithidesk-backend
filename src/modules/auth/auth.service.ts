import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  HttpStatus,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { AppException } from '@/common/errors/app.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { UserService } from '../user/user.service';
import { Prisma, User } from '@prisma/client';
import { PasswordResetTokenRepository } from '@/common/repositories/password-reset-token.repository';
import { EmailService } from '@/common/email/email.service';
import { ConfigService } from '@nestjs/config';
import { RefreshTokenRepository } from '@/common/repositories/refresh-token.repository';
import { UserRepository } from '@/common/repositories/user.repository';
import { PrismaService } from '@/common/prisma/prisma.service';
import { deviceLabelFromUserAgent } from './device-label';

@Injectable()
export class AuthService {
  constructor(
    private jwtService: JwtService,
    private userService: UserService,
    private passwordResetTokenRepository: PasswordResetTokenRepository,
    private refreshTokenRepository: RefreshTokenRepository,
    private userRepository: UserRepository,
    private emailService: EmailService,
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {}

  async validateUser(username: string, password: string): Promise<User | null> {
    const user = await this.userService.findByUsernameForAuth(username);
    if (!user) return null;

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return null;

    return user;
  }

  async login(
    username: string,
    password: string,
    deviceName?: string | null,
    userAgent?: string | null,
    revokeSessionId?: string | null,
  ) {
    const user = await this.validateUser(username, password);

    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_CREDENTIALS,
        'Invalid credentials',
      );
    }
    // Checked after the password, so a wrong password never reveals the state.
    if (!user.isActive) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.USER_INACTIVE,
        'Account is deactivated',
      );
    }

    const familyId = crypto.randomUUID();
    const resolvedDeviceName =
      deviceName ?? deviceLabelFromUserAgent(userAgent);
    const payload = { email: user.email, sub: user.id, sid: familyId };
    const maxSessions = this.configService.getOrThrow<number>(
      'maxSessionsPerUser',
    );
    // Up to MAX_SESSIONS_PER_USER devices per account. The user row lock
    // serializes concurrent logins, so two simultaneous logins cannot both
    // slip past the limit.
    const refreshToken = await this.prisma.$transaction(async (tx) => {
      await this.userRepository.lockById(user.id, tx);
      const sessions = this.sessionSummaries(
        await this.refreshTokenRepository.findActiveByUser(user.id, tx),
      );
      if (sessions.length >= maxSessions) {
        if (revokeSessionId) {
          if (!sessions.some((session) => session.id === revokeSessionId)) {
            throw new AppException(
              HttpStatus.BAD_REQUEST,
              ErrorCode.VALIDATION_FAILED,
              'Validation failed',
              [
                {
                  field: 'revokeSessionId',
                  code: ErrorCode.NOT_ALLOWED,
                },
              ],
            );
          }
          await this.refreshTokenRepository.revokeFamily(revokeSessionId, tx);
        } else {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.SESSION_LIMIT_REACHED,
            'Session limit reached',
            [
              {
                field: 'sessions',
                code: ErrorCode.SESSION_LIMIT_REACHED,
                params: { limit: maxSessions, sessions },
              },
            ],
          );
        }
      }
      return this.issueRefreshToken(user.id, familyId, tx, {
        deviceName: resolvedDeviceName,
        sessionStartedAt: new Date(),
      });
    });

    return {
      access_token: this.jwtService.sign(payload),
      refresh_token: refreshToken.rawToken,
    };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    sessionId?: string | null,
  ) {
    const familyId = crypto.randomUUID();
    const { user, refreshToken } = await this.prisma.$transaction(
      async (tx) => {
        const user = await this.userService.updatePassword(
          userId,
          currentPassword,
          newPassword,
          tx,
        );
        // The new session keeps the caller's device label; the session
        // itself starts now.
        const deviceName = sessionId
          ? await this.refreshTokenRepository.findDeviceNameInFamily(
              sessionId,
              tx,
            )
          : null;
        // Every older session ends; the caller gets a fresh pair.
        await this.refreshTokenRepository.revokeAllForUser(userId, tx);
        const refreshToken = await this.issueRefreshToken(
          userId,
          familyId,
          tx,
          { deviceName, sessionStartedAt: new Date() },
        );
        return { user, refreshToken };
      },
    );

    return {
      message: 'Password updated successfully',
      access_token: this.jwtService.sign({
        email: user.email,
        sub: user.id,
        sid: familyId,
      }),
      refresh_token: refreshToken.rawToken,
    };
  }

  async verifyEmail(token: string): Promise<{ message: string }> {
    return this.userService.verifyEmail(token);
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const genericMessage = {
      message: 'If this email exists, a reset link has been sent',
    };

    const user = await this.userService.findByEmail(email);
    if (!user) {
      return genericMessage; // enumeration prevention — একই response
    }

    const token = crypto.randomBytes(32).toString('base64url');
    const expirationMinutes = this.configService.get<number>(
      'PASSWORD_RESET_EXPIRATION',
      15,
    );
    const expiresAt = new Date(Date.now() + expirationMinutes * 60 * 1000);

    await this.passwordResetTokenRepository.create(user.id, token, expiresAt);

    const resetLink = `${this.configService.get<string>('APP_URL')}/auth/reset-password?token=${token}`;
    await this.emailService.sendMail(
      email,
      'Reset your password',
      `Your password reset link: ${resetLink}`,
    );

    return genericMessage;
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const resetToken =
      await this.passwordResetTokenRepository.findByToken(token);

    if (!resetToken) {
      throw new BadRequestException('Invalid or expired reset link');
    }
    if (resetToken.used) {
      throw new BadRequestException('This reset link has already been used');
    }
    if (resetToken.expiresAt < new Date()) {
      throw new BadRequestException('This reset link has expired');
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await this.userService.setPassword(resetToken.userId, hashedPassword);
    await this.refreshTokenRepository.revokeAllForUser(resetToken.userId);
    await this.passwordResetTokenRepository.markUsed(resetToken.id);

    return { message: 'Password reset successfully' };
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async issueRefreshToken(
    userId: string,
    familyId: string,
    tx?: Prisma.TransactionClient,
    session?: { deviceName?: string | null; sessionStartedAt?: Date },
  ): Promise<{ id: string; rawToken: string }> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const hashedToken = this.hashToken(rawToken);
    const ttlMs = this.configService.getOrThrow<number>('refreshTokenTtlMs');
    const expiresAt = new Date(Date.now() + ttlMs);

    const row = await this.refreshTokenRepository.create(
      userId,
      hashedToken,
      expiresAt,
      familyId,
      tx,
      session,
    );
    return { id: row.id, rawToken };
  }

  async refresh(rawToken: string) {
    const hashedToken = this.hashToken(rawToken);
    const stored =
      await this.refreshTokenRepository.findByHashedToken(hashedToken);

    if (!stored || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.userService.findById(stored.userId);
    if (!user) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (!user.isActive) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.USER_INACTIVE,
        'Account is deactivated',
      );
    }

    const graceMs = this.configService.getOrThrow<number>('refreshGraceMs');

    // Every session_revoked outcome is decided inside the transaction and
    // returned as null, so a family revoke is committed, not rolled back.
    const issued = await this.prisma.$transaction(async (tx) => {
      const rotated =
        !stored.revoked &&
        (await this.refreshTokenRepository.revokeIfActive(stored.id, tx)) === 1;

      if (rotated) {
        const child = await this.issueRefreshToken(
          user.id,
          stored.familyId,
          tx,
          {
            deviceName: stored.deviceName,
            sessionStartedAt: stored.sessionStartedAt,
          },
        );
        await this.refreshTokenRepository.setReplacedBy(
          stored.id,
          child.id,
          tx,
        );
        return child;
      }

      // Already revoked: by an earlier rotation, a takeover, or a concurrent
      // request that won the race a moment ago.
      const current = await this.refreshTokenRepository.findByHashedToken(
        hashedToken,
        tx,
      );
      const successor = current?.replacedBy;
      const inGrace =
        !!successor &&
        !successor.revoked &&
        Date.now() - successor.createdAt.getTime() < graceMs;

      if (!current || !inGrace) {
        // Reuse outside the grace window: end the whole family.
        await this.refreshTokenRepository.revokeFamily(stored.familyId, tx);
        return null;
      }

      // Grace is single-use. A second attempt does not revoke the family,
      // because that would log out the client that already succeeded.
      const claimed = await this.refreshTokenRepository.claimGrace(
        current.id,
        tx,
      );
      if (claimed === 0) return null;

      return this.issueRefreshToken(user.id, current.familyId, tx, {
        deviceName: current.deviceName,
        sessionStartedAt: current.sessionStartedAt,
      });
    });

    if (!issued) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.SESSION_REVOKED,
        'Session has ended',
      );
    }

    const payload = {
      email: user.email,
      sub: user.id,
      sid: stored.familyId,
    };
    return {
      access_token: this.jwtService.sign(payload),
      refresh_token: issued.rawToken,
    };
  }

  // One entry per active session (family): the newest token's createdAt is
  // the last use, rows arrive newest first so the first row of a family wins.
  private sessionSummaries(
    rows: {
      familyId: string;
      deviceName: string | null;
      sessionStartedAt: Date;
      createdAt: Date;
    }[],
  ) {
    const seen = new Set<string>();
    const sessions = [];
    for (const row of rows) {
      if (seen.has(row.familyId)) {
        continue;
      }
      seen.add(row.familyId);
      sessions.push({
        id: row.familyId,
        deviceName: row.deviceName ?? 'Unknown device',
        startedAt: row.sessionStartedAt,
        lastUsedAt: row.createdAt,
      });
    }
    return sessions;
  }

  async listSessions(userId: string, sessionId: string | null) {
    const rows = await this.refreshTokenRepository.findActiveByUser(userId);
    return this.sessionSummaries(rows).map((session) => ({
      ...session,
      current: session.id === sessionId,
    }));
  }

  async revokeSession(userId: string, familyId: string) {
    const active = await this.refreshTokenRepository.findActiveInFamily(
      userId,
      familyId,
    );
    if (!active) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOT_FOUND,
        'Session not found',
      );
    }
    await this.refreshTokenRepository.revokeFamily(familyId);
    return { message: 'Session revoked' };
  }

  async logout(rawToken: string): Promise<{ message: string }> {
    const hashedToken = this.hashToken(rawToken);
    const stored =
      await this.refreshTokenRepository.findByHashedToken(hashedToken);

    if (stored) {
      await this.refreshTokenRepository.revokeFamily(stored.familyId);
    }

    return { message: 'Logged out successfully' };
  }
}
