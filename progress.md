# Progress

## Task plan

Next task ID: T35.

- **T31 — done** Production batches slice 1: the four `batch` permission keys, schema and both migrations (schema plus the `OrganizationRole` data migration), batch create with `tankIds`/list/detail/edit/close/reopen and the `batches` sync marker. Contract: Production batches below.
- **T32 — done** Batch assignment add/edit/delete, transfer and `GET /batches/{id}/readings`.
- **T33 — done** Batch events (create/list/edit/delete with idempotency), server derived values and `recentEvents`.

## API contract

`openapi.json` is authoritative for paths, request bodies, response fields, HTTP statuses and declared error codes. This section keeps only behavior the schema cannot express. Errors use `{ success:false, statusCode, code, path, message, errors?, timestamp }`; validation failures use top-level `validation_failed` and `errors[]`.

### Access, tenancy and permissions

* Tenant scope follows `AGENTS.md` → Tenant isolation. Endpoints that accept `organizationId` (`GET`/`POST /users`, `GET /organization-roles`, `GET`/`POST /tanks`) resolve exactly one organization and require the super admin to name it. Endpoints that derive the organization from the caller (`GET /readings`, the organization reading lists, `GET /sync/state`, reading detail/correction) require `caller.organizationId`; the super admin has none and gets 403 `no_organization`. Target-specific user, organization-role and tank calls take no organization parameter; cross-organization targets are 404 and the super admin may touch targets across organizations, with self/admin protections still applying.
* `GET /users/me` and `PATCH /users/me/password` are the only authenticated endpoints allowed while `mustChangePassword` is true; every other authenticated endpoint answers 403 `must_change_password`.
* Permission key scopes and the grant rules are in `AGENTS.md` → RBAC. Endpoint guards: `GET /users`=`user:read`, `POST /users`=`user:create`, `PATCH /users/:id`=`user:write`, `POST /users/:id/reset-password`=`user:reset-password`, `DELETE /users/:id`=platform `user:delete`; `/roles` and `/organizations` use their platform `role:*`/`organization:*` keys; `GET /organization-roles` needs no key for a member, `PATCH /organization-roles/:id` needs `organization-role:write`; `GET /tanks` and `GET /sync/state` need no key for a member, `POST /tanks`=`tank:create`, `PATCH /tanks/:id`=`tank:write`; `POST /readings/sync`=`reading:create`, `GET /readings` needs no key but returns only the caller's own readings, the two organization reading lists need `reading:read-all`, `GET /readings/{id}` is author or `reading:read-all`, and `PATCH`/`DELETE /readings/{id}` need `reading:create` plus authorship.

### Auth, users, organizations and tanks

