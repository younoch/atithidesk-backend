import { ApiProperty } from '@nestjs/swagger';

export class OrganizationListItemDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ description: 'All users of the organization, active or not' })
  userCount: number;
}

export class OrganizationCreatedAdminDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  username: string;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ type: String, nullable: true })
  address: string | null;
}

export class OrganizationCreatedDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ type: () => OrganizationCreatedAdminDto })
  admin: OrganizationCreatedAdminDto;
}
