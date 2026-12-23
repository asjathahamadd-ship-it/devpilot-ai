import type { Db } from './db';

/** Counts one use of `key`. Returns null, and counts nothing, when the limit is already reached. */
export async function take(
  db: Db,
  key: string,
  limit: number,
  seconds: number,
): Promise<number | null> {
  if (limit <= 0) return null;
  const rows = await db.query<{ count: number }>(
    `INSERT INTO counters (key, count, expires_at) VALUES ($1, 1, now() + make_interval(secs => $3))
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN counters.expires_at <= now() THEN 1 ELSE counters.count + 1 END,
       expires_at = CASE WHEN counters.expires_at <= now() THEN EXCLUDED.expires_at ELSE counters.expires_at END
     WHERE counters.expires_at <= now() OR counters.count < $2
     RETURNING count`,
    [key, limit, seconds],
  );
  return rows[0]?.count ?? null;
}

export const giveBack = (db: Db, key: string) =>
  db.query('UPDATE counters SET count = GREATEST(count - 1, 0) WHERE key = $1', [key]);

export async function used(db: Db, key: string): Promise<number> {
  const rows = await db.query<{ count: number }>(
    'SELECT count FROM counters WHERE key = $1 AND expires_at > now()',
    [key],
  );
  return rows[0]?.count ?? 0;
}

export const sweep = (db: Db) =>
  Promise.all([
    db.query('DELETE FROM counters WHERE expires_at <= now()'),
    db.query('DELETE FROM sessions WHERE expires_at <= now()'),
  ]);
