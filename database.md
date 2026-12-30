# Database

`prisma/schema.prisma` is the schema source of truth; `prisma/migrations/` contains the migration SQL. This file keeps only database rules and field meanings the schema cannot express. Permission and tenant rules live in `AGENTS.md`; API-visible behaviour lives in `progress.md` and `openapi.json`.

## Identity and stored secrets

* Every model uses `@default(uuid())` for `id`; do not introduce `cuid()`.
* API user-creation paths normalize `username` and `email` (when present) to lowercase, and login lowercases `username` before lookup. `User.email` is nullable; the unique indexes are case-sensitive, so stored values must stay normalized and email uniqueness applies only when an address is set.
* `User.password` is a bcrypt hash.
* `RefreshToken.token` is a SHA-256 hash of the raw token; the plaintext token is never stored.
* `RefreshToken.deviceName` is the session device label (client-supplied or derived from the User-Agent; `null` on sessions older than the column). `sessionStartedAt` is when the session (the `familyId` family) began; it is copied to every rotated child, while `createdAt` of the newest family token is the last use.
* `EmailVerification.token` and `PasswordResetToken.token` are stored unhashed because they are high-entropy emailed tokens.

## User deletion and hard deletes

* Deleting a user cascades only through the auth/token tables (`EmailVerification`, `PasswordResetToken`, `RefreshToken`). Domain relations use `Restrict`, so a user who owns readings or revisions cannot be hard-deleted.
* There is no user soft delete.
* Never hard-delete a `Reading`: use `deletedAt`/`deletedById` and write a `ReadingRevision`.
* Never hard-delete a `Tank`: deactivate `isActive`; tank and reading history must remain.

## Reading fields

* `Reading.id` is the client-generated UUID and idempotency key; a soft-deleted id stays taken.
* `syncedAt` is the server receipt time and never changes; the correction window counts from it.
* `updatedAt` is the correction/concurrency version sent back as `expectedUpdatedAt`; a correction sets it to `max(now, previous updatedAt + 1ms)`.
* `deletedAt`/`deletedById` mean soft-deleted: hidden from lists and detail, while the id remains reserved.
* `ReadingRevision` stores the previous tank, `recordedAt`, measurements, note and `updatedAt` before a correction or delete, in the same transaction.

## SyncMarker

* One row per `(organizationId, resource)`; no row means "never written" and `GET /sync/state` returns `null` for that resource.
* `changedAt` uses the database clock inside the same transaction as the write and is strictly increasing per row.
* `readings` moves when an existing reading is corrected or deleted, not when a new reading is synced.

## Tank uniqueness

* `Tank @@unique([organizationId, name])` is case-sensitive in Postgres; the service enforces case-insensitive uniqueness and returns 409 `tank_name_taken`.

## Production batch tables

`Batch`, `BatchTank` and `BatchEvent` are in `schema.prisma` (T31–T33). DB-only rules:

* `Batch` is never hard-deleted. `Batch.code` is unique per organization in Postgres but case-sensitive like `Tank`; the service enforces case-insensitive uniqueness and returns 409 `code_taken`.
* `BatchTank` intervals are half-open `[startedAt, endedAt)` with `endedAt` after `startedAt`; one tank's intervals never overlap. Enforced in the service transaction plus the partial unique index `BatchTank_one_open_per_tank` (`endedAt IS NULL`). Partial indexes are manual SQL — review generated migrations so it is not dropped.
* `BatchTank` overlap for closed intervals is a service check only; the partial index covers open assignments as a backstop.
* `BatchEvent.id` is the client-supplied UUID idempotency key (primary key, not generated); a soft-deleted id stays taken because the row keeps its primary key. `payload` is `Json` and validated per `type` in the service; there is no FK to a payload schema.
* `SyncMarker` has a `batches` resource moved by every batch, assignment and event write, deletes included.
* `Reading` is unchanged; batch readings are derived from live readings inside assignment intervals.
* `20261217130000_backfill_batch_role_permissions` is a one-off data step: it appends the missing batch keys to `manager`/`staff` `OrganizationRole` rows only and moves their `organizationRoles` marker; it is idempotent.

## Manual SQL in migrations

* `20260925105204_init` adds `User_isSuperAdmin_unique_true`, a partial unique index that allows one super admin. `schema.prisma` cannot express partial indexes; when generating a new migration, review the SQL so the index is not dropped.
* `20261217120000_add_production_batches` ends with `BatchTank_one_open_per_tank`, a partial unique index allowing one open assignment per tank. Same review rule applies.
* `20261117203430_add_reading_corrections` ends with `UPDATE "Reading" SET "updatedAt" = "syncedAt"` to backfill `updatedAt` for existing readings. It is a one-off data step.

## Seed

`pnpm prisma db seed` runs `prisma/seed.ts`: it upserts the global `admin`, `manager` and `staff` role templates, then creates the `SEED_SUPER_ADMIN_*` super admin only when no super admin exists. Rerunning updates role templates but never replaces the super admin. The seeded super admin is created verified and does not have to change password. The seed lowercases the username but only trims the email, so keep `SEED_SUPER_ADMIN_EMAIL` lowercase.
