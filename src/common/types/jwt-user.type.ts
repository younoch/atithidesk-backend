export interface JwtUser {
  userId: string;
  email: string | null;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  organizationId: string | null;
  // Refresh-token familyId (`sid` claim); null for tokens issued before it.
  sessionId: string | null;
}
