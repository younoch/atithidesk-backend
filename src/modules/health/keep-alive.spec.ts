import { shouldPing } from './keep-alive';

// Asia/Dhaka is UTC+6 all year (no DST).
const at = (utc: string) => new Date(utc);
const MINUTE = 60_000;

function pingable(now: Date) {
  return {
    now,
    lastInboundAt: now.getTime() - 13 * MINUTE,
    lastAttemptAt: now.getTime() - 6 * MINUTE,
  };
}

describe('shouldPing', () => {
  it.each([
    ['2026-12-19T02:59:00.000Z', false], // 08:59 Dhaka
    ['2026-12-19T03:00:00.000Z', true], // 09:00 Dhaka
    ['2026-12-19T14:59:00.000Z', true], // 20:59 Dhaka
    ['2026-12-19T15:00:00.000Z', false], // 21:00 Dhaka
  ])('Dhaka window edge %s -> %s', (utc, expected) => {
    expect(shouldPing(pingable(at(utc)))).toBe(expected);
  });

  it('honours a custom window', () => {
    // 23:00 Dhaka.
    const now = at('2026-12-19T17:00:00.000Z');
    expect(
      shouldPing({ ...pingable(now), windowStart: '22:30', windowEnd: '23:30' }),
    ).toBe(true);
    expect(
      shouldPing({ ...pingable(now), windowStart: '08:00', windowEnd: '20:00' }),
    ).toBe(false);
  });

  it('supports a window that wraps past midnight', () => {
    // 23:00 Dhaka inside 22:00-06:00; 12:00 Dhaka outside.
    expect(
      shouldPing({
        ...pingable(at('2026-12-19T17:00:00.000Z')),
        windowStart: '22:00',
        windowEnd: '06:00',
      }),
    ).toBe(true);
    expect(
      shouldPing({
        ...pingable(at('2026-12-19T06:00:00.000Z')),
        windowStart: '22:00',
        windowEnd: '06:00',
      }),
    ).toBe(false);
  });

  it('needs 12 idle minutes', () => {
    const now = at('2026-12-19T04:00:00.000Z'); // 10:00 Dhaka
    expect(
      shouldPing({ ...pingable(now), lastInboundAt: now.getTime() - (12 * MINUTE - 1) }),
    ).toBe(false);
    expect(
      shouldPing({ ...pingable(now), lastInboundAt: now.getTime() - 12 * MINUTE }),
    ).toBe(true);
  });

  it('retries at most every 5 minutes after an attempt', () => {
    const now = at('2026-12-19T04:00:00.000Z');
    expect(
      shouldPing({ ...pingable(now), lastAttemptAt: now.getTime() - (5 * MINUTE - 1) }),
    ).toBe(false);
    expect(
      shouldPing({ ...pingable(now), lastAttemptAt: now.getTime() - 5 * MINUTE }),
    ).toBe(true);
  });
});
