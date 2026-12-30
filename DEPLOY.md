# DEPLOY.md — First deployment (pilot)

The pilot runs on three free services: the API on **Render**, the database on **Neon**, the web app on **Vercel**. The browser talks only to the Vercel address; Vercel forwards `/api/*` to Render, so the refresh cookie is first-party.

```
browser ──► Vercel (web app + rewrite /api/*) ──► Render (NestJS API) ──► Neon (Postgres)
```

The nightly backup and the restore drill are done. The remaining blocker before real hatchery data is the final database reset and the v0.1.0 tag (see "Reset before real data").

## Limits of the free plans

| Service | What to expect |
|---|---|
| Render free web service | Spins down after 15 minutes without traffic; the next request takes about a minute. 750 free instance hours per month (one service running all month is about 744). No shell, no persistent disk. Render may restart it at any time. It cannot send mail on ports 25, 465 or 587 (email is off anyway). Render's own docs say not to use the free tier for production applications. |
| Neon free | The database suspends after 5 minutes without queries (cannot be changed on the free plan) and wakes in a moment. 100 compute-hours per month, 1 GB storage, 5 GB transfer. Point-in-time restore reaches back only 6 hours. |
| Vercel Hobby | Meant for personal, non-commercial use. Check Vercel's current terms before real customer data goes through it; the paid plan or another host may be needed. |

## 0. Before you start

* Accounts: GitHub (this repository), Neon, Render, Vercel.
* A password manager. The seed password and the database password cannot be recovered from the app.
* The repository is clean and green on your machine:

```bash
git status --short
pnpm build
pnpm swagger:check
pnpm test
```

## 1. Neon: the database

1. Create a project: name `app-hatchery`, Postgres 18, region AWS Asia Pacific (Singapore) if it is listed (Render will be in Singapore too).
2. Open **Connect**, switch **Connection pooling** off, and copy the **direct** connection string (its host has no `-pooler`). The app and the migrations both use the direct string; pooling waits until the traffic needs it.
3. Make it the final `DATABASE_URL`: keep `sslmode=require`, remove `channel_binding=require` if present, and add `connect_timeout=15&connection_limit=5`:

```
postgresql://USER:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&connect_timeout=15&connection_limit=5
```

A password with special characters must be URL-encoded. Store the string in the password manager.

## 2. Secrets

```bash
openssl rand -base64 48
```

The output is `JWT_SECRET` (a fresh one; never reuse the development value). Choose a strong password for the super admin (at least 8 characters, a letter and a number; the seed refuses less) and keep it in the password manager.

## 3. Render: the API

New → Web Service → connect the GitHub repository. Labels in the dashboard may differ slightly; the values matter.

| Setting | Value |
|---|---|
| Region | Singapore |
| Branch | `master` |
| Root directory | empty |
| Runtime | Node (the version comes from `.node-version`: 24) |
| Instance type | Free |
| Health check path | empty (`/health` queries the database; frequent checks would keep Neon awake all month) |
| Auto-deploy | on commit |

Build command (one line):

```
NODE_ENV=development pnpm install --frozen-lockfile && pnpm prisma generate && pnpm build && pnpm prisma migrate deploy && pnpm prisma db seed
```

Why this form: pnpm 12 rejects `--prod=false`; `NODE_ENV=production` would skip the dev dependencies that `pnpm build` needs, so the install runs with `NODE_ENV=development`. No `corepack enable`: Render's `/usr/bin/pnpm` is read-only (`EROFS`); the preinstalled pnpm follows `packageManager` in `package.json`.

Start command:

```
pnpm start:prod
```

Render has no shell, so the migrations and the seed run in the build. The seed is safe to repeat: it updates the three role templates and creates the super admin only when none exists (an existing super admin is never touched).

### Environment variables

