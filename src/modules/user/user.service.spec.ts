import { Test, TestingModule } from '@nestjs/testing';
import { UserService } from './user.service';
import { PrismaService } from '@/common/prisma/prisma.service';
import { UserRepository } from '../../common/repositories/user.repository';
import { EmailVerificationRepository } from './repository/email-verification.repository';
import { RoleRepository } from '../role/repository/role.repository';
import { UserPermissionResolver } from '@/common/permissions/user-permission.resolver';
import { OrganizationRoleRepository } from '@/common/repositories/organization-role.repository';
import { RefreshTokenRepository } from '@/common/repositories/refresh-token.repository';
import { AdminActionLogger } from '@/common/audit/admin-action-logger';

describe('UserService', () => {
  let service: UserService;
  let deleteUser: jest.Mock;
  let findByIdWithRole: jest.Mock;
  let getPermissions: jest.Mock;
  let log: jest.Mock;

  beforeEach(async () => {
    deleteUser = jest.fn();
    getPermissions = jest.fn().mockResolvedValue(['reading:create']);
    findByIdWithRole = jest.fn().mockResolvedValue({
      id: 'user-id',
      username: 'worker',
      organizationId: 'org-id',
      organization: { id: 'org-id', name: 'Blue Bay' },
      role: { name: 'staff' },
    });
    log = jest.fn();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: PrismaService, useValue: {} },
        { provide: UserRepository, useValue: { deleteUser, findByIdWithRole } },
        { provide: EmailVerificationRepository, useValue: {} },
        { provide: RoleRepository, useValue: {} },
        { provide: UserPermissionResolver, useValue: { getPermissions } },
        { provide: OrganizationRoleRepository, useValue: {} },
        { provide: RefreshTokenRepository, useValue: {} },
        { provide: AdminActionLogger, useValue: { log } },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('includes the user organization in the profile response', async () => {
    findByIdWithRole.mockResolvedValue({
      id: 'user-id',
      email: 'worker@example.com',
      username: 'worker',
      name: null,
      isSuperAdmin: false,
      organizationId: 'org-id',
      organization: { id: 'org-id', name: 'Blue Bay' },
      mustChangePassword: false,
      role: { name: 'staff' },
    });

    await expect(service.getMe('user-id')).resolves.toMatchObject({
      organizationId: 'org-id',
      organization: { id: 'org-id', name: 'Blue Bay' },
    });
  });

  it('returns a null organization for a user without one', async () => {
    findByIdWithRole.mockResolvedValue({
      id: 'user-id',
      email: 'owner@example.com',
      username: 'owner',
      name: null,
      isSuperAdmin: true,
      organizationId: null,
      organization: null,
      mustChangePassword: false,
      role: null,
    });

    await expect(service.getMe('user-id')).resolves.toMatchObject({
      organizationId: null,
      organization: null,
    });
  });

  it('deletes a user through the repository and logs it', async () => {
    deleteUser.mockResolvedValue({ id: 'user-id' });

    await expect(
      service.deleteUser('user-id', 'current-user-id'),
    ).resolves.toEqual({ message: 'User deleted' });
    expect(deleteUser).toHaveBeenCalledWith('user-id');
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.delete',
        actorId: 'current-user-id',
        targetId: 'user-id',
      }),
    );
  });

  it("refuses to delete the organization's admin", async () => {
    findByIdWithRole.mockResolvedValue({
      id: 'admin-id',
      username: 'boss',
      organizationId: 'org-id',
      role: { name: 'admin' },
    });

    await expect(
      service.deleteUser('admin-id', 'current-user-id'),
    ).rejects.toThrow("The organization's admin cannot be deleted");
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('throws when deleting your own account', async () => {
    await expect(
      service.deleteUser('current-user-id', 'current-user-id'),
    ).rejects.toThrow('You cannot delete your own account');
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
