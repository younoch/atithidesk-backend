import * as bcrypt from 'bcrypt';
import { UserService } from '@/modules/user/user.service';
import { AuthService } from './auth.service';
import { JwtService } from '@nestjs/jwt';
import { PasswordResetTokenRepository } from '@/common/repositories/password-reset-token.repository';
import { RefreshTokenRepository } from '@/common/repositories/refresh-token.repository';
import { UserRepository } from '@/common/repositories/user.repository';
import { EmailService } from '@/common/email/email.service';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/common/prisma/prisma.service';
import { AppException } from '@/common/errors/app.exception';
import { ErrorCode } from '@/common/errors/error-codes';

const LOGIN_PASSWORD = 'password123';
const loginUser = {
  id: 'user-id',
  email: 'user@example.com',
  isActive: true,
  password: bcrypt.hashSync(LOGIN_PASSWORD, 4),
};

describe('AuthService', () => {
  it('should be defined', () => {
    expect(AuthService).toBeDefined();
  });

  interface StoredToken {
    id: string;
    userId: string;
    familyId: string;
    revoked: boolean;
    expiresAt: Date;
    replacedBy: { revoked: boolean; createdAt: Date } | null;
    deviceName?: string | null;
    sessionStartedAt?: Date;
  }

  function makeService(
    stored?: StoredToken,
    options?: { maxSessionsPerUser?: number },
  ) {
    const refreshTokenRepository = {
      findByHashedToken: jest
        .fn()
        .mockImplementation(() => Promise.resolve(stored)),
      revokeIfActive: jest.fn().mockImplementation(() => {
        if (!stored || stored.revoked) return Promise.resolve(0);
        stored.revoked = true;
        return Promise.resolve(1);
      }),
      create: jest.fn().mockResolvedValue({ id: 'new-id' }),
      setReplacedBy: jest.fn().mockResolvedValue(undefined),
      revokeFamily: jest.fn().mockResolvedValue({ count: 1 }),
      revokeAllForUser: jest.fn().mockResolvedValue({ count: 1 }),
      claimGrace: jest.fn().mockResolvedValue(0),
      findActiveByUser: jest.fn().mockResolvedValue([]),
      findActiveInFamily: jest.fn().mockResolvedValue(null),
      findDeviceNameInFamily: jest.fn().mockResolvedValue(null),
    };
    const userRepository = {
      lockById: jest.fn().mockResolvedValue(true),
    };
    const prisma = {
      $transaction: jest
        .fn()
        .mockImplementation((work: (tx: unknown) => unknown) => work({})),
    };
    const configValues: Record<string, number> = {
      refreshGraceMs: 30000,
      refreshTokenTtlMs: 60000,
      maxSessionsPerUser: options?.maxSessionsPerUser ?? 3,
    };
    const jwtService = {
      sign: jest.fn().mockReturnValue('access-token'),
    };
    const userService = {
      findById: jest.fn().mockResolvedValue({
        id: 'user-id',
        email: 'user@example.com',
        isActive: true,
      }),
      findByUsernameForAuth: jest.fn().mockResolvedValue(loginUser),
      updatePassword: jest.fn().mockResolvedValue({
        id: 'user-id',
        email: 'user@example.com',
      }),
    };
    const service = new AuthService(
      jwtService as unknown as JwtService,
      userService as unknown as UserService,
      {} as PasswordResetTokenRepository,
      refreshTokenRepository as unknown as RefreshTokenRepository,
      userRepository as unknown as UserRepository,
      {} as EmailService,
      {
        getOrThrow: jest.fn().mockImplementation((key: string) => configValues[key]),
      } as unknown as ConfigService,
      prisma as unknown as PrismaService,
    );
    return {
      service,
      refreshTokenRepository,
      jwtService,
      userService,
      userRepository,
    };
  }

  function activeSessionRows(familyIds: string[]) {
    const startedAt = new Date('2026-12-20T08:00:00.000Z');
    return familyIds.map((familyId, index) => ({
      familyId,
      deviceName: `Device ${index + 1}`,
      sessionStartedAt: startedAt,
      createdAt: new Date(Date.now() - index * 60_000),
    }));
  }

  type CreateCall = [
    string,
    string,
    Date,
    string,
    unknown,
    { deviceName: string | null; sessionStartedAt?: Date },
  ];

  function lastCreateCall(mock: jest.Mock): CreateCall {
    const calls = mock.mock.calls as unknown as CreateCall[];
    return calls[calls.length - 1];
  }

  it('rotates a refresh token once and ends the family when it is reused', async () => {
    const stored = {
      id: 'old-id',
      userId: 'user-id',
      familyId: 'family-id',
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
      replacedBy: null,
    };
    const { service, refreshTokenRepository } = makeService(stored);

    await expect(service.refresh('old-refresh-token')).resolves.toMatchObject({
      access_token: 'access-token',
    });
    await expect(service.refresh('old-refresh-token')).rejects.toBeInstanceOf(
      AppException,
    );
    expect(refreshTokenRepository.revokeIfActive).toHaveBeenCalledTimes(1);
    expect(refreshTokenRepository.revokeFamily).toHaveBeenCalledWith(
      'family-id',
      expect.anything(),
    );
  });

  it('accepts a just-rotated token once inside the grace window', async () => {
    const stored = {
      id: 'old-id',
      userId: 'user-id',
      familyId: 'family-id',
      revoked: true,
      expiresAt: new Date(Date.now() + 60_000),
      replacedBy: { revoked: false, createdAt: new Date() },
    };
    const { service, refreshTokenRepository } = makeService(stored);
    refreshTokenRepository.claimGrace.mockResolvedValueOnce(1);

    await expect(service.refresh('old-refresh-token')).resolves.toMatchObject({
      access_token: 'access-token',
    });
    await expect(service.refresh('old-refresh-token')).rejects.toBeInstanceOf(
      AppException,
    );
    expect(refreshTokenRepository.revokeFamily).not.toHaveBeenCalled();
  });

  it('copies deviceName and sessionStartedAt to the rotated child', async () => {
    const sessionStartedAt = new Date('2026-12-01T00:00:00.000Z');
    const stored = {
      id: 'old-id',
      userId: 'user-id',
      familyId: 'family-id',
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
      replacedBy: null,
      deviceName: 'Office PC',
      sessionStartedAt,
    };
    const { service, refreshTokenRepository } = makeService(stored);

    await service.refresh('old-refresh-token');

    expect(refreshTokenRepository.create).toHaveBeenCalledWith(
      'user-id',
      expect.any(String),
      expect.any(Date),
      'family-id',
      expect.anything(),
      { deviceName: 'Office PC', sessionStartedAt },
    );
  });

  it('copies deviceName and sessionStartedAt on the grace path', async () => {
    const sessionStartedAt = new Date('2026-12-01T00:00:00.000Z');
    const stored = {
      id: 'old-id',
      userId: 'user-id',
      familyId: 'family-id',
      revoked: true,
      expiresAt: new Date(Date.now() + 60_000),
      replacedBy: { revoked: false, createdAt: new Date() },
      deviceName: 'Field phone',
      sessionStartedAt,
    };
    const { service, refreshTokenRepository } = makeService(stored);
    refreshTokenRepository.claimGrace.mockResolvedValueOnce(1);

    await service.refresh('old-refresh-token');

    expect(refreshTokenRepository.create).toHaveBeenCalledWith(
      'user-id',
      expect.any(String),
      expect.any(Date),
      'family-id',
      expect.anything(),
      { deviceName: 'Field phone', sessionStartedAt },
    );
  });

  it('stores the given deviceName on login and puts the family id in the token', async () => {
    const { service, refreshTokenRepository, jwtService } = makeService();

    await service.login('user', LOGIN_PASSWORD, 'Office PC', 'ignored');

    // Below the limit nothing is revoked: older sessions survive.
    expect(refreshTokenRepository.revokeAllForUser).not.toHaveBeenCalled();
    expect(refreshTokenRepository.revokeFamily).not.toHaveBeenCalled();
    const call = lastCreateCall(refreshTokenRepository.create);
    expect(call[0]).toBe('user-id');
    expect(call[3]).toEqual(expect.any(String));
    expect(call[5].deviceName).toBe('Office PC');
    expect(call[5].sessionStartedAt).toBeInstanceOf(Date);
    const signCalls = jwtService.sign.mock.calls as unknown as [
      { sub: string; sid?: string },
    ][];
    expect(signCalls[0][0].sub).toBe('user-id');
    expect(signCalls[0][0].sid).toEqual(expect.any(String));
  });

  it('derives the deviceName from the User-Agent when login sends none', async () => {
    const { service, refreshTokenRepository } = makeService();
    const userAgent =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

    await service.login('user', LOGIN_PASSWORD, null, userAgent);

    const call = lastCreateCall(refreshTokenRepository.create);
    expect(call[5].deviceName).toBe('Chrome on Windows');
    expect(call[5].sessionStartedAt).toBeInstanceOf(Date);
  });

  it('keeps the caller deviceName with a new sessionStartedAt on changePassword', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findDeviceNameInFamily.mockResolvedValue(
      'Office PC',
    );

    await service.changePassword(
      'user-id',
      'old-password',
      'new-password123',
      'family-id',
    );

    expect(refreshTokenRepository.findDeviceNameInFamily).toHaveBeenCalledWith(
      'family-id',
      expect.anything(),
    );
    const call = lastCreateCall(refreshTokenRepository.create);
    expect(call[5].deviceName).toBe('Office PC');
    expect(call[5].sessionStartedAt).toBeInstanceOf(Date);
    expect(refreshTokenRepository.revokeAllForUser).toHaveBeenCalled();
  });

  it('lets an older session survive a login below the session limit', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveByUser.mockResolvedValue(
      activeSessionRows(['family-1', 'family-2']),
    );

    await expect(
      service.login('user', LOGIN_PASSWORD),
    ).resolves.toMatchObject({ access_token: 'access-token' });

    expect(refreshTokenRepository.revokeAllForUser).not.toHaveBeenCalled();
    expect(refreshTokenRepository.revokeFamily).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).toHaveBeenCalled();
  });

  it('answers 409 session_limit_reached with the session list at the limit', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveByUser.mockResolvedValue(
      activeSessionRows(['family-1', 'family-2', 'family-3']),
    );

    const error = await service
      .login('user', LOGIN_PASSWORD)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    const appError = error as AppException;
    expect(appError.code).toBe(ErrorCode.SESSION_LIMIT_REACHED);
    expect(appError.getStatus()).toBe(409);
    expect(appError.errors).toHaveLength(1);
    expect(appError.errors?.[0]).toMatchObject({
      field: 'sessions',
      code: ErrorCode.SESSION_LIMIT_REACHED,
    });
    const params = appError.errors?.[0].params as {
      limit: number;
      sessions: { id: string; deviceName: string }[];
    };
    expect(params.limit).toBe(3);
    expect(params.sessions).toHaveLength(3);
    expect(params.sessions[0]).toMatchObject({
      id: 'family-1',
      deviceName: 'Device 1',
    });
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
    expect(refreshTokenRepository.revokeFamily).not.toHaveBeenCalled();
  });

  it('revokes the chosen session and logs in when the limit is reached', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveByUser.mockResolvedValue(
      activeSessionRows(['family-1', 'family-2', 'family-3']),
    );

    await expect(
      service.login('user', LOGIN_PASSWORD, null, null, 'family-2'),
    ).resolves.toMatchObject({ access_token: 'access-token' });

    expect(refreshTokenRepository.revokeFamily).toHaveBeenCalledWith(
      'family-2',
      expect.anything(),
    );
    expect(refreshTokenRepository.create).toHaveBeenCalled();
  });

  it('answers 400 when revokeSessionId is not an active session of the user', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveByUser.mockResolvedValue(
      activeSessionRows(['family-1', 'family-2', 'family-3']),
    );

    const error = await service
      .login('user', LOGIN_PASSWORD, null, null, 'other-family')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    const appError = error as AppException;
    expect(appError.code).toBe(ErrorCode.VALIDATION_FAILED);
    expect(appError.errors).toEqual([
      { field: 'revokeSessionId', code: ErrorCode.NOT_ALLOWED },
    ]);
    expect(refreshTokenRepository.revokeFamily).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
  });

  it('ignores revokeSessionId when the limit is not reached', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveByUser.mockResolvedValue(
      activeSessionRows(['family-1']),
    );

    await expect(
      service.login('user', LOGIN_PASSWORD, null, null, 'not-a-session'),
    ).resolves.toMatchObject({ access_token: 'access-token' });

    expect(refreshTokenRepository.revokeFamily).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).toHaveBeenCalled();
  });

  it('checks the password before the session limit', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveByUser.mockResolvedValue(
      activeSessionRows(['family-1', 'family-2', 'family-3']),
    );

    await expect(
      service.login('user', 'wrong-password'),
    ).rejects.toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });

    expect(refreshTokenRepository.findActiveByUser).not.toHaveBeenCalled();
    expect(refreshTokenRepository.create).not.toHaveBeenCalled();
  });

  it('blocks a second login when the limit is 1 until a session is chosen', async () => {
    const { service, refreshTokenRepository } = makeService(undefined, {
      maxSessionsPerUser: 1,
    });
    refreshTokenRepository.findActiveByUser.mockResolvedValue(
      activeSessionRows(['family-1']),
    );

    await expect(service.login('user', LOGIN_PASSWORD)).rejects.toMatchObject({
      code: ErrorCode.SESSION_LIMIT_REACHED,
    });

    await expect(
      service.login('user', LOGIN_PASSWORD, null, null, 'family-1'),
    ).resolves.toMatchObject({ access_token: 'access-token' });
    expect(refreshTokenRepository.revokeFamily).toHaveBeenCalledWith(
      'family-1',
      expect.anything(),
    );
  });

  it('lists only the caller active sessions, newest first, marking the current one', async () => {
    const startedAt = new Date('2026-12-20T08:00:00.000Z');
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveByUser.mockResolvedValue([
      {
        familyId: 'family-new',
        deviceName: 'Field phone',
        sessionStartedAt: startedAt,
        createdAt: new Date('2026-12-21T09:00:00.000Z'),
      },
      {
        familyId: 'family-new',
        deviceName: 'Field phone',
        sessionStartedAt: startedAt,
        createdAt: new Date('2026-12-21T08:00:00.000Z'),
      },
      {
        familyId: 'family-old',
        deviceName: null,
        sessionStartedAt: startedAt,
        createdAt: new Date('2026-12-20T10:00:00.000Z'),
      },
    ]);

    const sessions = await service.listSessions('user-id', 'family-old');

    expect(sessions).toEqual([
      {
        id: 'family-new',
        deviceName: 'Field phone',
        startedAt,
        lastUsedAt: new Date('2026-12-21T09:00:00.000Z'),
        current: false,
      },
      {
        id: 'family-old',
        deviceName: 'Unknown device',
        startedAt,
        lastUsedAt: new Date('2026-12-20T10:00:00.000Z'),
        current: true,
      },
    ]);
    expect(refreshTokenRepository.findActiveByUser).toHaveBeenCalledWith(
      'user-id',
    );
  });

  it('revokes an active session of the caller', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveInFamily.mockResolvedValue({
      id: 'token-id',
    });

    await expect(
      service.revokeSession('user-id', 'family-id'),
    ).resolves.toEqual({ message: 'Session revoked' });
    expect(refreshTokenRepository.revokeFamily).toHaveBeenCalledWith(
      'family-id',
    );
  });

  it('answers 404 when revoking a session that is not an active one of the caller', async () => {
    const { service, refreshTokenRepository } = makeService();
    refreshTokenRepository.findActiveInFamily.mockResolvedValue(null);

    await expect(
      service.revokeSession('user-id', 'other-family'),
    ).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
    expect(refreshTokenRepository.revokeFamily).not.toHaveBeenCalled();
  });
});