Set them in the Render dashboard only; nothing secret goes into the repository. Do not set `PORT` (Render sets it).

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the string from step 1 |
| `JWT_SECRET` | the value from step 2 |
| `TOKEN_EXPIRATION` | `15m` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAME_SITE` | `lax` |
| `REFRESH_COOKIE_PATH` | `/api/auth/refresh` |
| `TRUST_PROXY` | `0` for the first deploy; `3` afterwards (see "Setting `TRUST_PROXY`") |
| `FRONTEND_URL` | the Vercel address, for example `https://your-app.vercel.app` (no wildcard, no trailing slash) |
| `CORS_ORIGINS` | the same Vercel address |
| `APP_URL` | the Render address, for example `https://your-service.onrender.com` (no trailing slash; the keep-alive pings `${APP_URL}/live`) |
| `KEEP_ALIVE_ENABLED` | `true` |
| `KEEP_ALIVE_WINDOW_START` | optional; `HH:MM` Asia/Dhaka, default `09:00` |
| `KEEP_ALIVE_WINDOW_END` | optional; `HH:MM` Asia/Dhaka, default `21:00` |
| `MAX_SESSIONS_PER_USER` | optional; default `3` (1–10 devices per account) |
| `EMAIL_ENABLED` | `false` |
| `LOG_LEVEL` | `info` |
| `SEED_SUPER_ADMIN_USERNAME` | for example `admin` |
| `SEED_SUPER_ADMIN_EMAIL` | the super admin's address |
| `SEED_SUPER_ADMIN_PASSWORD` | the password from step 2 |

Leave `SWAGGER_ENABLED` unset (Swagger is off in production). Leave `READING_FUTURE_TOLERANCE_MS` and `READING_EDIT_WINDOW_HOURS` unset (defaults: 10 minutes and 24 hours).

Keep the three `SEED_SUPER_ADMIN_*` variables even after the first login: the seed runs in every build and stops with an error when one is missing. After the super admin changes the password in the app, the value in `SEED_SUPER_ADMIN_PASSWORD` is no longer the real password and is ignored.

`FRONTEND_URL` needs the Vercel address before the first deploy. Create the Vercel project first (or fix the name you will give it) so you know the address.

## 4. First deploy: what the logs must show

Open the service's **Logs** during the first deploy and look for, in order:

* `prisma migrate deploy` listing the migrations and ending with "All migrations have been successfully applied".
* The seed: `Super admin created: <username>`.
* The app starting: the controllers mapped and no `UnknownDependenciesException`, no `Invalid environment configuration`.

A failed migration or seed fails the deploy; the previous version keeps running.

## 5. Checking the API directly

Set the address once in your terminal:

```bash
API=https://your-service.onrender.com
```

```bash
curl -s -o /dev/null -w '%{http_code}\n' $API/health
curl -s -o /dev/null -w '%{http_code}\n' $API/api
curl -s -o /dev/null -w '%{http_code}\n' $API/queues
```

Expect `200` (the database answers), then `404` and `404` (Swagger and the queue dashboard are off). Then the login and the cookie:

```bash
read -r -p 'Super admin username: ' SA_USER
read -r -s -p 'Super admin password: ' SA_PASS; echo
curl -s -i -X POST $API/auth/login -H 'Content-Type: application/json' -d "{\"username\":\"$SA_USER\",\"password\":\"$SA_PASS\"}" | grep -i '^HTTP/\|^set-cookie'
```

Expect `HTTP/2 200` and a `Set-Cookie: refresh_token=…; Path=/api/auth/refresh; …; HttpOnly; Secure; SameSite=Lax`.

## 6. Vercel: the rewrite

This is in the frontend repository (the frontend owner makes the change; tell them through `COORDINATION.md`). The app must call the API with the base `/api` (no other address). In `next.config.js`:

```js
module.exports = {
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: 'https://your-service.onrender.com/:path*',
      },
    ];
  },
};
```

(A Vue or other single-page project uses `vercel.json` with the same `source` and `destination` under `"rewrites"`, placed **before** the single-page fallback rule, which must exclude `/api/`.)

Check it through the Vercel address:

```bash
WEB=https://your-app.vercel.app
JAR=$(mktemp)
curl -s -c $JAR -X POST $WEB/api/auth/login -H 'Content-Type: application/json' -d "{\"username\":\"$SA_USER\",\"password\":\"$SA_PASS\"}" | jq -c '.data | keys'
curl -s -b $JAR -X POST $WEB/api/auth/refresh | jq -c '.data | keys'
rm -f $JAR
```

Expect `["access_token"]` twice. The second call proves the browser-style cookie (its path `/api/auth/refresh`) comes back through the rewrite.

## 7. Setting `TRUST_PROXY`

