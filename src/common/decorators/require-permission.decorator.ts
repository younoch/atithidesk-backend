import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@/common/permissions/permission.constants';

export const PERMISSION_KEY = 'permission';
// An array means "any of these keys" (for endpoints whose needed key depends
// on the request, like batch events: sale needs batch:sale, the rest
// batch-event:create).
export const RequirePermission = (permission: Permission | Permission[]) =>
  SetMetadata(PERMISSION_KEY, permission);
