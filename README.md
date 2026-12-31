<!-- <p align="center">
  <a href="#" target="_blank"><img src="#" width="200" alt="logo" /></a>
</p> -->

<p align="center">
  <a href="#" target="_blank">NestJS App</a> built using Nest framework with Typescript & Postgres database.
</p>

## Description

To be specified.

## Installation

_Note: Skip this section for docker based production deployment_

```bash
# install dependencies
$ npm install
```

## Database setup

Use Node.js 24 and the installed Prisma 6.19.2 CLI. Copy `example.env` to
`.env` if needed. Set `DATABASE_URL` and check the host, port and database
name before running commands. For first-time setup, start PostgreSQL and
create an empty local database. If tables already exist without Prisma
migration history, review the baseline before deploying.

For optional development containers, run `npm run dev:db` and wait for
PostgreSQL to accept connections. From the host, use localhost and the
published port. Inside Compose, use the service name and container port.
Configure `REDIS_URI` for NestJS. Prisma migrations only need PostgreSQL.

After installing dependencies, run these commands from the project root.
On Windows, use `npm.cmd` if PowerShell blocks the npm script.

```bash
npm run db:schema:validate
npm run db:init
npm run db:client:generate
npm run db:migrate:status
```

`db:init` runs `db:migrate:deploy`. It applies pending migrations in order,
including the baseline and the SQL constraints. Repeating it skips applied
migrations. It does not reset data or run seeds. Client generation updates
the local TypeScript client and also runs during installation and builds.

### Existing databases and deployments

After pulling migrations, run `npm run db:migrate:deploy` and verify with
`npm run db:migrate:status`. Regenerate the client when the Prisma model changes.
Use `npm run db:studio` to open the database browser.

Include every migration directory in version control. Run deploy once per
release before starting the new application version. It applies existing
migrations without creating new SQL or generating a client. Check the
migration history of older environments before their first deployment.

For production Compose databases, configure the persistent data volumes in
`.env` before using `npm run prod:db`. The migration runner needs the
Prisma CLI installed and a reachable database URL.

### Creating migrations in development

Use a development database with shadow database access. Edit
`prisma/schema.prisma`, then create a draft with a descriptive name.

```bash
npm run db:schema:validate
npm run db:migration:create -- --name describe_change
# Review the new migration.sql before applying it.
npm run db:migrate:dev
npm run db:migrate:status
```

Both development commands skip seeding. The create-only command leaves the
new draft unapplied. Development commands can detect drift and prompt for
a reset. Stop and investigate any reset prompt on a database with data you
need to keep. Use deploy for shared environments.

Keep applied migrations immutable. Put PostgreSQL CHECK constraints and
partial indexes in new migration SQL. Review the SQL before applying it.
`prisma db push` bypasses migration history and cannot reproduce the custom
SQL rules from the Prisma model alone. The historical `prisma/constraints.ts`
duplicates migration names and uses obsolete limits. Never run it during setup.

### Optional seed data

Configure `ADMIN_EMAIL`, `ADMIN_PASSWORD_SALT` and `ADMIN_PASSWORD_HASH`
before seeding. Run one command explicitly if you need initial data.

```bash
npm run db:seed
# Or run only the admin seed
npm run db:seed:only -- admin
```

The current admin seed skips a nonempty admin table.

## Run the server in docker container

```bash
# development
$ npm run dev
$ npm run dev:stop # To shut down containers

# production
$ npm run prod
$ npm run prod:stop # To shut down containers
```

## Run the server in local machine

```bash
# development
$ npm run start:dev

# production
$ npm run start:prod
```

## Test

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## API Documentation

```bash
# development
http://localhost:{PORT}/api-spec

# production
{API_URL}/api-spec
```

## Monitoring

To enable metrics server update `.env` file with below variables -

```bash
ENABLE_METRICS=true
METRICS_PORT=8080
METRICS_HOST=0.0.0.0
```

Copy `example.env` file & create `.env` file in `monitoring` directory. Then use below command to start/stop monitoring tools `Prometheus` & `Grafana`

```bash
# start
$ npm run monitoring

# stop
$ npm run monitoring:stop
```

To access `Grafana` & `Prometheus` navigate to below urls -

```bash
# Grafana
http://127.0.0.1:{GFAFANA_PORT}

# Prometheus
http://127.0.0.1:{PROMETHEUS_PORT}

```
