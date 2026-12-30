import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NextFunction, Request, Response } from 'express';
import {
  KEEP_ALIVE_TICK_MS,
  KEEP_ALIVE_TIMEOUT_MS,
  KEEP_ALIVE_TIMEZONE,
  KEEP_ALIVE_WINDOW_END,
  KEEP_ALIVE_WINDOW_START,
  shouldPing,
} from './keep-alive';

const dhakaDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: KEEP_ALIVE_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

@Injectable()
export class KeepAliveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KeepAliveService.name);
  private lastInboundAt = Date.now();
  private lastAttemptAt = 0;
  private lastInfoDay = '';
  private timer: NodeJS.Timeout | null = null;
  private readonly enabled: boolean;
  private readonly appUrl: string;
  private readonly windowStart: string;
  private readonly windowEnd: string;

  constructor(configService: ConfigService) {
    this.enabled = configService.get<boolean>('keepAliveEnabled') === true;
    this.appUrl = (configService.get<string>('appUrl') ?? '').replace(
      /\/+$/,
      '',
    );
    this.windowStart =
      configService.get<string>('keepAliveWindowStart') ??
      KEEP_ALIVE_WINDOW_START;
    this.windowEnd =
      configService.get<string>('keepAliveWindowEnd') ?? KEEP_ALIVE_WINDOW_END;
  }

  onModuleInit() {
    if (!this.enabled || !this.appUrl) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, KEEP_ALIVE_TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  noteInbound() {
    this.lastInboundAt = Date.now();
  }

  private async tick() {
    const now = new Date();
    if (
      !shouldPing({
        now,
        lastInboundAt: this.lastInboundAt,
        lastAttemptAt: this.lastAttemptAt,
        windowStart: this.windowStart,
        windowEnd: this.windowEnd,
      })
    ) {
      return;
    }
    this.lastAttemptAt = now.getTime();
    try {
      const response = await fetch(`${this.appUrl}/live`, {
        signal: AbortSignal.timeout(KEEP_ALIVE_TIMEOUT_MS),
      });
      if (!response.ok) {
        this.logger.warn(`keep-alive ping failed: HTTP ${response.status}`);
        return;
      }
      this.logSuccess(now);
    } catch (error) {
      this.logger.warn(
        `keep-alive ping failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // Debug on every success; one info line the first time each Dhaka day so
  // the owner can see in the logs that the keep-alive works.
  private logSuccess(now: Date) {
    const day = dhakaDay.format(now);
    if (day === this.lastInfoDay) {
      this.logger.debug('keep-alive ping ok');
      return;
    }
    this.lastInfoDay = day;
    this.logger.log(`keep-alive ping ok (${this.appUrl}/live)`);
  }
}

// Express middleware: every inbound request (including /live itself) resets
// the idle clock. Registered in main.ts next to cookieParser.
export function keepAliveActivity(service: {
  noteInbound: () => void;
}) {
  return (_req: Request, _res: Response, next: NextFunction) => {
    service.noteInbound();
    next();
  };
}
