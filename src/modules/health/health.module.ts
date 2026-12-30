import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller';
import { LiveController } from './live.controller';
import { KeepAliveService } from './keep-alive.service';
import { PrismaModule } from '../../common/prisma/prisma.module';

@Module({
  imports: [TerminusModule, PrismaModule],
  controllers: [HealthController, LiveController],
  providers: [KeepAliveService],
})
export class HealthModule {}