`TRUST_PROXY` is the number of proxies the app trusts, counted from the app outwards. Too low: every user shares one rate-limit bucket (the proxy's address). Too high: a client can fake its address.

Through the Vercel rewrite there are four hops: Vercel, Cloudflare, Render's proxy, and the connection. Measured `forwardedFor` reads `visitor, vercel, cloudflare, render`; Vercel keeps a visitor-sent `X-Forwarded-For` first, so that entry cannot be trusted. Use **`TRUST_PROXY=3`**: the app reports the Vercel address as `ip` and ignores everything to its left.

1. Set `TRUST_PROXY=3` in Render (it restarts the service).
2. Call the API through Vercel with a forged header: `curl -s -o /dev/null -X POST $WEB/api/auth/refresh -H "X-Forwarded-For: 1.2.3.4"`.
3. In the Render logs, find that request. `forwardedFor` starts with `1.2.3.4`; `ip` must be an address of Vercel (not `1.2.3.4`).

Consequence: `ip` is a Vercel address, not the visitor. IP-based limits (the login limit per address) are shared by everyone who comes through Vercel; limits per user are unaffected. Getting the real visitor address safely needs a header the visitor cannot forge; see the parking lot.

## 8. First-deploy checklist

Run once, before real data; tick each line.

* [ ] `GET /health` is 200, `/api` and `/queues` are 404.
* [ ] Super admin login works through the Vercel address; the cookie has `Path=/api/auth/refresh`, `HttpOnly`, `Secure`, `SameSite=Lax`; refresh works.
* [ ] `TRUST_PROXY=3`; with a forged `X-Forwarded-For: 1.2.3.4` the `ip` in the log is a Vercel address, not `1.2.3.4`.
* [ ] The super admin changes the password in the app (`PATCH /users/me/password`), and the new one is in the password manager.
* [ ] The smoke test below passes.
* [ ] The Neon compute-hours gauge is noted (day 0).
* [x] T20c (nightly backup and a restore drill) is done **before** real hatchery data is entered.

### Smoke test

Creates an organization named `ZZ smoke test` with its admin, one tank and one reading, and reads them back. The organization stays in the database (there is no delete endpoint); the super admin can recognise it by the name. `API` is the Render address (no `/api`), not the Vercel one. The script ends the sessions it creates and, if the super admin is at the session limit, replaces the oldest one.

bash — ask for the password first so it stays out of the history:

```bash
read -r -s SA_PASS
export SA_PASS
API=https://your-service.onrender.com SA_USER=admin node scripts/smoke.mjs
```

PowerShell:

```powershell
$env:API = "https://your-service.onrender.com"
$env:SA_USER = "admin"
$env:SA_PASS = Read-Host "Super admin password"
node scripts/smoke.mjs
```

Expect: the organization name; `{"created":1,"duplicate":0,"rejected":0}`; `1`; `["batches","organization","organizationRoles","readings","tanks","users"]` (order may vary); `401` (no token).

## 9. Free-plan behaviour

* After 15 idle minutes Render sleeps; the first request is slow and a browser may show Render's loading page. The sync is offline-first, so nothing is lost, but the frontend must retry a request that fails or times out around a wake-up.
* Neon wakes in a moment after 5 idle minutes; the first query is slower, and `connect_timeout=15` covers it.

### Watching the free quotas

* Neon console → the project's usage: compute hours, storage, transfer. The frontend does not poll, so Neon sleeps after 5 idle minutes; if compute hours pass about 70 before day 10 of the billing month, look for something that keeps calling the API (an external monitor on `/health`, for example).
* Render console → the free instance hours.
* An exhausted quota suspends the service until the next month.

## 10. Updating

* A push to `master` deploys by itself; the build applies new migrations (`prisma migrate deploy`). Never use `prisma migrate dev` against production.
* A failed build leaves the previous version running.
* Rolling back the code (Render → Events → rollback) does not roll back the database. Write migrations so the previous version still works with the new schema (add first, remove later).
* Before a risky migration, take a manual snapshot in Neon (the free plan keeps one) and make sure last night's backup exists.
* A change to an environment variable restarts the service.

## Backups

The nightly backup workflow is `.github/workflows/backup.yml`. It runs at 20:00 UTC and can also be started manually from GitHub Actions. A failed step fails the job; configure GitHub notifications so failures reach the owner.

**The repository must be private before this workflow is enabled.** Artifacts from a public repository can be downloaded by anyone. Add these GitHub Actions repository secrets only after confirming the repository is private:

| Secret | Value |
|---|---|
| `BACKUP_DATABASE_URL` | Neon **direct** connection URL (not the `-pooler` host), with `sslmode=require`; a dedicated read-only database role is preferred |
| `AGE_PUBLIC_KEY` | The age public recipient only; the private key must never be added to GitHub |

The workflow installs the PostgreSQL 18 client from the official PGDG apt repository (the runner's bundled `pg_dump` may be too old for Neon PostgreSQL 18.7) and a pinned age v1.4.0 release from GitHub (the apt age cannot encrypt to post-quantum recipients), validates a custom-format dump, encrypts it with `age`, deletes the plaintext dump, and uploads only the encrypted `.age` artifact with a 30-day retention period. Keep a monthly copy of at least one artifact outside GitHub. Store the age private key offline in two separate places: losing it makes every backup unusable.

The `AGE_PUBLIC_KEY` recipient is a post-quantum key (`age1pq1...`), which needs **age 1.3 or newer** to encrypt; `age-keygen` 1.4 generates such keys by default. Use the same age version (1.3 or newer) for decryption in the restore drill.

* Manual backup: before any risky change (a database reset, a migration that rewrites data) run Actions → "Nightly encrypted database backup" → Run workflow and wait for green.
* Recovery point: backups are nightly, so a real restore can lose up to about 24 hours of data; tell the users what was lost.

**Read-only role.** Create the role in the Neon SQL Editor — do **not** create it in the Neon console: a console-created role joins `neon_superuser`, which can write and bypasses row security, so it is not read-only. Run this first, with a strong generated password kept in the password manager:

```sql
CREATE ROLE backup_reader WITH LOGIN PASSWORD '<generated password>';
```

Then run this. Run it AFTER the "Reset before real data" step: dropping the schema also drops these grants, and a later migration creates tables the role cannot read unless the default privileges below are set. Replace `<database>` with the database name and `<owner role>` with the role in the app's DATABASE_URL (`SELECT current_user;` shows it).

```sql
GRANT CONNECT ON DATABASE <database> TO backup_reader;
GRANT USAGE ON SCHEMA public TO backup_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO backup_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE <owner role> IN SCHEMA public GRANT SELECT ON TABLES TO backup_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE <owner role> IN SCHEMA public GRANT SELECT ON SEQUENCES TO backup_reader;
```

Verify the role is truly read-only — this must return `can_read = t`, `can_write = f`, `bypass = f`, `member_of = {}`:

```sql
SELECT
  has_table_privilege('backup_reader', '"User"', 'SELECT') AS can_read,
  has_table_privilege('backup_reader', '"User"', 'INSERT') AS can_write,
  (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'backup_reader') AS bypass,
  COALESCE((
    SELECT array_agg(g.rolname)
    FROM pg_auth_members m
    JOIN pg_roles g ON g.oid = m.roleid
    JOIN pg_roles u ON u.oid = m.member
    WHERE u.rolname = 'backup_reader'
  ), '{}') AS member_of;
```

If the backup job ever fails with "permission denied", check these grants first.

## Restore drill

A backup that has never been restored does not count. Before real hatchery data enters production, restore an artifact into a disposable local PostgreSQL 18 instance and have the owner confirm the drill.

1. Decrypt the artifact using the offline private key:

   ```sh
   age -d -i key.txt -o dump.pgdump backup-YYYYMMDD.pgdump.age
   ```

2. Start a disposable database (replace the example password with a temporary local-only password):

   ```sh
   docker run --name hatchery-restore-drill \
     -e POSTGRES_PASSWORD=drill-only-password \
     -p 127.0.0.1:55432:5432 -d postgres:18
   ```

   Wait until it is ready, then restore the dump:

   ```sh
   docker exec -i hatchery-restore-drill \
     pg_restore --no-owner --clean --if-exists -d postgres < dump.pgdump
   ```

   Without Docker, the same drill works with PostgreSQL 18 client tools: `initdb -D <dir> -U postgres -A trust -E UTF8`, `pg_ctl -D <dir> -o "-p 5433" -l <logfile> start`, `createdb -h localhost -p 5433 -U postgres drill`, restore with `pg_restore --no-owner --clean --if-exists -h localhost -p 5433 -U postgres -d drill dump.pgdump`, and remove the directory afterwards.

3. In the Neon SQL Editor, run only these count queries against production:

   ```sql
   SELECT count(*) FROM "Organization";
   SELECT count(*) FROM "User";
   SELECT count(*) FROM "Tank";
   SELECT count(*) FROM "Reading";
   ```

   Run the same queries against the disposable restored database and compare all four counts. Do not query or copy production row contents for this check.

4. Remove the disposable database when the comparison is complete:

   ```sh
   docker stop hatchery-restore-drill
   ```

Record whether the restore and all four comparisons succeeded.

Drill passed on 2026-12-19 with the age private key; repeat it once with real data after the first month.

## Real restore

Use this when production data is lost, corrupted or wrongly changed. First check whether Neon's own point-in-time restore covers the moment you need (check the Neon console for what the current plan keeps); use it for recent mistakes. Use the steps below when it does not.

1. **Stop writes.** Suspend the Render service so nobody writes during the restore.
2. **Take the newest good backup.** Actions → the latest green run of "Nightly encrypted database backup" → its artifact; decrypt it with the offline age private key (same age version rule as the drill). Note the artifact date: that is the recovery point.
3. **Never restore over the only copy.** Create a NEW empty Neon database (or branch) and restore into it with the owner role's direct (non-pooler) connection:

   ```sh
   pg_restore --no-owner -d "<direct URL of the new database>" dump.pgdump
   ```
   The new database must run PostgreSQL 18 or newer (the dump comes from a PostgreSQL 18 server); restoring into an older major version may fail.
   A non-zero exit code means stop and ask.
4. **Re-run the read-only role grants** from the Backups section against the new database and run the verification query (`can_read` t, `can_write` f, `bypass` f, `member_of` {}).
5. **Point the app at the new database.** In Render set `DATABASE_URL` to the new database (the same kind of direct URL as the variables table says); keep `JWT_SECRET` unchanged so users stay logged in; resume and deploy. The build's `prisma migrate deploy` step must be a no-op or apply only newer migrations.
6. **Verify and re-point the backup.** Run the smoke test and a normal login. Then update the GitHub secret `BACKUP_DATABASE_URL` to the new database (host and database name) and run the backup workflow once: the nightly backup must never keep pointing at the old database.
7. **Keep the old database** untouched until the new one has run for a few days, then delete it. Tell the users which period of data was lost.

Never paste the connection URLs, passwords or the private key into chat, tickets or the repository.

## Reset before real data

This reset is only for the empty pilot database before real hatchery data is entered. **Never do this after real data exists.** Keep this exact order:

1. In Render, set a strong new `SEED_SUPER_ADMIN_PASSWORD` and a new `JWT_SECRET` first. Generate the JWT secret locally with `openssl rand -base64 48`.
2. In the Neon SQL Editor, run:

   ```sql
   DROP SCHEMA public CASCADE;
   CREATE SCHEMA public;
   ```

3. In Render, run **Clear build cache & deploy**.
4. Log in using the new seed super-admin password.

Changing the secrets after the schema reset is too late: the deploy would recreate the admin with the old seed password.

## Keeping the free Render instance awake

The service has a built-in keep-alive for the free plan (`KEEP_ALIVE_ENABLED=true` in the Render environment variables). During the window `KEEP_ALIVE_WINDOW_START`–`KEEP_ALIVE_WINDOW_END` (Asia/Dhaka `HH:MM`, default 09:00–21:00; a start after the end wraps past midnight) it checks once a minute whether any inbound request arrived in the last 12 minutes; if none did, it calls its own public `GET /live`. The call goes through `APP_URL` — the public Render address — because a localhost call does not count as activity for Render. The ping itself counts as inbound activity, so the next one comes about 12 minutes later, and a failed ping retries at most every 5 minutes. Outside the window, and when `KEEP_ALIVE_ENABLED` is not `true`, nothing runs.

This is what keeps the service awake while the app is idle: the frontend does not poll on its own (`GET /sync/state` runs at start, when the connection returns and when a screen opens, with a 10-minute cache per store). The limit: the keep-alive cannot wake a sleeping instance (the process must be running to make the call), so the first request after the night or after a deploy still takes about a minute — the offline-first sync tolerates it.

An external scheduler on `/live` (for example cron-job.org, every 10 minutes between 09:00 and 21:00 Asia/Dhaka) is the alternative: an inbound request does wake a sleeping instance, so it also removes the first slow request. Never point it at `/health` — that queries the database and would keep Neon awake around the clock (the free plan gives 100 compute-hours a month).

A paid Render instance removes the sleep (and this keep-alive) entirely.

## 11. Moving to a dedicated server later

All configuration is environment variables, so a move is: restore the latest backup into the new Postgres, set the same variables, run `pnpm prisma migrate deploy`, point the frontend rewrite at the new address.
