import { ApiProperty } from '@nestjs/swagger';

export class OrganizationListItemDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ description: 'All users of the organization, active or not' })
  userCount: number;

  @ApiProperty({ description: 'Tanks of the organization (tanks are never deleted)' })
  tankCount: number;

  @ApiProperty()
  batchCount: number;

  @ApiProperty({ description: "Batches with status 'active'" })
  activeBatchCount: number;

  @ApiProperty({ description: 'Live (not soft-deleted) readings of the organization' })
  readingCount: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: "recordedAt of the organization's latest live reading",
  })
  lastReadingAt: string | null;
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
