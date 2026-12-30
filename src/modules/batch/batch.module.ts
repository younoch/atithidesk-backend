import { Module } from '@nestjs/common';
import { RepositoriesModule } from '@/common/repositories/repositories.module';
import { PermissionsModule } from '@/common/permissions/permissions.module';
import { PrismaModule } from '@/common/prisma/prisma.module';
import { AuditModule } from '@/common/audit/audit.module';
import { BatchController } from './batch.controller';
import { BatchService } from './batch.service';

@Module({
  imports: [RepositoriesModule, PermissionsModule, PrismaModule, AuditModule],
  controllers: [BatchController],
  providers: [BatchService],
})
export class BatchModule {}
