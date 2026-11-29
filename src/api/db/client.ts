import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type * as schema from './schema';

/** Drizzle database over either PGlite (browser, tests) or postgres.js (worker). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
