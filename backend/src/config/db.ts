import { Pool } from 'pg';
import { config } from './env';

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[Postgres] Unexpected pool error:', err.message);
});

export async function waitForPostgres(maxRetries = 30, delayMs = 1500): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await pool.query('SELECT 1');
      console.log('[Postgres] Connected successfully');
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[Postgres] Connection attempt ${attempt}/${maxRetries} failed: ${message}`);
      if (attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export async function closePostgres(): Promise<void> {
  await pool.end();
  console.log('[Postgres] Pool closed');
}
