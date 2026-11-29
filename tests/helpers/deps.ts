// Test host: PGlite in memory + MemoryFileStore + FakeProvider, seeded like a first start.
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { createApp, seed } from '../../src/api/app';
import { schemaSql, shippedAssets } from '../../src/api/assets';
import { FakeProvider } from '../../src/api/ai/fake';
import type { Db } from '../../src/api/db/client';
import * as schema from '../../src/api/db/schema';
import type { Deps } from '../../src/api/ports';
import { AesGcmSecrets } from '../../src/api/secrets';
import { MemoryFileStore } from '../../src/api/store/memory';

let template: Promise<PGlite> | null = null;
async function freshPg() {
  template ??= (async () => {
    const pg = new PGlite();
    await pg.exec(schemaSql);
    return pg;
  })();
  return (await template).clone() as Promise<PGlite>;
}

export interface TestDeps {
  deps: Deps;
  app: ReturnType<typeof createApp>;
  ai: FakeProvider;
  files: MemoryFileStore;
  db: Db;
  pg: PGlite;
  clock: { now: Date; advance(ms: number): void };
}

export async function makeTestDeps(opts: { ai?: FakeProvider; now?: Date } = {}): Promise<TestDeps> {
  const pg = await freshPg();
  const db = drizzle(pg, { schema }) as unknown as Db;
  const files = new MemoryFileStore();
  const ai = opts.ai ?? new FakeProvider();
  const clock = {
    now: opts.now ?? new Date('2026-11-29T03:04:00Z'),
    advance(ms: number) { this.now = new Date(this.now.getTime() + ms); },
  };
  const deps: Deps = {
    db, files, ai,
    secrets: await AesGcmSecrets.fromRawBase64(AesGcmSecrets.generateRawBase64()),
    assets: shippedAssets,
    // Strictly increasing so updated_at ordering is deterministic.
    now: () => { clock.advance(1); return new Date(clock.now); },
  };
  await seed(deps);
  return { deps, app: createApp(deps), ai, files, db, pg, clock };
}