* `POST /auth/login` takes username and password, returns `access_token` and sets the httpOnly `refresh_token` cookie (Path `/auth/refresh`). A successful login keeps up to `MAX_SESSIONS_PER_USER` sessions (default 3, 1–10); when the account is full it answers 409 `session_limit_reached` with the session list in `errors[0].params.sessions` (only after a correct password), and repeating the login with `revokeSessionId` ends the chosen session first.
* `POST /auth/refresh` rotates the refresh token and sets a new cookie. A revoked token inside the grace window may be retried once; reuse outside the window revokes the whole family. Unknown/expired answers 401 `unauthorized`; a deactivated user answers 401 `user_inactive`. Refresh lifetime is sliding by design; an absolute maximum age is parked.
* `POST /auth/refresh/logout` is the browser-usable logout. `POST /auth/logout` exists but is unusable from a browser because the cookie Path is `/auth/refresh`.
* `POST /auth/login` accepts an optional `deviceName` (trimmed, 1–60 characters, no control characters; derived from the User-Agent as "Browser on OS" when absent) stored on the new session, and the access token carries the session id (`sid`, the refresh-token family id). `GET /auth/sessions` lists the caller's active sessions as `{id, deviceName, startedAt, lastUsedAt, current}` (newest `lastUsedAt` first; `deviceName` falls back to "Unknown device"); `DELETE /auth/sessions/{id}` revokes one of the caller's sessions (404 `not_found` for any other id, revoking the current one is allowed). Password change keeps the caller's device label with a new `startedAt`. The session list never shows an IP: the real visitor IP is not available behind Vercel, so only the device label is stored.
* `GET /auth/verify-email`, `POST /auth/forgot-password` and `POST /auth/reset-password` answer 503 `email_disabled` while `EMAIL_ENABLED=false`. There is no public signup.
* `PATCH /users/me/password` requires the current and new password, clears `mustChangePassword`, revokes all existing refresh tokens and returns a fresh access token plus refresh cookie. It works while the password is temporary.
* `PATCH /users/me` updates only the caller's `name`, `phone` and `address`; `null`/empty clears a field, `username`/`email`/role/status are read-only, and it is not allowed while `mustChangePassword`.
* User, organization, role and tank business rules are in `AGENTS.md` → Business rules and RBAC. Contract-visible endpoint behavior: `GET /users` always lists one organization newest first with no filter/search; `POST /users` takes an organization `roleId` (never `admin`) and creates with a temporary password and `mustChangePassword`; admin password reset does the same; deactivation and admin password reset revoke all sessions; resetting a deactivated account is allowed and does not reactivate it; `POST /users/:id/reset-password` is refused for the caller's own account and, except for the super admin, for the organization's admin; `DELETE /users/:id` returns 409 when the user owns readings.
* `email` is optional on `POST /users` and on the first admin in `POST /organizations`; when present a duplicate gives 409 `email_taken`.
* `phone`/`address` are optional on `POST /users`, the first admin in `POST /organizations`, `PATCH /users/:id` and `PATCH /users/me`. `phone` strips spaces/hyphens before validation, stores a Bangladeshi local `01[3-9]…` mobile as `+880…`, otherwise requires E.164-ish, and `""`/`null` stores `null`; `address` is at most 200 characters.
* `/roles` is platform-only; templates affect only organizations created afterwards and `role:delete` has no endpoint. `POST /organizations` creates the organization, copies role templates and creates the first admin in one transaction; transfer-admin rules are in `AGENTS.md`.
* `GET /organizations` (super admin) list items also carry `userCount` (all users, active or not), `tankCount` (tanks are never deleted), `batchCount`, `activeBatchCount` (status `active`), `readingCount` (live readings only, soft-deleted excluded) and `lastReadingAt` (the latest live reading's `recordedAt`, ISO or `null`). These are row counts, not database size.
* `POST /users`: `roleId` `admin` → 403 `permission_denied`; a role not in the organization → 400 `bad_request`.
* `PATCH /users/:id`: a target outside your organization or a super admin account → 404; giving `admin` → 403 `permission_denied`; changing your own role or active flag → 409 `cannot_target_self` (your own `name`, `phone` and `address` are allowed).
* `POST /organizations/:id/transfer-admin`: unknown organization or a user outside it → 404; inactive new admin → 409 `conflict`; the user is already the admin, or `previousAdminRoleId` is `admin` → 400 `bad_request`.
* `PATCH /organization-roles/:id`: a row of another organization → 404; the `admin` row → 403 `permission_denied`; a platform or unknown key → 400 `validation_failed` (`not_allowed`).
* `PATCH /tanks/:id` with no field → 400 `bad_request`.
* `GET /organization-roles` is member-readable; the `admin` row is always present, has every org key and `editable=false`. `PATCH /organization-roles/:id` replaces the full org-level permission list under the grant rule in `AGENTS.md`.
* `GET /tanks` lists the resolved organization including inactive tanks ordered by name; tank name uniqueness, inactive-tank and cross-organization rules are in `AGENTS.md` → Business rules.
* Permission and role changes are enforced on the next request. The client's `permissions` copy changes only when `GET /users/me` is fetched again; the frontend refetches on start, `online`/foreground and after 403 `permission_denied`.

### Reading lists and change markers

* `GET /readings` needs an organization member and returns only readings whose `createdById` is the caller. Deleted readings are excluded. Results are newest first by `recordedAt` then `id`; pagination is cursor-based with no `total` because readings keep arriving while the client pages.
* `GET /readings/organization` requires `reading:read-all` and lists live readings of the caller's organization. It supports the declared filters plus `order`; a `tankId` from another organization is 404 `tank_not_found`, an unknown `userId` gives an empty list, and there is no `total` or server-side aggregate.
* `GET /readings/organization/latest` requires `reading:read-all` and returns the newest live reading of each tank that has one, including inactive tanks. Tanks without readings are absent and no order or aggregate is promised.
* `GET /readings/{id}` returns the current reading to its author or a `reading:read-all` holder in the same organization. A deleted reading, a reading of another organization or another user's reading without `read-all` is 404 `reading_not_found`. Its purpose is to fetch current state after 409 `stale_reading`.
* `GET /sync/state` is available to any organization member and returns one opaque marker per resource: `organization`, `tanks`, `organizationRoles`, `readings`, `users`. Each value is an ISO UTC timestamp or `null` when never written. The client stores the last seen value per resource and refetches when it differs; it never compares markers with the phone clock. Read the marker first, then fetch the list, and store the marker read before the fetch: a write in between then causes one extra refetch, never a missed change.
* Markers move only forward (`GREATEST(database clock, previous value + 1 ms)`) inside the same transaction as the write, deletes included, so a failed write never moves a marker and two writes in the same millisecond still differ. A write that changes nothing still moves the marker, causing one harmless refetch.
* The `readings` marker moves on corrections and deletes, not on newly synced readings. The `users` marker moves on changes visible in `GET /users`: user create, profile update, temporary-password reset, own password change, delete and the role changes of admin transfer; it does not move on login, logout, refresh or email verification. The `organization` marker moves on organization create and will move on a future rename.

### Readings sync (T15)

Request and response shapes are in OpenAPI. HTTP 200 is returned for any well-formed request, even when every item is rejected; only a bad envelope is HTTP 400 `validation_failed`. Pending items stay pending on 401/403/429/5xx and network errors; on 429 wait for `Retry-After` before retrying.

| status | meaning | client action |
|---|---|---|
| `created` | stored; carries `updatedAt` and `editableUntil` | mark synced and keep both values |
| `duplicate` | same `id` already stored by the same user; the payload is ignored and `identical` reports whether stored values equal sent values; carries current `updatedAt`, `editableUntil` and `deleted` | mark synced and keep values; warn when `identical=false`; when `deleted=true`, drop the local copy because the server copy is the truth |
| `rejected` | not stored; carries field errors | mark failed, show the field code's text and allow fix-and-resend with the same `id`, except `id_conflict`, which needs a new UUID |

Server rules:

* The client UUID is the primary key and idempotency key. First write wins; a repeat by the same user is `duplicate`, never an overwrite. The same `id` from another user is rejected `id_conflict`.
* The server derives `createdById` and `syncedAt`. Client-sent `createdById`, `syncedAt`, `organizationId` or any other non-schema field rejects the item as `not_allowed`.
* `tankId` must belong to the caller's organization (the super admin may use any organization); inactive tanks are accepted. Otherwise the item is rejected `tank_not_found`.
* `recordedAt` must have a time zone, must not be before the floor declared in OpenAPI and must not be more than `READING_FUTURE_TOLERANCE_MS` in the future (`recorded_at_in_future`).
* Hard limits cover impossible values only, not ideal ranges: dangerous but possible readings are stored. Ideal ranges and review flags remain open decisions.
* `note` is trimmed, limited by the declared schema and an empty note is stored as `null`.
* `identical` compares `tankId`, `recordedAt` as an instant, the four measurements and `note`.
* Permission changes are enforced immediately by the server; pending items stay pending on 403. The client learns the new permissions at its next `GET /users/me`.

### Corrections

The author may correct or delete a synced reading only during a bounded window; nobody else can, including the organization's admin.

* The window is `READING_EDIT_WINDOW_HOURS` from `syncedAt` (server receipt time, so a late entry is still correctable); a correction does not extend it. `editableUntil` is returned on every reading: `syncedAt` plus the window for an author who holds `reading:create`, otherwise `null`. It may lie in the past. The client may use it to hide the edit button, but the server decides.
* `PATCH` uses the sync item's value rules (`recordedAt` timezone/floor/future tolerance, hard limits, trimmed note with empty stored as `null`); server-owned fields are refused and `note: null` or empty clears the note.
* `PATCH /readings/{id}` requires `reading:create`, `expectedUpdatedAt` and at least one change field. Checks run in this order: request validation; 404 `reading_not_found` for missing, deleted or other-organization readings; 403 `not_author`; 404 `tank_not_found` when a changed `tankId` is not a tank of the organization (an unchanged `tankId` is not checked again, and inactive tanks are accepted); a body whose sent fields already hold those values returns 200 without changes; 403 `edit_window_closed`; 409 `stale_reading` when `expectedUpdatedAt` is not the stored `updatedAt`.
* A successful correction updates the reading, stores the previous values in `ReadingRevision` and moves the `readings` marker in one transaction. The optimistic update also guards against a lost race; a lost race answers 409 `stale_reading`.
* `DELETE /readings/{id}` requires `reading:create` and no body or `expectedUpdatedAt`: deleting means "remove whatever is stored". It is a soft delete, stores the previous values in `ReadingRevision`, moves the `readings` marker and returns `{ message }`. Checks are 404 `reading_not_found`, 403 `not_author`, then 403 `edit_window_closed`.
* Repeating `DELETE` on a reading already deleted by the same author answers 200; anyone else gets 404. A deleted reading's id stays taken, so syncing it again returns `duplicate` with `deleted=true` and the server copy remains the truth.

## Production batches (T31–T33 done)

All three slices are implemented and in `openapi.json`. Tenant rules are like tanks: list/create resolve one organization and the super admin names `organizationId`; target-specific calls are 404 across organizations.

### Model

* `Batch`: `id`, `organizationId`, `code` (≤30, unique per organization ignoring case, generated `B-001`, `B-002`… when absent), `source` (required, trimmed, ≤100), `startedAt`, `initialCount` (integer 1–1,000,000,000), `initialStage`, `status` (`active`|`completed`|`discarded`), `closedAt`, `closeNote` (≤500), `createdBy`, `createdAt`, `updatedAt`.
* `BatchTank` (assignment): `id`, `batchId`, `tankId`, `startedAt`, `endedAt` (`null` while open), `updatedAt`.
* `BatchEvent`: `id` (client UUID), `batchId`, `type`, `occurredAt`, `payload`, `createdBy`, `createdAt`, `updatedAt`, soft delete.
* Stages are a server constant, extendable: `nauplius`, `zoea`, `mysis`, `pl`, `other`.
* `startedAt`, `closedAt` and `occurredAt` are ISO 8601 datetimes with a time zone.
* `Reading` is not changed. A batch's readings are the live readings of its tanks inside each assignment interval.

### Assignment rules

* Intervals are half-open `[startedAt, endedAt)`: touching is allowed, `endedAt` must be after `startedAt`, an open assignment has no upper limit.
* The intervals of one tank never overlap, open or closed: service check in a transaction plus a partial unique index for open assignments → 409 `tank_occupied` with the tank ids in `params`.
* A batch may hold several tanks (split). An assignment lies inside the batch window. Backdating is allowed.
* An inactive tank cannot be newly assigned; deactivating a tank does not change its assignments. Tank and batch belong to the same organization.
* Assignments can be added, edited, deleted and transferred only on an active batch.

### Batch lifecycle

* Closing sets `status` `completed` or `discarded` and ends all open assignments at `closedAt` (default now; must be after the batch start and every assignment start and not beyond now + `READING_FUTURE_TOLERANCE_MS`, else 400 `out_of_range` on `closedAt`).
* Reopen only sets the batch `active` and clears `closedAt` and `closeNote`; it restores no assignment.
* Batches are never deleted.

### Events

* Types and payloads: `note` `{text ≤500}`; `stage_change` `{stage}`; `count_update` `{count integer 0–1,000,000,000, method sample|estimate|harvest}`; `sale` `{count integer 1–1,000,000,000, buyer ≤100 optional}`. A count above 1,000,000,000 is 400 `out_of_range` with `params.max`. No price or payment (a later billing module).
* `count_update` is the number alive in all the batch's tanks at `occurredAt` (already sold ones are not in it).
* Idempotent: the same `id` by the same user answers `duplicate` with `identical` true|false (first write wins); the same `id` by another user → 409 `id_conflict`; a deleted id stays taken. `POST` returns `{status: created|duplicate, identical?, event}` where the event carries `updatedAt` and `editableUntil`.
* `editableUntil` = server creation time + `READING_EDIT_WINDOW_HOURS`; `null` when the caller cannot edit.
* Edit: author only, within the window, with `expectedUpdatedAt` (409 `stale_event`). Delete: the author inside the window with the type's permission deletes without a log entry; any `batch:write` holder deletes any event at any time (logged as `batch.event_delete` when it is another user's event or the author past the window); otherwise 403 `edit_window_closed` for the author and 403 `not_author` for anyone else.
* The permission needed to add a type is needed for the author to change it.
* Allowed types for add, edit and delete: `active` = all four; `completed` = `note`, `sale`; `discarded` = `note`. Otherwise 409 `batch_closed`.
* `occurredAt` and `startedAt`: not before 2020-01-01, not more than `READING_FUTURE_TOLERANCE_MS` in the future; an event is not before the batch start.

