import 'dotenv/config';

process.env.NODE_ENV = 'test';

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/lemonade_dev';
}

if (!process.env.SIMULATOR_API_KEY) {
  process.env.SIMULATOR_API_KEY = 'test-sim-key';
}

if (!process.env.CRON_SECRET) {
  process.env.CRON_SECRET = 'test-cron-sec';
}

export function assertIsolatedTestDatabase(): string {
  const testUrl = process.env.DATABASE_URL_TEST;
  const mainUrl = process.env.DATABASE_URL;

  if (!testUrl) {
    throw new Error(
      'DATABASE_URL_TEST is required for integration tests to prevent mutating development/production data.',
    );
  }

  if (mainUrl && testUrl === mainUrl) {
    throw new Error(
      'DATABASE_URL_TEST must not equal DATABASE_URL. Isolated test database is mandatory.',
    );
  }

  const parsed = new URL(testUrl);
  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
  if (!dbName.includes('test')) {
    throw new Error(
      `Refusing to run integration tests against non-test database "${dbName}". Database name must include "test".`,
    );
  }

  return testUrl;
}
