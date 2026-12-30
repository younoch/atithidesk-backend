import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';

// Database-free liveness probe for external schedulers: it must answer even
// when the database is down, so it takes no dependencies at all.
@ApiTags('Health')
@Controller('live')
export class LiveController {
  @Get()
  @ApiOperation({ summary: 'Liveness check (no dependencies)' })
  @ApiResponse({
    status: 200,
    description: 'The process is alive',
    schema: {
      example: {
        success: true,
        statusCode: 200,
        data: { status: 'ok' },
        timestamp: '2026-12-19T00:00:00.000Z',
      },
    },
  })
  live() {
    return { status: 'ok' };
  }
}