### Derived values (server, in list and detail)

* `currentStage`: latest `stage_change` by `occurredAt` (ties by `createdAt`), else `initialStage`.
* `currentCount`: latest `count_update` minus sales with a strictly later `occurredAt`, or `initialCount` minus all sales when there is no `count_update`; never below 0.
* `soldCount`: sum of all sales. `survivalPercent`: `(currentCount + soldCount) / initialCount * 100`, one decimal, not clamped, may exceed 100.
* A sale larger than `currentCount` is accepted (counts are estimates).
* `dayNumber` is not returned: the client computes it from `startedAt` as calendar days in Asia/Dhaka, the stocking day being day 1. There is no organization time zone setting.

### Response shape (complete from slice 1)

* List item: `id`, `code`, `source`, `startedAt`, `initialCount`, `initialStage`, `status`, `closedAt`, `closeNote`, `createdBy {id, username, name}`, `createdAt`, `updatedAt`, `openTankIds`, `currentStage`, `currentCount`, `soldCount`, `survivalPercent`. Before events exist the derived values are `initialStage`, `initialCount`, 0 and 100.
* Detail: the list item plus `assignments [{id, tankId, startedAt, endedAt, updatedAt}]` and `recentEvents` (last 20, same item shape as the events list).

### API

Tenant rules like tanks: the super admin names `organizationId` on list and create. Default rate limit.

