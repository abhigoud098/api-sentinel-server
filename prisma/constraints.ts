/**
 * @deprecated Historical reference only. Do not execute this script.
 * Migration 20261230225639_add_monitor_and_incident_constraints owns these
 * checks and the partial index. The limits below are obsolete and the names
 * overlap. Use npm run db:migrate:deploy and put new rules in migrations.
 */
import 'dotenv/config';
import { Command } from 'commander';
import { Prisma, PrismaClient } from '../src/generated/prisma/client';

const prisma = new PrismaClient();
const program = new Command();
program.option('--table <name>', 'Specify a table name').parse(process.argv);

async function main() {
  console.log('Running add constraint script...');

  const options = program.opts();

  await prisma.$transaction(async (tx) => {
    const constraints: Prisma.Sql[] = [];

    if (!options.table || options.table === 'monitor') {
      constraints.push(
        Prisma.sql`ALTER TABLE "monitor"
          ADD CONSTRAINT "monitor_method_check" CHECK ("method" IN ('GET', 'HEAD')),
          ADD CONSTRAINT "monitor_interval_seconds_check" CHECK ("interval_seconds" BETWEEN 30 AND 86400),
          ADD CONSTRAINT "monitor_timeout_ms_check" CHECK ("timeout_ms" BETWEEN 1000 AND 30000),
          ADD CONSTRAINT "monitor_failure_threshold_check" CHECK ("failure_threshold" >= 1),
          ADD CONSTRAINT "monitor_consecutive_failures_check" CHECK ("consecutive_failures" >= 0),
          ADD CONSTRAINT "monitor_expected_status_min_check" CHECK ("expected_status_min" BETWEEN 100 AND 599),
          ADD CONSTRAINT "monitor_expected_status_max_check" CHECK ("expected_status_max" BETWEEN 100 AND 599),
          ADD CONSTRAINT "monitor_expected_status_range_check" CHECK ("expected_status_min" <= "expected_status_max");`,
      );
    }

    if (!options.table || options.table === 'monitor_check') {
      constraints.push(
        Prisma.sql`ALTER TABLE "monitor_check"
          ADD CONSTRAINT "monitor_check_status_code_check" CHECK ("status_code" IS NULL OR ("status_code" BETWEEN 100 AND 599)),
          ADD CONSTRAINT "monitor_check_response_time_ms_check" CHECK ("response_time_ms" IS NULL OR "response_time_ms" >= 0);`,
      );
    }

    if (!options.table || options.table === 'incident') {
      constraints.push(
        Prisma.sql`ALTER TABLE "incident"
          ADD CONSTRAINT "incident_duration_seconds_check" CHECK ("duration_seconds" IS NULL OR "duration_seconds" >= 0),
          ADD CONSTRAINT "incident_failure_count_check" CHECK ("failure_count" >= 0);`,
      );
      constraints.push(
        Prisma.sql`CREATE UNIQUE INDEX IF NOT EXISTS "incident_one_open_per_monitor_idx"
          ON "incident" ("monitor_id")
          WHERE "status" = 'open';`,
      );
    }

    await Promise.all(
      constraints.map(async (sql) => await tx.$executeRaw(sql)),
    );
  });

  console.log('✅ The constraints has been added.');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
