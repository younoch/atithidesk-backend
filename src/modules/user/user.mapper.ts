import type { UserResponseDto } from './dto/user-response.dto';

export interface UserResponseSource {
  id: string;
  username: string;
  email: string | null;
  name: string | null;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  organizationId: string | null;
  createdAt: Date;
  role: { id: string; name: string } | null;
}

export function toUserResponse(user: UserResponseSource): UserResponseDto {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    name: user.name,
    phone: user.phone,
    address: user.address,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    organizationId: user.organizationId,
    role: user.role ? { id: user.role.id, name: user.role.name } : null,
    createdAt: user.createdAt,
  };
}
