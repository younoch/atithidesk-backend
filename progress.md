# Current API contract

`openapi.json` defines the paths, request/response shapes, and declared endpoint errors. This file records behavior that is not expressed by those schemas. Tenant and permission rules are in `AGENTS.md`.

## Authentication

- `POST /auth/login` accepts `username`, `password`, and optional `deviceName` and `revokeSessionId`. Username is trimmed and lowercased. Success returns an access token in `data` and sets an httpOnly `refresh_token` cookie.
- Accounts support up to `MAX_SESSIONS_PER_USER` sessions (default `3`, range `1–10`). When full, login returns 409 `session_limit_reached` with `errors[0].params.limit` and `sessions`, but only after a correct password. Retry with a listed session `id` as `revokeSessionId`.
- `POST /auth/refresh` rotates the cookie token. The old token is accepted once within the grace period (default 30 seconds); use outside the grace period revokes the family. `POST /auth/refresh/logout` is the browser-usable logout route; `/auth/logout` is also available.
- `GET /auth/sessions` lists the caller's sessions; `DELETE /auth/sessions/{id}` revokes one. The default refresh-cookie path is `/auth/refresh`, lifetime 14 days, sliding on refresh. Access-token lifetime defaults to `1h`.
- `PATCH /users/me/password` requires the current password, issues a fresh access token and refresh cookie, and clears `mustChangePassword`. While that flag is true, profile read, password change, and session-management endpoints are allowed; other authenticated routes return 403 `must_change_password`.
- `GET /auth/verify-email`, `POST /auth/forgot-password`, and `POST /auth/reset-password` require email to be enabled; otherwise they return 503 `email_disabled`. There is no public signup.

## Users

- `GET /users/me` returns the caller's profile, organization, role, and effective permissions. `PATCH /users/me` updates only the caller's name, phone, and address; username, email, role, and status are not editable there.
- `GET /users` is paginated and scoped to one organization. A super admin must supply `organizationId`; regular users are restricted to their own organization.
- `POST /users` creates a user in the resolved organization with a temporary password and `mustChangePassword=true`. The role must be available in that organization; `admin` can only be assigned during organization creation or admin transfer.
- `PATCH /users/{id}` changes the target's role, active status, name, phone, or address. A caller cannot change their own role or active status, and an organization's admin can only change through transfer. Deactivation revokes refresh sessions.
- `POST /users/{id}/reset-password` sets a temporary password and revokes refresh sessions. A caller cannot reset their own password; only the super admin may reset an organization's admin password.
- `DELETE /users/{id}` is platform-only. The caller cannot delete themself or an organization's admin.
- Usernames are 3–30 lowercase letters, digits, `.`, `_`, or `-`; creation and login normalize them to lowercase. Email is optional, normalized to lowercase on API creation, and globally unique when present. New passwords are 6–72 characters and require a letter and a number. Name is at most 100 characters, address at most 200; phone input strips spaces/hyphens and converts Bangladeshi local mobile numbers to `+880…`.
- Creating a user with the `admin` role is 403 `permission_denied`; a role not assigned to the organization is 400 `bad_request`. Cross-organization user targets are 404. Resetting a deactivated user does not reactivate them.

## Organizations and roles

- `POST /organizations` creates an organization, copies the current global role templates into it, and creates its first admin in one transaction. Organization names are not unique.
- `GET /organizations` is platform-only and paginated; each item includes the count of its users. `POST /organizations/{id}/transfer-admin` transfers the admin role to an active user of that organization and assigns the previous admin a non-admin role, transactionally. Unknown organizations or users outside the organization are 404; an inactive new admin is 409 `conflict`.
- `/roles` manages global role templates (list, create, update) and is platform-only. Template changes apply to organizations created later, not existing ones. There is no role-delete endpoint.
- `GET /organization-roles` is available to organization members and returns the resolved organization's role rows. `PATCH /organization-roles/{id}` replaces a row's organization-level permission list; the `admin` row is not editable and callers cannot grant permissions they do not hold.
- The super admin has no organization. Organization-scoped endpoints require an explicit `organizationId` for that account; target access is limited by each endpoint's service rules.

## Error codes

Error envelope: `{ success: false, statusCode, code, path, message, errors?, timestamp }`. Validation errors use top-level `validation_failed` and `errors: [{ field, code, params? }]`. `message` is not for user display.

| HTTP | Response-level codes |
|---|---|
| 400 | `validation_failed`, `bad_request`, `organization_required` |
| 401 | `unauthorized`, `invalid_credentials`, `user_inactive`, `session_revoked` |
| 403 | `must_change_password`, `permission_denied`, `no_organization`, `organization_mismatch`, `not_author` |
| 404 | `not_found` |
| 409 | `session_limit_reached`, `id_conflict`, `org_admin_protected`, `cannot_target_self`, `username_taken`, `email_taken`, `conflict` |
| 413 | `payload_too_large` |
| 429 | `rate_limited` |
| 503 | `email_disabled` |
| 500 | `internal_error` |

Field-level codes are `required`, `invalid_type`, `invalid_format`, `too_short`, `too_long`, `out_of_range`, `invalid_uuid`, `invalid_datetime`, `not_allowed`, `weak_password`, `invalid_username`, `id_conflict`, and `session_limit_reached`.

## Rate limits

Limits use a 60-second window. Authenticated requests with a valid bearer token are keyed by user id; unauthenticated requests use the client IP.

| Route group | Key | Limit |
|---|---|---:|
| Authenticated routes | user id | 120 |
| `POST /auth/login` | normalized username | 10 |
| `POST /auth/login` | IP ceiling | 120 |
| `POST /auth/refresh` | IP | 60 |
| Other tokenless routes | IP | 100 |

`Retry-After` is returned on 429 responses and exposed through CORS.
`GET /live` is excluded from the tokenless IP limit.

## Decisions that still apply

- A super admin is a database-only user flag; only one may exist. The role names are global templates, while organization role permissions are copied on organization creation and edited per organization.
- `admin` is assigned only during organization creation or admin transfer; the admin's organization role is not editable through the permissions endpoint.
- Refresh tokens are stored as SHA-256 hashes. Email is disabled by default; there is no public signup.
