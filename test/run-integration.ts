import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const password = randomUUID();
const database = 'sentinel_integration';
const containers: string[] = [];
function docker(args: string[], input?: string) {
  return execFileSync('docker', args, {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, POSTGRES_PASSWORD: password },
  }).trim();
}

async function start(port: number, args: string[], probe: string[]) {
  const id = docker(['run', '--rm', '-d', '-p', '127.0.0.1::' + port, ...args]);
  if (!/^[a-f0-9]{64}$/.test(id))
    throw new Error('Unexpected Docker container ID');
  containers.push(id);
  for (let i = 0; i < 60; i++) {
    try {
      docker(['exec', id, ...probe]);
      const address = docker(['port', id, port + '/tcp']);
      if (/^127\.0\.0\.1:\d+$/.test(address)) return { id, address };
    } catch {
      /* Container is still starting. */
    }
    await sleep(500);
  }
  throw new Error('Test container did not become ready');
}

async function run() {
  // Never accept an existing database URL. The app runs outside the project
  // directory so dotenv and Nest cannot load local development settings.
  const cwd = mkdtempSync(join(tmpdir(), 'sentinel-integration-'));
  try {
    const pg = await start(
      5432,
      [
        '-e',
        'POSTGRES_PASSWORD',
        '-e',
        'POSTGRES_DB=' + database,
        'postgres:18',
      ],
      ['pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', database],
    );
    const redis = await start(
      6379,
      ['redis/redis-stack:7.4.0-v8'],
      ['redis-cli', 'ping'],
    );
    const migrations = join(__dirname, '../prisma/migrations');
    for (const entry of readdirSync(migrations, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      if (entry.isDirectory())
        docker(
          [
            'exec',
            '-i',
            pg.id,
            'psql',
            '-U',
            'postgres',
            '-d',
            database,
            '-v',
            'ON_ERROR_STOP=1',
          ],
          readFileSync(join(migrations, entry.name, 'migration.sql'), 'utf8'),
        );
    }
    const child = spawnSync(
      process.execPath,
      [
        require.resolve('jest/bin/jest'),
        '--config',
        join(__dirname, 'jest-integration.json'),
        '--runInBand',
        '--detectOpenHandles',
      ],
      {
        cwd,
        stdio: 'inherit',
        timeout: 180000,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          APP_ENV: 'test',
          NODE_TYPE: 'master',
          PORT: '3000',
          STORAGE_DIR: 'storage',
          DATABASE_URL:
            'postgresql://postgres:' +
            password +
            '@' +
            pg.address +
            '/' +
            database,
          REDIS_URI: 'redis://' + redis.address,
          JWT_SECRET: randomUUID(),
          GOOGLE_OAUTH_CLIENT_ID: 'test',
          GOOGLE_OAUTH_CLIENT_SECRET: 'test',
          DOTENV_CONFIG_PATH: join(cwd, 'unused'),
          SENTINEL_INTEGRATION: 'isolated',
        },
      },
    );
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    for (const id of containers.reverse()) {
      try {
        docker(['stop', '-t', '2', id]);
      } catch {
        console.error('Could not stop test container', id);
        process.exitCode = 1;
      }
    }
    rmSync(cwd, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