* `GET /batches` (`batch:read`): filters `status`, `tankId` (any assignment), `from` (inclusive) and `to` (exclusive) on `startedAt`; `page` default 1, `pageSize` default 10 max 100; newest `startedAt` first, ties by `id`.
* `POST /batches` (`batch:write`): `{code?, source, startedAt, initialCount, initialStage, tankIds (>=1)}`; creates the open assignments (`startedAt` = batch `startedAt`) in one transaction.
* `GET /batches/{id}` (`batch:read`).
* `PATCH /batches/{id}` (`batch:write`), active only: `code`, `source`, `startedAt`, `initialCount`, `initialStage`, with `expectedUpdatedAt` (409 `stale_batch`). A `startedAt` that leaves an assignment or event outside the window is rejected.
* `POST /batches/{id}/close` (`batch:write`) `{status: completed|discarded, closedAt?, closeNote?}`; `POST /batches/{id}/reopen` (`batch:write`).
* `POST /batches/{id}/tanks` `{tankId, startedAt?}`; `PATCH /batches/{id}/assignments/{assignmentId}` `{startedAt?, endedAt?, expectedUpdatedAt}` (release = set `endedAt`; 409 `stale_assignment`); `DELETE` the same; `POST /batches/{id}/transfer` `{fromTankId, toTankId, at?}` atomic (all `batch:write`).
* `GET /batches/{id}/events` (`batch:read`), cursor, newest first. `POST`, `PATCH`, `DELETE` events (`batch-event:create`; `sale` needs `batch:sale`).
* `GET /batches/{id}/readings` (`batch:read`; `reading:read-all` is not needed): `tankId`, `from`, `to`, `order`, `limit`, cursor and item shape like `GET /readings/organization`.

