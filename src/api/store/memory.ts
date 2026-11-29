import type { FileStore } from '../ports';

export class MemoryFileStore implements FileStore {
  readonly map = new Map<string, Uint8Array>();
  async get(key: string) { return this.map.get(key) ?? null; }
  async put(key: string, bytes: Uint8Array) { this.map.set(key, bytes); }
  async delete(key: string) { this.map.delete(key); }
  async deletePrefix(prefix: string) { for (const k of [...this.map.keys()]) if (k.startsWith(prefix)) this.map.delete(k); }
  async list(prefix: string) { return [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort(); }
}
