import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './auth.constants';

jest.mock('./auth.service', () => ({
  AuthService: class AuthService {},
}));

describe('AuthController', () => {
  let controller: AuthController;
  let authService: {
    login: jest.Mock;
    refresh: jest.Mock;
    logout: jest.Mock;
    listSessions: jest.Mock;
    revokeSession: jest.Mock;
  };

  beforeEach(async () => {
    authService = {
      login: jest.fn().mockResolvedValue({
        access_token: 'access-token',
        refresh_token: 'refresh-token',
      }),
      refresh: jest.fn().mockResolvedValue({
        access_token: 'new-access-token',
        refresh_token: 'new-refresh-token',
      }),
      logout: jest.fn().mockResolvedValue({
        message: 'Logged out successfully',
      }),
      listSessions: jest.fn().mockResolvedValue([
        {
          id: 'family-1',
          deviceName: 'Chrome on Windows',
          startedAt: '2026-12-21T08:00:00.000Z',
          lastUsedAt: '2026-12-21T09:00:00.000Z',
          current: true,
        },
      ]),
      revokeSession: jest
        .fn()
        .mockResolvedValue({ message: 'Session revoked' }),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: authService,
        },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              ({
                cookieSecure: false,
                cookieSameSite: 'lax',
                refreshTokenTtlMs: 1209600000,
              })[key],
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('sets the refresh token as a cookie and returns only the access token on login', async () => {
    const setCookie = jest.fn();
    const response = { cookie: setCookie } as unknown as Response;

    const result = await controller.login(
      { username: 'user', password: 'password' },
      { headers: {} } as unknown as Request,
      response,
    );

    expect(setCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      'refresh-token',
      {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: REFRESH_COOKIE_PATH,
        maxAge: 1209600000,
      },
    );
    expect(result).toEqual({ access_token: 'access-token' });
  });

  it('rotates the refresh cookie from the request cookie and returns only the access token', async () => {
    const request = {
      cookies: { refresh_token: 'refresh-token' },
    } as unknown as Request;
    const setCookie = jest.fn();
    const response = { cookie: setCookie } as unknown as Response;

    const result = await controller.refresh(request, response);

    expect(setCookie).toHaveBeenCalledWith(
      'refresh_token',
      'new-refresh-token',
      expect.objectContaining({
        httpOnly: true,
        path: REFRESH_COOKIE_PATH,
        sameSite: 'lax',
        maxAge: 1209600000,
      }),
    );
    expect(result).toEqual({ access_token: 'new-access-token' });
  });

  it('rejects refresh requests without a refresh cookie', async () => {
    const request = { cookies: {} } as unknown as Request;
    const response = { cookie: jest.fn() } as unknown as Response;

    await expect(controller.refresh(request, response)).rejects.toThrow(
      'Invalid or expired refresh token',
    );
  });

  it('revokes the refresh cookie token and clears the cookie on logout', async () => {
    const request = {
      cookies: { refresh_token: 'refresh-token' },
    } as unknown as Request;
    const clearCookie = jest.fn();
    const response = { clearCookie } as unknown as Response;

    await controller.logout(request, response);

    expect(clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.objectContaining({
        httpOnly: true,
        path: REFRESH_COOKIE_PATH,
      }),
    );
  });

  it('lists the caller sessions with the caller session id', async () => {
    const caller = {
      userId: 'user-1',
      sessionId: 'family-1',
    } as Parameters<AuthController['listSessions']>[0];

    const result = await controller.listSessions(caller);

    expect(authService.listSessions).toHaveBeenCalledWith(
      'user-1',
      'family-1',
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: 'family-1', current: true });
  });

  it('revokes a session by family id for the caller', async () => {
    const caller = {
      userId: 'user-1',
      sessionId: 'family-1',
    } as Parameters<AuthController['revokeSession']>[1];

    const result = await controller.revokeSession('family-2', caller);

    expect(authService.revokeSession).toHaveBeenCalledWith(
      'user-1',
      'family-2',
    );
    expect(result).toEqual({ message: 'Session revoked' });
  });

  it('accepts logout through the refresh-cookie path', async () => {
    const request = {
      cookies: { [REFRESH_COOKIE_NAME]: 'refresh-token' },
    } as unknown as Request;
    const clearCookie = jest.fn();
    const response = { clearCookie } as unknown as Response;

    await controller.logoutFromRefreshRoute(request, response);

    expect(clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.objectContaining({ path: REFRESH_COOKIE_PATH }),
    );
  });
});
