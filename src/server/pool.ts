export interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

interface PoolLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

export const fromPool = (pool: PoolLike): Db => ({
  query: async <T>(sql: string, params: unknown[] = []) =>
    (await pool.query(sql, params)).rows as T[],
});
