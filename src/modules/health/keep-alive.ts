// Keep-alive for the Render free instance: during working hours the service
// pings its own public /live when no inbound request has arrived for a while.
// A localhost call does not count for Render, so the ping must go through
// APP_URL; it cannot wake a sleeping instance.

export const KEEP_ALIVE_TIMEZONE = 'Asia/Dhaka';
// HH:MM in KEEP_ALIVE_TIMEZONE; env-overridable (KEEP_ALIVE_WINDOW_START/END).
export const KEEP_ALIVE_WINDOW_START = '09:00';
export const KEEP_ALIVE_WINDOW_END = '21:00';
export const KEEP_ALIVE_IDLE_MS = 12 * 60_000;
export const KEEP_ALIVE_RETRY_MS = 5 * 60_000;
export const KEEP_ALIVE_TICK_MS = 60_000;
export const KEEP_ALIVE_TIMEOUT_MS = 20_000;

const dhakaClock = new Intl.DateTimeFormat('en-US', {
  timeZone: KEEP_ALIVE_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function dhakaMinutesOfDay(now: Date): number {
  const parts = dhakaClock.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  // Some ICU builds print midnight as hour "24".
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

// "HH:MM" -> minutes since midnight. env validation guarantees the format.
export function dhakaTimeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function shouldPing({
  now,
  lastInboundAt,
  lastAttemptAt,
  windowStart = KEEP_ALIVE_WINDOW_START,
  windowEnd = KEEP_ALIVE_WINDOW_END,
}: {
  now: Date;
  lastInboundAt: number;
  lastAttemptAt: number;
  windowStart?: string;
  windowEnd?: string;
}): boolean {
  const minutes = dhakaMinutesOfDay(now);
  const start = dhakaTimeToMinutes(windowStart);
  const end = dhakaTimeToMinutes(windowEnd);
  // A start after the end wraps past midnight (e.g. 22:00-06:00).
  const inWindow =
    start <= end
      ? minutes >= start && minutes < end
      : minutes >= start || minutes < end;
  return (
    inWindow &&
    now.getTime() - lastInboundAt >= KEEP_ALIVE_IDLE_MS &&
    now.getTime() - lastAttemptAt >= KEEP_ALIVE_RETRY_MS
  );
}
