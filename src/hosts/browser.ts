// GitHub Pages host: the Hono API runs inside the page on PGlite (IndexedDB) + IdbFileStore.
// AI calls go straight from the browser to Anthropic with the user's own key.
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../api/db/schema';
import { createApp, seed } from '../api/app';
import { schemaSql, shippedAssets } from '../api/assets';
import { IdbFileStore } from '../api/store/idb';
import { AesGcmSecrets } from '../api/secrets';
import { AnthropicProvider } from '../api/ai/anthropic';
import { DemoProvider } from '../api/ai/demo';
import type { Db } from '../api/db/client';

export interface ApiHost { fetch(req: Request): Promise<Response> }

const SECRET_KEY = 'webnocode-secret-key';

async function boot(): Promise<ApiHost> {
  const pg = await PGlite.create(import.meta.env.VITE_FAKE_AI === '1' ? 'idb://webnocode-e2e' : 'idb://webnocode');
  await pg.exec(schemaSql);
  const db = drizzle(pg, { schema }) as unknown as Db;
  let raw = localStorage.getItem(SECRET_KEY);
  if (!raw) { raw = AesGcmSecrets.generateRawBase64(); localStorage.setItem(SECRET_KEY, raw); }
  const deps = {
    db,
    files: new IdbFileStore(),
    // VITE_FAKE_AI=1 builds (e2e only) swap Claude for a scripted provider.
    ai: import.meta.env.VITE_FAKE_AI === '1' ? new DemoProvider() : new AnthropicProvider({ browser: true }),
    secrets: await AesGcmSecrets.fromRawBase64(raw),
    assets: shippedAssets,
    now: () => new Date(),
  };
  await seed(deps);
  const app = createApp(deps);
  return { fetch: (req) => Promise.resolve(app.fetch(req)) };
}

let host: Promise<ApiHost> | null = null;
export function browserApi(): Promise<ApiHost> {
  host ??= boot();
  return host;
}
