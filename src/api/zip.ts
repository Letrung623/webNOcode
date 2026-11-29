// Zip read/write with path-traversal and zip-bomb guards (spec §13: ≤ 200 MB uncompressed, ≤ 2,000 entries).
import { Unzip, UnzipInflate, unzipSync, zipSync, type Zippable } from 'fflate';
import { MB } from './http';

export class ZipError extends Error {
  constructor(public reason: 'bad_path' | 'too_big' | 'too_many' | 'corrupt', message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

export interface UnzipLimits { maxTotalBytes?: number; maxEntries?: number }

/** True for names that are absolute or climb out of the archive root. */
export function isUnsafeZipPath(name: string): boolean {
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[a-zA-Z]:/.test(n)) return true;
  return n.split('/').some((seg) => seg === '..');
}

/**
 * Streams the archive entry by entry, aborting as soon as the uncompressed total or the entry
 * count crosses the limit. Directory entries are skipped. Any unsafe path rejects the whole zip.
 */
export function safeUnzip(bytes: Uint8Array, limits: UnzipLimits = {}): Map<string, Uint8Array> {
  const maxTotal = limits.maxTotalBytes ?? 200 * MB;
  const maxEntries = limits.maxEntries ?? 2000;
  const out = new Map<string, Uint8Array>();
  let total = 0;
  let entries = 0;
  let failure: Error | null = null;

  const uz = new Unzip();
  uz.register(UnzipInflate);
  uz.onfile = (f) => {
    if (failure) return;
    entries++;
    if (entries > maxEntries) { failure = new ZipError('too_many', `zip has more than ${maxEntries} entries`); return; }
    if (isUnsafeZipPath(f.name)) { failure = new ZipError('bad_path', `unsafe zip entry: ${f.name}`); return; }
    const isDir = f.name.endsWith('/');
    const chunks: Uint8Array[] = [];
    f.ondata = (err, data, final) => {
      if (failure) return;
      if (err) { failure = new ZipError('corrupt', err.message); f.terminate(); return; }
      total += data.length;
      if (total > maxTotal) { failure = new ZipError('too_big', 'zip uncompressed size over limit'); f.terminate(); return; }
      if (!isDir) chunks.push(data);
      if (final && !isDir) out.set(f.name.replace(/\\/g, '/'), concat(chunks));
    };
    try {
      f.start();
    } catch (e) {
      failure = new ZipError('corrupt', (e as Error).message);
    }
  };
  try {
    // Push in slices so the size guard fires before the whole archive is inflated.
    const step = 1 * MB;
    for (let i = 0; i < bytes.length && !failure; i += step) uz.push(bytes.subarray(i, i + step), i + step >= bytes.length);
    if (bytes.length === 0) uz.push(new Uint8Array(0), true);
  } catch (e) {
    failure ??= new ZipError('corrupt', (e as Error).message);
  }
  if (failure) throw failure;
  if (out.size === 0 && entries === 0 && looksLikeZip(bytes)) return fallbackUnzip(bytes, maxTotal, maxEntries);
  return out;
}

// Archives written with data descriptors can defeat the streaming reader; the central directory
// sizes then bound the allocation (fflate inflates into a buffer of the declared size).
function fallbackUnzip(bytes: Uint8Array, maxTotal: number, maxEntries: number) {
  let total = 0;
  let entries = 0;
  let failure: Error | null = null;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter(f) {
        entries++;
        total += f.originalSize;
        if (entries > maxEntries) failure ??= new ZipError('too_many', 'too many entries');
        else if (total > maxTotal) failure ??= new ZipError('too_big', 'zip uncompressed size over limit');
        else if (isUnsafeZipPath(f.name)) failure ??= new ZipError('bad_path', `unsafe zip entry: ${f.name}`);
        return !failure && !f.name.endsWith('/');
      },
    });
  } catch (e) {
    throw failure ?? new ZipError('corrupt', (e as Error).message);
  }
  if (failure) throw failure;
  return new Map(Object.entries(files).map(([k, v]) => [k.replace(/\\/g, '/'), v]));
}

const looksLikeZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;

function concat(chunks: Uint8Array[]) {
  if (chunks.length === 1) return chunks[0];
  const len = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

export function makeZip(files: Map<string, Uint8Array> | Record<string, Uint8Array>): Uint8Array {
  const entries = files instanceof Map ? Object.fromEntries(files) : files;
  const z: Zippable = {};
  for (const [k, v] of Object.entries(entries)) z[k] = v;
  return zipSync(z, { level: 6 });
}

/**
 * Strips a single wrapping top-level folder when index.html is not at the root (BR-10).
 * Returns null when index.html is neither at the root nor inside exactly one top folder.
 */
export function rootAtIndexHtml(files: Map<string, Uint8Array>): Map<string, Uint8Array> | null {
  const visible = [...files.keys()].filter((k) => !k.startsWith('__MACOSX/') && !k.split('/').some((s) => s === '.DS_Store'));
  if (visible.includes('index.html')) return new Map(visible.map((k) => [k, files.get(k)!]));
  const tops = new Set(visible.map((k) => (k.includes('/') ? k.split('/')[0] : '')));
  if (tops.size !== 1 || tops.has('')) return null;
  const [top] = [...tops];
  if (!visible.includes(`${top}/index.html`)) return null;
  return new Map(visible.map((k) => [k.slice(top.length + 1), files.get(k)!]));
}
