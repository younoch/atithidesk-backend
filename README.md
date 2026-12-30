# AtithiDesk Backend

NestJS and Prisma API for AtithiDesk. The current implementation provides authentication, user and organization management, role-based permissions, sync markers, and health endpoints. Hotel operations are not implemented yet.

## Stack

- NestJS and TypeScript (Node.js 24)
- PostgreSQL and Prisma
- JWT authentication, Passport, and bcrypt
- Pino logging and `@nestjs/throttler`
- BullMQ, Redis, and Nodemailer for optional email workflows; email is disabled by default
- pnpm

Services are imported explicitly; services access the database through repositories. Successful responses use `{ success, statusCode, data, timestamp }`, and errors use stable machine-readable codes.

## Documentation

| File | Contents |
|---|---|
| `AGENTS.md` | Owner working rules, tenant isolation, RBAC, authentication, and error handling |
| `progress.md` | Current API behavior, errors, rate limits, and decisions |
| `database.md` | Database details not expressed by the Prisma schema |
| `SETUP.md` | Local setup and command reference |
| `DEPLOY.md` | Deployment notes and encrypted backup/restore procedure |

`prisma/schema.prisma` is the schema source of truth. `openapi.json` is the API shape reference.

## Configuration

For local development, copy `.env.example` to the repository-root `.env` and replace its placeholders. The app and Prisma CLI load `.env`; they do not load `.env.local` or other environment-specific dotenv files. Never commit `.env` or put real secrets in documentation.

`DATABASE_URL` and `JWT_SECRET` are required by the app. `JWT_SECRET` must be at least 32 characters. `TOKEN_EXPIRATION` defaults to `1h`; `MAX_SESSIONS_PER_USER` defaults to `3` and allows `1` through `10`. The seed additionally requires `SEED_SUPER_ADMIN_USERNAME`, `SEED_SUPER_ADMIN_EMAIL`, and `SEED_SUPER_ADMIN_PASSWORD`.

See [SETUP.md](./SETUP.md) for prerequisites and commands.
