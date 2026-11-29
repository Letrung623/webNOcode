import type { FileStore } from '../ports';

/** Worker FileStore on an R2 bucket binding (local under wrangler dev --persist-to). */
export class R2FileStore implements FileStore {
  constructor(private bucket: R2Bucket) {}
  async get(key: string) {
    const o = await this.bucket.get(key);
    return o ? new Uint8Array(await o.arrayBuffer()) : null;
  }
  async put(key: string, bytes: Uint8Array) { await this.bucket.put(key, bytes); }
  async delete(key: string) { await this.bucket.delete(key); }
  async list(prefix: string) {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const r = await this.bucket.list({ prefix, cursor });
      keys.push(...r.objects.map((o) => o.key));
      cursor = r.truncated ? r.cursor : undefined;
    } while (cursor);
    return keys.sort();
  }
  async deletePrefix(prefix: string) {
    const keys = await this.list(prefix);
    for (let i = 0; i < keys.length; i += 1000) await this.bucket.delete(keys.slice(i, i + 1000));
  }
}
