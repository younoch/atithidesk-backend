# Database notes

`prisma/schema.prisma` is the schema source of truth. This file records only database details that the Prisma schema cannot express.

## Stored credentials and identity

- User passwords are bcrypt hashes. Refresh tokens are stored as SHA-256 hashes; their plaintext values are not stored.
- Email-verification and password-reset tokens are high-entropy values stored as issued. Do not log or expose them.
- Usernames are normalized to lowercase by API creation and login paths. API-created email addresses are normalized to lowercase. PostgreSQL's unique indexes are case-sensitive; the seed only trims the super-admin email.

## Manual SQL in the init migration

The partial unique index `User_isSuperAdmin_unique_true` is handwritten SQL at the end of `prisma/migrations/20261230202048_init/migration.sql`. It permits at most one row with `isSuperAdmin = true`. Prisma schema syntax cannot express this partial index; preserve it when reviewing or creating migrations.

## Environment and backups

The app and Prisma CLI use the repository-root `.env` file for local configuration; other `.env.*` files are not loaded. See `SETUP.md` for setup and `DEPLOY.md` for backup and restore procedures.
