# AGENTS.md — AtithiDesk Backend

NestJS and Prisma backend for AtithiDesk. Current code implements authentication, user and organization administration, roles and permissions, sync markers, and health endpoints. It does not yet implement hotel operations.

## Working with the owner

- Talk to the owner in Bangla script. Keep code, documentation, and commit messages in English.
- Explain the reasoning and ask useful architectural questions before making consequential decisions. The owner reviews every change.
- Make surgical changes. Do not rewrite an existing file unless asked; show exact line-level changes so the owner can review them.
- Update the owning documentation before code that depends on a contract or decision. Keep each fact in one source of truth: API shapes in `openapi.json`, behavior and decisions in `progress.md`, database-only notes in `database.md`, setup and environment guidance in `SETUP.md` and `README.md`.
- Verify edits on disk. Suggest one Conventional Commit message for a logical change; do not commit unless asked.
- Never run database commands (`prisma migrate`, `db push`, `db seed`); the owner runs them.
- Never run `pnpm lint` (it uses `--fix`); run `pnpm exec eslint <changed files>`.
- Never `git add .` or `git add -A`; do not push.

## Tenant isolation

- An organization is a tenant. A regular user belongs to at most one organization; a super admin has no organization.
- For endpoints accepting `organizationId`, use `resolveOrganizationId`: regular users are limited to their own organization, a mismatched request is 403 `organization_mismatch`, and a user without an organization is 403 `no_organization`. A super admin must explicitly provide an organization or receives 400 `organization_required`.
- Never use a nullable organization id as a Prisma filter. Resolve and validate the tenant first.
- There are no global user lists. Cross-organization target lookups must not reveal existence: return 404 to regular users. Super-admin access is only where the endpoint and service allow it.

## RBAC

Permissions are `resource:action` keys defined in `src/common/permissions/permission.constants.ts`.

| Scope | Keys |
|---|---|
| Organization | `user:create`, `user:read`, `user:write`, `user:reset-password`, `organization-role:write` |
| Platform | `user:delete`, `organization:create`, `organization:read`, `organization:transfer-admin`, `role:create`, `role:read`, `role:write`, `role:delete` |

- `User.isSuperAdmin` is database-only; a super admin bypasses permission checks and is not a role.
- The `admin` role resolves to every organization-level key. Other users receive the permissions in their organization's `OrganizationRole` row.
- The seed maintains global `admin`, `manager`, and `staff` templates. Organization creation copies those templates; later template edits do not update existing organizations.
- Seeded template permissions are `admin`: all five organization keys, `manager`: `user:read`, `staff`: none. The permission resolver grants `admin` all organization keys regardless of the stored template row.
- An organization admin may edit permissions only for their own organization and cannot edit the `admin` row. Nobody may grant a key they do not hold. Platform keys are not organization grants. `role:delete` currently has no endpoint.
- Permission checks are in guards; business rules and tenant checks belong in services.

## Authentication

- Login uses a trimmed, lowercased username and password. Access tokens are bearer JWTs; requests re-check that the user exists and is active. Permissions are resolved server-side, not embedded in the token.
- A user may have up to `MAX_SESSIONS_PER_USER` refresh-token sessions (default `3`, allowed range `1–10`). At the limit, login returns 409 `session_limit_reached` after password verification; retry with a listed session id as `revokeSessionId`.
- Refresh tokens are opaque, stored as SHA-256 hashes, rotated on use, and carried only in an httpOnly `refresh_token` cookie. The default cookie path is `/auth/refresh`; refresh-token lifetime defaults to 14 days and slides on rotation. A revoked token can be accepted once during the 30-second default grace period; reuse outside that window revokes the session family.
- Password changes and administrative resets revoke refresh sessions. Deactivation blocks login, refresh, and authenticated requests, and revokes refresh sessions. Already-issued access tokens otherwise remain valid until expiration.
- New and temporary passwords are 6–72 characters with at least one letter and one number; login requires at least 6 characters. A user with `mustChangePassword` may only use the endpoints marked for that state in the controllers (profile, password change, and session management).
- Email verification and self-service recovery are disabled by default and return 503 `email_disabled`; there is no public signup.

## Error contract

- Success responses use `{ success, statusCode, data, timestamp }`.
- Errors use `{ success: false, statusCode, code, path, message, errors?, timestamp }`. Validation uses top-level `validation_failed` and `errors: [{ field, code, params? }]`.
- `code` is the stable machine value. `message` is developer-facing and must not be used as user-facing text.
- Response code/status mappings are defined in `src/common/errors/error-codes.ts`. The exception filter maps Prisma `P2025` to 404 and `P2002`/`P2003` to 409.

## Known footguns

- Prisma does not model partial unique indexes. The one-super-admin index is handwritten in the init migration; preserve it when reviewing future migrations.
- Review generated migration SQL for renames: Prisma may represent a rename as drop-and-add.
- App and Prisma CLI local configuration comes from the repository-root `.env`; do not assume `.env.local` or environment-specific `.env.*` files are loaded. Existing process environment variables can override dotenv values. Never put real secrets in documentation or source control.
- If stale generated output causes build problems, remove only `dist` and `tsconfig.tsbuildinfo`; never delete `tsconfig.json`.