Endpoint errors: 400 `validation_failed` (field `not_allowed` for a wrong stage, type, inactive tank, or a transfer from a tank the batch does not hold; `out_of_range` for times outside the window); 403 `permission_denied`, `not_author`, `edit_window_closed`; 404 `batch_not_found`, `tank_not_found`, `assignment_not_found`, `event_not_found` (also other organizations); 409 `code_taken`, `tank_occupied`, `batch_closed`, `stale_batch`, `stale_assignment`, `stale_event`, `id_conflict`, `conflict` (reopen of an active batch).

### Other

* `GET /sync/state` gets a `batches` marker from slice 1; it moves on every batch, assignment and event write, deletes included.
* Admin-action log: batch create, edit, close, reopen, assignment changes, and deleting another user's event.
* Batch and tank changes are online only. `POST` events must stay safe to repeat so that offline events can be added later.

### Permissions (new org keys)

* `batch:read`: list, detail, events, the batch's readings. `batch:write`: create, edit, close, reopen, assignments, transfer, delete any event. `batch-event:create`: add `note`, `stage_change`, `count_update` and change own ones. `batch:sale`: add a sale and change own sales.
* `admin`: all. `manager` template: all four. `staff` template: `batch:read`, `batch-event:create`.
* All batch migrations preserve data. T31 includes a data migration that adds the four keys to existing manager rows and `batch:read`, `batch-event:create` to existing staff rows of `OrganizationRole`, only where missing, and moves their `organizationRoles` marker.

