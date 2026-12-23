import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fromPool, type Db } from './pool';

export type { Db };

const MIGRATIONS = 'netlify/database/migrations';

/**
 * Applies new migration files in order. Netlify applies the same files itself on deploy,
 * so this runs only for local development, tests and self-hosting.
 */
async function migrate(exec: (sql: string) => Promise<unknown>, db: Db): Promise<void> {
  await exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
  const done = new Set(
    (await db.query<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name),
  );
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(join(MIGRATIONS, file), 'utf8');
    const name = file.replaceAll("'", "''");
    // One multi-statement call runs as a single transaction, so a failure leaves nothing behind.
    await exec(`BEGIN; ${sql}\nINSERT INTO schema_migrations (name) VALUES ('${name}'); COMMIT;`);
  }
}

/** Postgres when a URL is given. Otherwise an embedded Postgres that needs no setup. */
export async function openDb(options: { url?: string; dataDir?: string }): Promise<Db> {
  if (options.url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: options.url });
    pool.on('error', (err) => console.error('Idle database connection failed:', err.message));
    const db = fromPool(pool);
    const client = await pool.connect();
    try {
      // The lock stops two servers that start together from migrating twice.
      await client.query('SELECT pg_advisory_lock(727274)');
      await migrate((sql) => client.query(sql), fromPool(client));
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      await client.query('SELECT pg_advisory_unlock(727274)').catch(() => {});
      client.release();
    }
    return db;
  }
  const { PGlite } = await import('@electric-sql/pglite');
  if (options.dataDir) await mkdir(options.dataDir, { recursive: true });
  const lite = new PGlite(options.dataDir ? join(options.dataDir, 'pg') : undefined);
  const db = fromPool(lite);
  await migrate((sql) => lite.exec(sql), db);
  return db;
}
