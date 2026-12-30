# Local setup

This guide covers the code that exists now; hotel operations are not implemented. Do not copy real credentials into documentation or source control.

## Prerequisites

- Node.js 24 and pnpm (the package manager version is pinned in `package.json`)
- PostgreSQL
- Redis and SMTP are needed only when email workflows are enabled

## Configure and initialize

1. Install dependencies:

   ```sh
   pnpm install
   ```

2. Create the repository-root `.env` from `.env.example`, then replace all placeholders with local values. Both the app and Prisma CLI load `.env` only; do not rely on `.env.local`, `.env.development`, or other dotenv variants. Keep real `.env` files private.

3. Set `DATABASE_URL` to your PostgreSQL database and `JWT_SECRET` to a randomly generated value of at least 32 characters. `TOKEN_EXPIRATION` must include a unit (for example `15m` or `1h`) if set. The seed requires `SEED_SUPER_ADMIN_USERNAME`, `SEED_SUPER_ADMIN_EMAIL`, and `SEED_SUPER_ADMIN_PASSWORD`; use a unique local account and strong password.

4. Generate the Prisma client and apply migrations to your development database:

   ```sh
   pnpm prisma generate
   pnpm prisma migrate dev
   ```

   The partial unique index `User_isSuperAdmin_unique_true` is handwritten SQL at the end of `prisma/migrations/20261230202048_init/migration.sql`; it is not represented in `schema.prisma`. Preserve it in future migration reviews.

5. Seed the global role templates and, if one does not already exist, the super-admin account:

   ```sh
   pnpm prisma db seed
   ```

   The seed requires the three `SEED_SUPER_ADMIN_*` values. It upserts `admin`, `manager`, and `staff` templates, but does not replace an existing super admin.

6. Start the API:

   ```sh
   pnpm run start:dev
   ```

   In development, Swagger is available at `/api` and its JSON at `/api-json`. The application defaults to port `3000` if `PORT` is unset.

## Useful commands

```sh
pnpm run build
pnpm run start:dev
pnpm run start:prod
pnpm run lint
pnpm run format
pnpm run test
pnpm run test:watch
pnpm run test:cov
pnpm run test:e2e
pnpm swagger:export
pnpm swagger:check
pnpm prisma generate
pnpm prisma migrate dev
pnpm prisma migrate dev --name <migration-name> --create-only
pnpm prisma migrate deploy
pnpm prisma db seed
pnpm prisma studio
```

Use `prisma migrate dev` only with a development database. Use `prisma migrate deploy` to apply committed migrations in a deployment. Review generated migration SQL before applying it, especially when a change may be a rename or affect the handwritten partial index.

## API smoke check

Start the app, open `/api`, and use `POST /auth/login` with the seeded super-admin account. The response body contains the access token and sets the refresh cookie. Use the bearer token with `GET /users/me`. `GET /health` checks application dependencies; `GET /live` is the liveness endpoint.

See `progress.md` for current endpoint behavior and `database.md` for database-specific notes.