## Rate limits (T3)

| route | key | limit per minute |
|---|---|---:|
| authenticated routes (default) | user id | 120 |
| `POST /readings/sync` | user id | 30 |
| `PATCH /readings/{id}` | user id | 30 |
| `DELETE /readings/{id}` | user id | 30 |
| `POST /auth/login` | username, lowercased | 10 |
| `POST /auth/login` | IP, loose flood ceiling | 120 |
| `POST /auth/refresh` | IP | 60 |
| other tokenless routes | IP | 100 |

Authenticated traffic is never limited by IP because field staff share public IPs (hatchery Wi-Fi and mobile-network CGNAT). The login IP ceiling only stops floods; it does not identify a person. A 429 returns `code: rate_limited` and a `Retry-After` header exposed through CORS.

## Error codes

HTTP statuses are declared per endpoint in OpenAPI. Field-level codes appear in `errors[]` as `{ field, code, params }`; response-level codes appear as top-level `code`.

| code | meaning |
|---|---|
| `required`, `invalid_type`, `invalid_format`, `too_short`, `too_long`, `out_of_range`, `invalid_uuid`, `invalid_datetime`, `not_allowed` | field validation |
| `weak_password`, `invalid_username` | password or username rules |
| `organization_required` | super admin did not name an organization |
| `invalid_credentials` | wrong username or password |
| `user_inactive` | account deactivated |
| `session_revoked` | a refresh token was reused or the password changed |
| `session_limit_reached` | login blocked because the account already has `MAX_SESSIONS_PER_USER` sessions; `errors[0].params` carries `{limit, sessions[]}` |
| `unauthorized` | missing or invalid token |
| `must_change_password` | change the temporary password first |
| `permission_denied` | missing permission or an action the caller may not perform |
| `no_organization` | user has no organization |
| `organization_mismatch` | asked for another organization |
| `org_admin_protected` | action not allowed on the organization's admin |
| `cannot_target_self` | cannot delete, deactivate, change the role of, or reset the password of yourself |
| `username_taken`, `email_taken`, `tank_name_taken`, `conflict` | uniqueness or foreign-key conflict |
| `not_found`, `tank_not_found`, `reading_not_found` | missing target or outside the caller's organization; `reading_not_found` also covers deleted readings and other users' readings without `reading:read-all` |
| `not_author` | only the author may correct or delete it (reading or batch event) |
| `edit_window_closed` | the correction/edit window has passed |
| `stale_reading` | `expectedUpdatedAt` is not the stored `updatedAt`; fetch the reading again |
| `batch_not_found` | missing batch or another organization (T31) |
| `assignment_not_found`, `event_not_found` | missing assignment or event, or another organization (`assignment_not_found` T32; `event_not_found` T33) |
| `code_taken`, `tank_occupied`, `batch_closed`, `stale_batch` | batch conflicts (T31) |
| `stale_assignment` | `expectedUpdatedAt` of an assignment edit is not the stored `updatedAt` (T32); `stale_event` is the same for a batch event (T33) |
| `id_conflict`, `recorded_at_in_future` | item level in sync; `id_conflict` also answers 409 on batch event create when another user already took the id (T33); see Readings sync |
| `email_disabled` | email features are switched off |
| `rate_limited` | throttled; response has `Retry-After` |
| `validation_failed` | top-level code of a validation error; details are in `errors[]` |
| `payload_too_large` | request body over 100 KB |
| `bad_request` | generic bad request without a specific code |
| `internal_error` | unexpected server error |

