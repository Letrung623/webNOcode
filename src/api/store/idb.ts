import type { FileStore } from '../ports';

/** Browser FileStore on IndexedDB (the GitHub Pages host). */
export class IdbFileStore implements FileStore {
  private dbp: Promise<IDBDatabase>;
  constructor(name = 'webnocode-files') {
    this.dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.dbp;
    return new Promise((resolve, reject) => {
      const r = fn(db.transaction('files', mode).objectStore('files'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async get(key: string) {
    const v = await this.tx<unknown>('readonly', (s) => s.get(key));
    return v ? new Uint8Array(v as ArrayBuffer) : null;
  }
  async put(key: string, bytes: Uint8Array) {
    await this.tx('readwrite', (s) => s.put(bytes.slice().buffer, key));
  }
  async delete(key: string) { await this.tx('readwrite', (s) => s.delete(key)); }
  async list(prefix: string) {
    const keys = await this.tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + '￿')));
    return (keys as string[]).sort();
  }
  async deletePrefix(prefix: string) {
    await this.tx('readwrite', (s) => s.delete(IDBKeyRange.bound(prefix, prefix + '￿')));
  }
}
