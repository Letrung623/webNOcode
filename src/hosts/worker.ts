// Cloudflare Workers host (tech.md): Hono API on workerd + PostgreSQL (postgres.js / Hyperdrive) + R2.
// Static frontend is served by Workers Static Assets (wrangler.toml [assets]).
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '../api/db/schema';
import { createApp, seed } from '../api/app';
import { schemaSql, shippedAssets } from '../api/assets';
import { R2FileStore } from '../api/store/r2';
import { AesGcmSecrets } from '../api/secrets';
import { AnthropicProvider } from '../api/ai/anthropic';
import type { Db } from '../api/db/client';

interface Env {
  DATABASE_URL?: string;
  HYPERDRIVE?: { connectionString: string };
  FILES: R2Bucket;
  APP_ENCRYPTION_KEY: string;
  ASSETS: { fetch(req: Request): Promise<Response> };
}

let ready: Promise<void> | null = null;
// One client per isolate: SSE turns keep querying after fetch() returns, so the pool must outlive the request.
let client: { conn: string; sql: ReturnType<typeof postgres> } | null = null;

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const conn = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
    if (!conn) return Response.json({ error: { code: 'CONFLICT', message_vi: 'Chưa cấu hình cơ sở dữ liệu' } }, { status: 500 });
    if (!client || client.conn !== conn) client = { conn, sql: postgres(conn, { max: 5, fetch_types: false }) };
    const sql = client.sql;
    const db = drizzle(sql, { schema }) as unknown as Db;
    const deps = {
      db,
      files: new R2FileStore(env.FILES),
      ai: new AnthropicProvider({ browser: false }),
      secrets: await AesGcmSecrets.fromRawBase64(env.APP_ENCRYPTION_KEY),
      assets: shippedAssets,
      now: () => new Date(),
    };
    ready ??= (async () => { await sql.unsafe(schemaSql); await seed(deps); })().catch((e) => { ready = null; throw e; });
    await ready;
    return createApp(deps).fetch(req, env, ctx);
  },
};