## Decisions log

* 2026-10-15: Refresh tokens are stored as SHA-256 hashes and sent only in an httpOnly cookie, and permissions are never in the JWT, so revocation is effective and tokens carry no stale permissions.
* 2026-10-17: User deletion is super-admin only; reading foreign keys stay required rather than `SetNull` or name snapshots, so reading history cannot silently lose its author.
* 2026-10-18: A user belongs to exactly one organization and each organization has exactly one admin, never zero; the super admin creates the first admin and transfer is super-admin-only so staff cannot remove the only administrator.
* 2026-10-18: Roles are global templates copied into each organization's `OrganizationRole` rows so hatcheries can differ; the org admin cannot edit the `admin` row or grant platform keys.
* 2026-10-18: Login uses a globally unique lowercase username; email is not a login key. There is no public signup: the super admin creates the first admin and org admins create users.
* 2026-10-18: Admin-created users get a temporary password and `mustChangePassword`; admin-driven reset replaces email reset because no paid mail service is used in the pilot (`EMAIL_ENABLED=false`, sending code dormant).
* 2026-10-19: The pilot access-token lifetime is 15 minutes because a short token bounds how long an older device works after takeover. Refresh lifetime is sliding on purpose; absolute maximum age is parked.
* 2026-11-07: Nobody can grant a permission key they do not hold; removing keys is allowed because the org admin already controls who receives `organization-role:write`. This closes privilege escalation through role editing.
* 2026-11-08: Reading value limits guard impossible values only, not ideal ranges, so a dangerous but possible reading is stored for review rather than lost at the edge.
* 2026-11-10: Production uses Render, Neon and Vercel with the frontend proxying `/api/*`; this keeps the refresh cookie first-party. `TRUST_PROXY=3`, not 4, because Vercel preserves a client-sent `X-Forwarded-For` entry and counting it would let callers forge `req.ip`.
* 2026-11-12: New passwords are 6–72 characters with a letter and a number. The 72 maximum exists because bcrypt ignores bytes beyond 72, which would create a false sense of strength; a shorter maximum was declined for the same reason.
* 2026-11-12: App and migration connections use Neon's direct non-pooler URL for now; pooling waits until traffic needs it. Redis/queues and `/queues` load only when email is enabled.
* 2026-11-14: Change markers are timestamps bumped in the write transaction, not derived from `max(updatedAt)`, because deletes would be invisible. Values move strictly forward so same-millisecond writes differ; clients compare by difference, not phone-clock ordering.
* 2026-11-17: Reading corrections are author-only inside a server-set window, use `expectedUpdatedAt` for optimistic locking and soft-delete with `ReadingRevision` history. The `readings` marker moves on corrections/deletes only, so phones refetch their window instead of receiving tombstones.
* 2026-11-23: Sync results carry `updatedAt`, `editableUntil` and (for `duplicate`) `deleted` so a phone learns the correction window without a second `GET /readings` after every sync.
* 2026-12-16: Email is optional for API-created users and the first organization admin; `User.email` is nullable and unique when present. It stays unused for login, and the seeded super admin still requires `SEED_SUPER_ADMIN_EMAIL`.
* 2026-12-16: User `phone`/`address` are optional fields; `phone` is stored E.164-ish, with Bangladeshi local mobiles converted to `+880`.
* 2026-12-17: Phone and address are not treated as private inside an organization; anyone with `user:read` sees them (owner decision).
* 2026-12-17: Batch assignments use half-open `[startedAt, endedAt)` intervals so touching assignments hand over cleanly and an open assignment has no upper bound.
* 2026-12-17: Reopen only reactivates the batch and clears `closedAt`/`closeNote`; it restores no assignment, so a closed batch's tank history stays truthful.
* 2026-12-17: Batch readings are derived from live readings inside assignment intervals; `Reading` is unchanged so phones keep syncing the same way.
* 2026-12-17: `BatchEvent.id` is the client UUID idempotency key with first-write-wins, so offline-created events can be retried safely; a deleted id stays taken.
* 2026-12-17: `dayNumber` is not returned; the client computes calendar days in Asia/Dhaka from `startedAt` so it stays correct offline and no organization time-zone setting is needed.
* 2026-12-17: Sale events carry count and buyer only; price and payment wait for a later billing module, and a sale larger than `currentCount` is accepted because counts are estimates.
* 2026-12-17: T31 includes a data migration that adds the four batch keys to existing manager/staff `OrganizationRole` rows where missing and moves their `organizationRoles` marker, so current organizations keep working.
* 2026-12-18: Every batch write (including edit, close and reopen) runs in one transaction behind the organization lock, so an assignment write cannot interleave with a close and reopen the overlap/active checks stay serialized.
* 2026-12-18: An assignment edit applies the same datetime bounds as an add (batch start, 2020 floor, future tolerance); `endedAt` cannot be unset, only moved or set (release).
* 2026-12-18: Transfer validates `toTankId` like an add but reports field errors on `toTankId`; `at` must be strictly after the open assignment's `startedAt`.
* 2026-12-18: `GET /batches/{id}/readings` returns an empty page for a batch without assignments and for a `tankId` filter outside the batch, and needs only `batch:read` — `editableUntil` still follows the caller's own `reading:create` like the organization list.
* 2026-12-19: Batch event payloads reject unknown keys per type; the create response mirrors the readings sync (`duplicate` also carries `identical` and `deleted`, and a deleted id stays taken).
* 2026-12-19: An event's `editableUntil` is `createdAt + READING_EDIT_WINDOW_HOURS` and is `null` when the caller cannot edit that event (not the author or lacks the type's permission), so the client hides edit/delete instead of guessing.
* 2026-12-19: Whole batch total; per-tank counts are a later extension if a hatchery needs them (closes former Open decision #3).

## Open decisions

| # | Decision | Needed by |
|---|---|---|
| 1 | Real hatchery value ranges (pH, temperature, salinity, oxygen) for review flags — the frontend's sample ranges are not confirmed | before `needsReview` is ever built |
| 2 | Mail provider and the day email is switched on (Brevo free tier is the candidate; needs a domain with SPF/DKIM) | when admins stop being able to handle resets |

## Parking lot

* Role-marker gap: `PATCH /roles/:id` renames do not move `organizationRoles` or `users`; bump all organization markers if renames happen.
* Refresh-token absolute maximum age with token families.
* `isLate` from `syncedAt - recordedAt`; `needsReview` after ranges are confirmed; per-species ranges.
* Pull sync with tombstones (`updatedAfter`) and a `ReadingRevision` read endpoint.
* Email switch-on: provider checklist, verification flow, email reset, invitations.
* Later VPS/domain (`app.`/`api.`, Caddy, `SameSite=lax`, `REFRESH_COOKIE_PATH=/auth/refresh`); a mail provider needs the same domain.
* `helmet` security headers (new dependency: ask the owner first).
* Uptime pinger for the Render free service.
* Post-pilot brute-force lockout; optional audit-only `deviceId`.
* Fix or remove `POST /auth/logout` (the cookie Path hides it from browsers).
* Database-level one-admin guard and a CHECK for organization/role invariants if the service rules prove fragile.
* Organization fields/rename/module permissions; custom roles per organization.
* Remove or implement the inert `includeDeleted` pagination field.
* Authenticate `/queues` before any non-local exposure.
* Email/job ops: dead-letter alerts, expired-verification cleanup, send timeout, Mailpit service.
* Repo hygiene: package name/version, `.env.example` database name, stale Jest specs, Prisma seed config before Prisma 7.
* Admin reset lets an admin take over an account; the log makes it traceable, not impossible. Revisit with the super admin being the only recovery path for a forgotten admin password.
* Durable tamper-evident `AuditLog` before the first real hatchery.
* A reading's `createdById` identifies an account, not a person.
* An ahead phone clock blocks readings (`recorded_at_in_future`); consider storing server time with a flag if field staff get stuck.
* A dedicated `invalid_current_password` code for a wrong current password (contract change).
* `render.yaml` Blueprint after verifying free-plan behaviour.
* Neon's pooled connection string (with `directUrl` for migrations) when traffic grows.
* `createdAt`/`updatedAt` on Tank, Organization and OrganizationRole.
* A trusted visitor-IP header from Vercel or a shared secret.
* Prevent `PATCH /roles/{id}` from renaming seeded templates; renaming `admin` makes organization create fail with 500.
