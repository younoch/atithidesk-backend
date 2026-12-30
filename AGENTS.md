# AGENTS.md — Context for AI Agents

NestJS backend for a hatchery water-quality system (shrimp hatcheries, Cox's Bazar). It was cloned from a reusable boilerplate but is now its own professional product, built to be taken to real hatcheries. The owner has ~6 years of frontend experience and is learning backend.

The frontend is a separate repo (`hatchery-frontend`: Vue 3, offline-first PWA, Bangla-first i18n). This repo owns the API contract (`progress.md`).

## Reading order

1. `AGENTS.md` — rules and conventions (this file)
2. `progress.md` — tasks, API contract, error codes, decisions, parking lot
3. `database.md` — database rules and field meanings not in `prisma/schema.prisma`
4. `COORDINATION.md` — frontend ↔ backend log (temporary; deleted when the project ends)

Each fact lives in one file: rules here, tasks/contract/decisions in `progress.md`, database-only rules in `database.md`, the environment table in `README.md`; `prisma/schema.prisma` is the schema source of truth.

## Working with the owner

* Talk to the owner in Bangla script. Code, docs and commits are in English.
* Explain the reasoning and ask useful architectural questions before deciding. The owner reviews every change.
* Do not rewrite an existing file unless asked. Show exact line-level changes so the owner can apply and understand them. Whole-file output is for new files, or when explicitly requested.
* Suggest when to commit and a Conventional Commit message (`feat(user): ...`). One logical change per commit.
* Docs first: update the relevant doc before the code that depends on it. A schema change updates `prisma/schema.prisma` and its migration; update `database.md` in the same commit when it adds a rule or field meaning the schema cannot express.
* Docs hold only rules, contract behaviour, reasons that code cannot show, and pending work. Delete a task or note when it is done. Do not describe what the code or openapi.json already says.
* Verify edits on disk (see Known footguns).

## Philosophy

* Build simple first, then improve when needed. Do not over-engineer.
* Decisions in `progress.md` → Decisions log are settled unless the owner reopens them. Open questions go in "Open decisions"; deferred ideas go in "Parking lot".
* Docs describe the decided design. Anything not yet in code is marked **planned** with its task number (`progress.md`).

## Domain

* **Organization** = one hatchery (a tenant). A user belongs to exactly one organization. The same person in two hatcheries needs two accounts (`username` is globally unique; `email` is globally unique when present).
* **Super admin** — the platform owner. DB-only flag, no organization, can act in any organization. Creates organizations and gives each one an admin.
* **Org admin** — exactly one per organization, never zero. Adds users, resets passwords, deactivates users, manages tanks, and decides what each role may do in their organization.
* **Roles** — a global list (`admin`, `manager`, `staff`, seeded). What a role may do is per organization (`OrganizationRole`, copied from the global role when the organization is created, then edited by the org admin). The `admin` role always has every org-level key.
* **Tank** — belongs to an organization. Deactivated, never deleted.
* **Reading** — one water-quality measurement (pH, temperature, salinity, oxygen) for a tank. Created on phones, often offline, synced later. The author may correct or soft-delete it during a bounded window; otherwise it is immutable.
* **Batch** — one larval-rearing cycle (source, start, starting count, stage over time, tanks, events, how it ended); never deleted. `BatchTank` assignments tie tanks to the batch over half-open `[startedAt, endedAt)` intervals that never overlap per tank; assignments can be added, edited, deleted and transferred while the batch is active. A batch's readings are the live readings of its tanks inside the assignment intervals, served by `GET /batches/{id}/readings` without needing `reading:read-all`. Events (note, stage change, count update, sale) carry client UUID ids for idempotent sync; the server derives current stage/count and sales from them.
* "Phone = staff, desktop = admin" is only a design lens for the frontend. Access control is RBAC.
* One active session per account: a new login revokes the old device's session (takeover).

## Tech stack

* NestJS + TypeScript + pnpm
* PostgreSQL + Prisma ORM
* JWT auth with Passport + bcrypt
* BullMQ + Redis for background jobs
* Nodemailer (Mailpit locally); email is disabled by default (see Email)
* Pino structured logging
* `@nestjs/throttler` for rate limiting
* `@bull-board/nestjs` at `/queues`
* `@nestjs/terminus` for health checks
* Path alias: `@/*` → `src/*`
* PostgreSQL, Redis and Mailpit run as native services on Fedora; no Docker for local development.

## Project structure

```text
src/
├── app.module.ts
├── main.ts
├── common/
│   ├── repositories/   (shared repositories, e.g. UserRepository)
│   ├── permissions/
│   ├── audit/          (AdminActionLogger: the admin-action log lines)
│   ├── guards/
│   ├── decorators/
│   ├── filters/
│   ├── interceptors/
│   ├── email/
│   ├── bullmq/
│   ├── prisma/
│   └── types/
├── config/
├── modules/
│   ├── auth/
│   ├── user/
│   ├── role/
│   ├── organization/
│   ├── organization-role/
│   ├── tank/
│   ├── health/
│   └── reading/
└── test/
```

### Module conventions

Feature modules normally contain `controller/`, `service/`, `repository/`, `dto/`. Small modules may keep files at the module root.

Naming: `{feature}.controller.ts`, `{feature}.service.ts`, `{entity}.repository.ts`, `{purpose}.dto.ts`, `{feature}.module.ts`.

### API documentation (Swagger)

* Every endpoint declares what it returns: `@ApiEnvelope(Dto)`, `@ApiEnvelope(Dto, { isArray: true })` or `@ApiPaginatedEnvelope(Dto)` from `common/swagger/api-envelope.ts`. They describe `Dto` inside the `{ success, statusCode, data, timestamp }` envelope. The default status is 200; pass `{ status: 201 }` for creates.
* Response shapes are classes named `*ResponseDto` (in the module's `dto/` folder) with `@ApiProperty`. Mappers and services are typed with them (`toTankResponse(...): TankResponseDto`), so the build fails when the code and the documented shape drift apart.
* Each controller has `@ApiTags(...)`. Each endpoint has its own `@ApiErrors(...codes)` listing only the response-level codes it can really return (typed `ResponseErrorCode`; the HTTP status of each code is in `RESPONSE_ERROR_STATUS` in `common/errors/error-codes.ts`, so a new code is added there first). Shared sets (`ERRORS_SESSION`, `ERRORS_PERMISSION`, `ERRORS_TENANT`, ...) are in `common/swagger/error-sets.ts`. An endpoint with `@AllowMustChangePassword()` also gets `@ApiAllowedWhileMustChangePassword()`.
* The contract behaviour that schemas cannot express stays in `progress.md`; request and response shapes live in Swagger and the committed `openapi.json`, and the two must agree.
* A numeric limit is one constant (for example `TANK_NAME_MAX`) used by both the validator and `@ApiProperty`; do not write the number twice.
* `openapi.json` is regenerated with `pnpm swagger:export` and committed together with any change to a request or response shape; `pnpm swagger:check` fails when it is stale.

### Repository pattern

* Services never call Prisma directly; database access goes through repositories.
* Repository methods accept an optional `tx?: Prisma.TransactionClient`.
* User queries omit the password by default. Explicit `*ForAuth` methods may return the hash for bcrypt comparison.
* No `@Global()` modules; consumers import dependencies explicitly.
* `UserRepository` lives under `common/repositories/` on purpose, to avoid a circular dependency between the User and Permissions modules.

## RBAC

* Permission key: `resource:action`. Keys come from a per-resource action map in `permission.constants.ts` (not RESOURCES × ACTIONS: `read-all` makes no sense on every resource). The same file is the whitelist for DTO validation and says which keys are platform-level. `Role.permissions` templates accept org-level keys only; `RequirePermission` is typed to the map.
* Two scopes. **Platform** keys are never stored in an `OrganizationRole`; they work only through the super-admin bypass. **Org** keys can be granted to roles by the org admin.

| resource | actions | scope |
|---|---|---|
| `user` | create, read, write, reset-password | org |
| `user` | delete | platform (super admin only) |
| `organization` | create, read, transfer-admin | platform |
| `role` | create, read, write, delete | platform |
| `organization-role` | write | org |
| `tank` | create, write | org |
| `reading` | create, read-all | org |
| `batch` | read, write, sale | org |
| `batch-event` | create | org |

* `batch:read` covers batch list/detail and the batch's readings and events; `batch:write` covers create, edit, close, reopen, assignments and transfer, and deletes any event; `batch:sale` covers sale events; `batch-event:create` covers adding note, stage_change and count_update events and changing own ones; `batch:sale` covers adding a sale and changing own sales. Contract: `progress.md` → Production batches.
* `GET /tanks` needs no key: any member of the organization can list its tanks.
* `GET /organization-roles` needs no key either: any member can read the roles of their organization (the create-user form needs the list).
* `reading:create` covers creating readings and seeing your own. `reading:read-all` allows organization-wide viewing (`GET /readings/organization` and `/latest`) and lets a member read another user's `GET /readings/:id`.

Default templates (global `Role.permissions`, seeded; copied into each organization's `OrganizationRole` rows when it is created):

| role | permissions |
|---|---|
| `admin` | every org-level key (the resolver grants them regardless of the row, see Effective permissions) |
| `manager` | `user:read`, `tank:create`, `tank:write`, `reading:create`, `reading:read-all`, `batch:read`, `batch:write`, `batch:sale`, `batch-event:create` |
| `staff` | `reading:create`, `batch:read`, `batch-event:create` |

### Effective permissions

`UserPermissionResolver` is the single abstraction used by `PermissionsGuard` and `GET /users/me`.

* Super admin: every key (bypass handled inside the resolver).
* Role `admin`: every org-level key (`ORG_PERMISSIONS`), so a key added later reaches existing organizations without a data migration. The `admin` row is never read.
* Everyone else: `OrganizationRole(user.organizationId, user.roleId).permissions`. A user without an organization or role has none.

### Who may grant what

* Role management (`/roles`) is platform-level: super admin only. It edits the templates, which affect only organizations created afterwards (copy-on-create).
* Whoever holds `organization-role:write` (by default the org admin) edits only the `permissions` of their own organization's `OrganizationRole` rows, only with org-level keys. The `admin` row is not editable.
* **Nobody can grant a key they do not hold.** Adding a key the caller lacks → 403 `permission_denied`. Removing keys is allowed: the admin trusts whoever receives `organization-role:write`. The super admin holds every key.
* Nobody can create roles or grant platform keys, so privilege escalation through role editing is closed by design.

### Super admin
* `User.isSuperAdmin` is a DB-only boolean, not a role. It cannot be set through the API.
* A partial unique index allows only one super admin.
* Super admin bypasses permission checks. It does **not** bypass tenant rules: endpoints that accept `organizationId` still require it explicitly, and caller-derived organization endpoints reject the super admin with `no_organization` (see below).

### Guard vs business rules

`PermissionsGuard` only checks generic `resource:action` keys. Business rules belong in services, never in the guard.

## Tenant isolation (security-critical)

* Endpoints that accept a requested organization use `resolveOrganizationId(caller, requested?)`: a normal user gets their own organization, a different request gives 403 `organization_mismatch`, no organization gives 403 `no_organization`, and the super admin must name one explicitly (missing gives 400 `organization_required`).
* Reading lists, `GET /sync/state` and reading detail/correction derive `caller.organizationId` and have no organization parameter; the super admin has none and gets 403 `no_organization`. `POST /readings/sync` is the exception: the super admin may target a tank in any organization.
* There are no global lists. `GET /users` is always "the users of one organization".
* Never filter by a possibly-null `organizationId`: in Prisma, `where: { organizationId: null }` returns the users who have no organization, and silently returns the wrong data.
* Target-specific user, organization-role and tank calls need no organization parameter. A normal caller may touch only targets in their own organization; anything else is **404**, so existence is not revealed. The super admin may touch targets across organizations, with self/admin protections still applying.
* A user without an organization who is not the super admin is rejected (403 `no_organization`) by every organization-scoped endpoint.

## Business rules (service layer)

* **Admin role.** The `admin` role is assigned only (a) when the super admin creates an organization (first admin) and (b) by the super-admin transfer. `PATCH /users/:id` can never set `admin` and cannot change the admin's own role.
* **One admin per organization, never zero.** The organization's admin cannot be deactivated, deleted, or have the role changed except through the transfer. Enforced in the service inside a transaction (`Role` is global, so the database cannot enforce it).
* **Admin transfer** (`organization:transfer-admin`, super admin): the new admin must be an active user of the same organization; the previous admin gets a role chosen by the super admin (not `admin`); one transaction.
* **Deactivation.** `isActive = false` blocks login and refresh and revokes all of the user's refresh tokens. Nobody can deactivate themselves.
* **Delete user** — super admin only; not yourself; not the organization's admin. A user who owns readings cannot be deleted (foreign-key block → 409).
* **Passwords.** The admin creates users with a temporary password and `mustChangePassword = true`. Admin-driven reset (`user:reset-password`, default only the `admin` role) sets a temporary password, `mustChangePassword = true`, and revokes all sessions. Only the super admin can reset an organization's admin. A password change clears `mustChangePassword`, revokes all of the user's existing refresh tokens, and returns a fresh access token plus refresh cookie (the cookie Path is `/auth/refresh`, so this endpoint cannot tell which token is the current one).
* **Usernames.** Chosen by the admin, never changed by the user. Lowercase `a-z 0-9 . _ -`, 3–30 characters, globally unique, normalized to lowercase before lookup.
* **Contact fields.** `phone` and `address` are optional user fields. Admins manage them through `POST /users`, the first admin in `POST /organizations` and `PATCH /users/:id`; users edit their own `name`, `phone` and `address` through `PATCH /users/me` (`username`, `email`, role and status stay read-only there). `phone` is E.164-ish (`+` optional, 7–15 digits, no spaces); `address` is at most 200 characters.
* **Tanks.** The name is trimmed, 1–50 characters, unique within the organization ignoring case (409 `tank_name_taken`). Tanks are deactivated, never deleted; an inactive tank can still be renamed and still accepts readings. Any member lists the organization's tanks (ordered by name); `tank:create` and `tank:write` change them. A tank of another organization is 404 `tank_not_found`.
* **Own account.** A user cannot delete or deactivate their own account.
* **Admin-action log.** Every successful admin action writes one structured pino line (`msg: "admin_action"`) with `{ action, actorId, organizationId, targetId, details }` through `AdminActionLogger` (`common/audit/`), after the change is saved. Failed attempts (403, 404, 409, validation) and changes that change nothing (the same tank name, the same permission list) are not logged. `details` says what changed and never carries a password, hash or token. A durable `AuditLog` table is in the parking lot (`progress.md`).
  * `organization.create` (target: the organization; details `{ name, adminId }`), `organization.transfer_admin` (target: the new admin; details `{ previousAdminId, previousAdminRoleId }`).
  * `user.create` (details `{ roleId }`), `user.role_change` (details `{ from, to }`, role ids), `user.deactivate`, `user.activate`, `user.reset_password`, `user.delete` (super admin; details `{ username }`).
  * `user.password_change`: the user's own change; actor and target are the same account; no details.
  * `organization_role.update` (target: the `OrganizationRole` row; details `{ role, added, removed }`, permission keys).
  * `tank.create` (details `{ name }`), `tank.update` (details: only the fields that changed, each `{ from, to }`, for `name` and `isActive`).
  * `batch.create` (details `{ code }`), `batch.update` (details: only the fields that changed, each `{ from, to }`), `batch.close` (details `{ status, closedAt }`), `batch.reopen` (no details).
  * `batch.assignment_add` (details `{ assignmentId, tankId, startedAt }`), `batch.assignment_update` (details `{ assignmentId, changes }`, each `{ from, to }` for `startedAt`/`endedAt`), `batch.assignment_delete` (details `{ assignmentId, tankId, startedAt, endedAt }`), `batch.transfer` (details `{ fromTankId, toTankId, at, fromAssignmentId, toAssignmentId }`).
  * A user's `name` change is not logged. One `PATCH /users/:id` can write more than one line (for example a role change and a deactivation).

## Auth

### Login and per-request checks

* `POST /auth/login` takes `username` + `password` (lowercased and trimmed before lookup). The body returns `access_token`; the refresh token is set only as an httpOnly cookie `refresh_token` (Path `/auth/refresh`).
* Authenticated routes are rate limited per user id, not per IP (field staff share public IPs); values are in `progress.md` → Rate limits.
* The JWT carries only `sub` (+ `email`, which may be null). Permissions are never in the token.
* Access token lifetime: `TOKEN_EXPIRATION`, default `1h`; the pilot uses `15m`, because a short access token bounds how long an older device keeps working after a takeover.
* Password policy: new passwords are 6–72 characters with at least one letter and one number; login accepts 6 or more characters and has no maximum.
* Rate limits: routes with a valid token are limited per user id (default 120/min; `POST /readings/sync`, `PATCH /readings/{id}` and `DELETE /readings/{id}` are 30/min); `/auth/login` 10/min per username (lowercased) plus a loose ceiling of 120/min per IP; `/auth/refresh` 60/min per IP; other tokenless routes 100/min per IP. Authenticated traffic is never limited by IP, because field staff share public IPs (hatchery Wi-Fi, mobile-network CGNAT). The login ceiling per IP is loose for the same reason: it only stops floods, it never identifies a person. Values: `progress.md` → Rate limits.
* A 429 returns `code: rate_limited` and a `Retry-After` header that CORS exposes to the browser.

### Refresh tokens

* `POST /auth/refresh`, `POST /auth/refresh/logout`. (The cookie Path is `/auth/refresh`, so `POST /auth/logout` never receives the cookie from a browser.)
* Separate `RefreshToken` model; the token is stored as a SHA-256 hash (not bcrypt: random salting breaks direct lookup by hash, and slowness is unneeded for high-entropy tokens).
* Rotation: each refresh runs in one transaction. The used token is revoked with a conditional update (`revoked = false`); if no row changed, another request already rotated it. The new token keeps the `familyId`, and the old row stores `replacedByTokenId`.
* Grace window: `REFRESH_GRACE_MS` (default 30000). A revoked token whose successor is younger than the window and still active is accepted once more the use is claimed atomically (`graceUsedAt`) and the new child joins the same family. The earlier child is not revoked, so a stale cookie from reordered responses still works. A second attempt inside the window answers 401 `session_revoked` without revoking the family (it cannot be told apart from a retry, and revoking would log out the client that already succeeded). Only the hash is stored, so the same successor cannot be returned again and still active.
* Reuse: a revoked token outside the grace window revokes its whole family and answers 401 `session_revoked`. An unknown or expired token answers 401 `unauthorized`.
* Single session: a successful login revokes every refresh token of the user, so the older device gets `session_revoked` at its next refresh. Its access token stays valid until it expires (the JWT carries only `sub`), which is why the access lifetime must be short.
* Password change and reset revoke all refresh tokens (change also issues a fresh pair); deactivation and admin reset do the same. `isActive` is already checked on every request.
* Lifetime: `REFRESH_TOKEN_TTL_MS` (14 days) counted from each rotation, so it is **sliding**. No absolute maximum age yet (parking lot).
* Cookie flags: `COOKIE_SECURE`, `COOKIE_SAME_SITE` (`none` requires `COOKIE_SECURE=true`). Production target: frontend and API under one registrable domain (`app.`/`api.` subdomains) so `lax` works.

### Public signup

There is no public signup. Users are created only by the super admin (first admin) and by org admins (`POST /users`). The frontend never implements signup.

## Email

* `EMAIL_ENABLED=false` is the default: no mail service is paid for in the pilot. The email address is optional, globally unique when present, shown to admins when set, and unused for login; users without one cannot use email recovery, so admin reset is their recovery path.
* When disabled, `forgot-password`, `reset-password` and `verify-email` answer 503 `email_disabled`. Password recovery is the admin-driven reset.
* The sending code (`EmailService`, BullMQ processor, `EmailVerification`, `PasswordResetToken`) stays dormant. Turning email on later means flipping the flag and setting the SMTP variables (a provider with a free tier, e.g. Brevo, was considered). Verified emails will be required before email-based reset is trusted.

## Error contract

* Envelope: `{ success: false, statusCode, code, path, message, errors?, timestamp }`.
* `code` is a stable machine code (snake_case) and is what the frontend maps to i18n text. `message` is English developer text and is never shown to users.
* A validation error has `code: validation_failed` at the top and the details in `errors[]`.
* Field problems come as `errors: [{ field, code, params }]`. The code list is in `progress.md` → Error codes.
* `HttpExceptionFilter` maps Prisma errors: `P2025` → 404, `P2002` → 409, `P2003` → 409. Services throw `AppException(status, code, message)` when the frontend needs a specific code; plain Nest exceptions get a default code from the status (`src/common/errors/`).

## Readings sync invariants

The sync contract behaviour is in `progress.md`; shapes are in OpenAPI. The rules that must never break:

* The client never sends `createdById`, `syncedAt` or `organizationId`. The server derives them (token and `now()`).
* The client UUID is the primary key and the idempotency key. The first write wins; a repeat from the same user is a `duplicate`, never an overwrite.
* A tank must belong to the caller's organization (super admin: any); otherwise `tank_not_found`.
* The sync DTO validates only the envelope (`items` is a non-empty array of at most 100; body at most 100 KB). Never use `@ValidateNested` there: items are validated in the service, so one bad item never blocks its chunk.
* Only a bad envelope is HTTP 400 (`validation_failed`, `field: items`). Every item problem is a per-item `rejected`. Every result carries `index`; `id` is echoed only when the item had a string `id`.

## Environment variables

The full table with defaults is in `README.md`; keep it synchronized with `env.validation.ts` and `.env.example`.

* `JWT_SECRET` has no fallback and must fail fast when missing.
* `TOKEN_EXPIRATION` must carry a unit (`1h`, `15m`). A bare number string is read as **milliseconds** by `jsonwebtoken`.
* Set `TOKEN_EXPIRATION` explicitly in production.
* Every variable the code reads must be in the Zod schema, so a wrong value fails at startup instead of becoming `NaN`.

## Known footguns

### Prisma migration renames

`prisma migrate dev` does not reliably detect renames and may generate drop + add. For tables with real data, edit the generated SQL to use `RENAME`.

### Stale build files

```bash
rm -rf dist *.tsbuildinfo
```

Do not delete `tsconfig.json`.

### DATABASE_URL

Prisma loads `.env`, but shell tools such as `psql` need `DATABASE_URL` exported. A shell-level `DATABASE_URL` overrides `.env`. When Prisma seems to use the wrong database: `echo $DATABASE_URL`.

### Partial unique indexes

Prisma has no native syntax for them. Create the migration with `pnpm prisma migrate dev --name x --create-only`, add the SQL by hand, then apply.

### Verify file changes

Do not assume an edit reached the disk. Check with `cat` or `grep` before migrations or server restarts.

### IDs

All models use `@default(uuid())`. A `cuid()` ID is legacy.

### Swagger

`persistAuthorization: true` is intentionally enabled in `main.ts` so the bearer token survives a page refresh. The JSON is served at `/api-json`.

## Versioning

Semantic Versioning; the version lives only in `package.json`. While `0.x`, a feature or breaking change bumps MINOR and a fix bumps PATCH. `1.0.0` is the first use with real hatchery data. Bump at release, not per commit, and tag the release commit `vX.Y.Z`.

* PATCH → bug fixes
* MINOR → backward-compatible features
* MAJOR → breaking changes

## References

* Setup: `SETUP.md` and `.env.example`
* Commands: `project-commands.md`
* Tasks, API contract, decisions: `progress.md`
* Schema: `prisma/schema.prisma` and `prisma/migrations`; database-only rules: `database.md`