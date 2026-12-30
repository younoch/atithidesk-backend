import { ConfigService } from '@nestjs/config';
import { KeepAliveService, keepAliveActivity } from './keep-alive.service';

const APP_URL = 'https://api.example.com';
const MINUTE = 60_000;
// 10:00 Asia/Dhaka.
const IN_WINDOW = new Date('2026-12-19T04:00:00.000Z');
// 22:00 Asia/Dhaka.
const OUT_OF_WINDOW = new Date('2026-12-19T16:00:00.000Z');

function config(
  enabled: boolean,
  appUrl = APP_URL,
  window?: { start?: string; end?: string },
) {
  return {
    get: (key: string) =>
      ({
        keepAliveEnabled: enabled,
        appUrl,
        keepAliveWindowStart: window?.start,
        keepAliveWindowEnd: window?.end,
      })[key],
  } as unknown as ConfigService;
}

function okResponse() {
  return { ok: true, status: 200 } as Response;
}

describe('KeepAliveService', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    fetchMock.mockReset().mockResolvedValue(okResponse());
    (globalThis as Record<string, unknown>).fetch = fetchMock;
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (globalThis as Record<string, unknown>).fetch;
  });

  function service(
    enabled = true,
    appUrl = APP_URL,
    window?: { start?: string; end?: string },
  ) {
    jest.setSystemTime(IN_WINDOW);
    return new KeepAliveService(config(enabled, appUrl, window));
  }

  it('does nothing and registers no timer when disabled', () => {
    const keepAlive = service(false);
    keepAlive.onModuleInit();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('registers no timer when APP_URL is empty', () => {
    const keepAlive = service(true, '');
    keepAlive.onModuleInit();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('pings the public APP_URL after 12 idle minutes inside the window', async () => {
    const keepAlive = service();
    keepAlive.onModuleInit();
    await jest.advanceTimersByTimeAsync(13 * MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calls = fetchMock.mock.calls as unknown[][];
    expect(calls[0]?.[0]).toBe(`${APP_URL}/live`);
    keepAlive.onModuleDestroy();
  });

  it('uses the configured window instead of the default', async () => {
    // 22:00 Dhaka is outside the default 09:00-21:00 window but inside
    // a configured 21:30-22:30 one.
    jest.setSystemTime(OUT_OF_WINDOW);
    const keepAlive = new KeepAliveService(
      config(true, APP_URL, { start: '21:30', end: '22:30' }),
    );
    keepAlive.onModuleInit();
    await jest.advanceTimersByTimeAsync(13 * MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    keepAlive.onModuleDestroy();
  });

  it('does not ping outside the Dhaka window', async () => {
    jest.setSystemTime(OUT_OF_WINDOW);
    const keepAlive = new KeepAliveService(config(true));
    keepAlive.onModuleInit();
    await jest.advanceTimersByTimeAsync(13 * MINUTE);
    expect(fetchMock).not.toHaveBeenCalled();
    keepAlive.onModuleDestroy();
  });

  it('a recent inbound request suppresses the ping', async () => {
    const keepAlive = service();
    keepAlive.onModuleInit();
    await jest.advanceTimersByTimeAsync(10 * MINUTE);
    keepAlive.noteInbound();
    await jest.advanceTimersByTimeAsync(10 * MINUTE);
    expect(fetchMock).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(3 * MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    keepAlive.onModuleDestroy();
  });

  it('a failed ping does not throw and retries only after 5 minutes', async () => {
    fetchMock.mockRejectedValue(new Error('socket hang up'));
    const keepAlive = service();
    keepAlive.onModuleInit();
    await jest.advanceTimersByTimeAsync(13 * MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // First ping fired at the 12-minute mark; 4 minutes later it is still
    // inside the 5-minute retry window.
    await jest.advanceTimersByTimeAsync(3 * MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    keepAlive.onModuleDestroy();
  });

  it('onModuleDestroy clears the timer', () => {
    const keepAlive = service();
    keepAlive.onModuleInit();
    expect(jest.getTimerCount()).toBe(1);
    keepAlive.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('keepAliveActivity', () => {
  it('updates lastInboundAt on every request and calls next', () => {
    const noteInbound = jest.fn();
    const middleware = keepAliveActivity({ noteInbound });
    const next = jest.fn();
    middleware({} as never, {} as never, next);
    expect(noteInbound).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
