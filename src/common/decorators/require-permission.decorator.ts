import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@/common/permissions/permission.constants';

export const PERMISSION_KEY = 'permission';
// An array means "any of these keys".
export const RequirePermission = (permission: Permission | Permission[]) =>
  SetMetadata(PERMISSION_KEY, permission);
