# Deployment, backup, and restore

This guide is provider-neutral. Run the app on Node.js 24 with a reachable PostgreSQL database. Keep secrets in the deployment platform's private configuration, never in source control or documentation.

## Deploying

1. Configure the required runtime values: `DATABASE_URL` and a strong `JWT_SECRET` of at least 32 characters. Configure the `SEED_SUPER_ADMIN_*` values only if the deployment process runs the seed.
2. Install, build, and start the API using the package scripts. Apply committed database migrations with `pnpm prisma migrate deploy`; do not use `prisma migrate dev` against production.
3. Run `pnpm prisma db seed` once when provisioning a new database, with the required seed values. The seed upserts the role templates and creates the super admin only if none exists.
4. In production, `COOKIE_SECURE` must be true. Swagger is disabled by default in production. Set `MAX_SESSIONS_PER_USER` only if the default of `3` (permitted range `1–10`) is not appropriate.

The app and Prisma CLI load the repository-root `.env` file for local use; they do not load other `.env.*` files. Deployment platforms may provide process environment variables instead. Never publish a real `.env` file.

## Encrypted backups

The workflow at `.github/workflows/backup.yml` is manually triggered from GitHub Actions (`Actions` → `Encrypted database backup` → `Run workflow`); it is not scheduled. Keep the repository private before enabling backups because repository users can access workflow artifacts.

Configure these GitHub Actions repository secrets:

| Secret | Contents |
|---|---|
| `BACKUP_DATABASE_URL` | Direct PostgreSQL connection URL; a dedicated read-only role is preferred |
| `AGE_PUBLIC_KEY` | The age public recipient only; keep the corresponding private key offline |

The workflow uses the PostgreSQL 18 client to create and validate a custom-format dump, encrypts it with age, removes the plaintext dump, and uploads only the encrypted artifact. Artifacts are retained for 30 days. Keep a separate encrypted copy outside GitHub and store the private key in two secure offline locations. The workflow currently runs only when manually dispatched, so trigger it before risky database work and verify the run succeeded.

## Restore drill

Periodically test a backup without touching the production database:

1. Download an encrypted workflow artifact and decrypt it with the offline age private key (age 1.3 or later):

   ```sh
   age -d -i <offline-private-key-file> -o dump.pgdump <backup-artifact>.pgdump.age
   ```

2. Start a disposable PostgreSQL 18 container using a temporary local-only password:

   ```sh
   docker run --name atithidesk-restore-drill \
     -e POSTGRES_PASSWORD=<temporary-local-password> \
     -p 127.0.0.1:55432:5432 -d postgres:18
   ```

3. Restore the dump into the disposable database:

   ```sh
   docker exec -i atithidesk-restore-drill \
     pg_restore --no-owner --clean --if-exists -d postgres < dump.pgdump
   ```

   Alternatively, use PostgreSQL 18 local tools and a disposable database. Do not restore a drill over production or another database containing needed data.

4. Compare row counts in the source and restored databases for the current tables. Run the following count-only query against each database; do not copy production row contents for the drill:

   ```sql
   SELECT 'Organization' AS table_name, count(*) FROM "Organization"
   UNION ALL SELECT 'User', count(*) FROM "User"
   UNION ALL SELECT 'Role', count(*) FROM "Role"
   UNION ALL SELECT 'OrganizationRole', count(*) FROM "OrganizationRole"
   UNION ALL SELECT 'EmailVerification', count(*) FROM "EmailVerification"
   UNION ALL SELECT 'PasswordResetToken', count(*) FROM "PasswordResetToken"
   UNION ALL SELECT 'RefreshToken', count(*) FROM "RefreshToken"
   UNION ALL SELECT 'SyncMarker', count(*) FROM "SyncMarker";
   ```
5. After recording whether restoration and the comparisons succeeded, stop and remove the disposable container:

   ```sh
   docker stop atithidesk-restore-drill
   docker rm atithidesk-restore-drill
   ```

## Production restore

1. Stop application writes and preserve the current database unchanged.
2. Download the newest usable encrypted backup and decrypt it with the offline age private key. Record its date as the recovery point.
3. Create a new empty database using the same or a newer PostgreSQL major version. Restore into that database with the database owner's direct connection:

   ```sh
   pg_restore --no-owner -d "<direct URL of the new database>" dump.pgdump
   ```

4. Verify the restored database and its migration state. Do not point the application at a failed or partially restored database.
5. Point the application at the new database, keep `JWT_SECRET` unchanged if existing access tokens should remain verifiable, deploy, and verify login and health checks.
6. Update `BACKUP_DATABASE_URL` to the new database and run the manual backup workflow. Keep the old database unchanged until the restored service has been verified.

Never put connection URLs, passwords, or the age private key in chat, tickets, commits, or documentation.
