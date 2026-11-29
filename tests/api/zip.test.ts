import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { isUnsafeZipPath, rootAtIndexHtml, safeUnzip, ZipError } from '../../src/api/zip';
import { enc, zipOf } from '../helpers/api';

describe('zip guards (§13)', () => {
  it('extracts files and skips directories', () => {
    const out = safeUnzip(zipOf({ 'a/b.txt': 'b', 'c.txt': 'c' }));
    expect([...out.keys()].sort()).toEqual(['a/b.txt', 'c.txt']);
    expect(new TextDecoder().decode(out.get('a/b.txt'))).toBe('b');
  });

  it('rejects absolute and parent paths', () => {
    for (const p of ['../evil', '/abs', 'a/../../b', 'C:/x', '..\\evil']) expect(isUnsafeZipPath(p), p).toBe(true);
    expect(isUnsafeZipPath('a/b..c')).toBe(false);
    expect(() => safeUnzip(zipOf({ 'ok.txt': 'x', '../evil': 'x' }))).toThrow(ZipError);
  });

  it('aborts past the uncompressed size limit (zip bomb)', () => {
    const bomb = zipSync({ 'zeros.bin': new Uint8Array(5 * 1024 * 1024) }, { level: 9 });
    expect(bomb.length).toBeLessThan(64 * 1024);
    const err = (() => { try { safeUnzip(bomb, { maxTotalBytes: 1024 * 1024 }); } catch (e) { return e as ZipError; } })();
    expect(err?.reason).toBe('too_big');
  });

  it('aborts past the entry limit', () => {
    const many = Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`f${i}.txt`, enc('x')]));
    const err = (() => { try { safeUnzip(zipSync(many)); } catch (e) { return e as ZipError; } })();
    expect(err?.reason).toBe('too_many');
  });

  it('non-zip bytes extract to nothing', () => {
    expect(safeUnzip(new Uint8Array([1, 2, 3])).size).toBe(0);
  });

  it('rootAtIndexHtml unwraps exactly one top folder', () => {
    const one = new Map([['site/index.html', enc('a')], ['site/x.css', enc('b')], ['__MACOSX/site/._x', enc('c')]]);
    expect([...rootAtIndexHtml(one)!.keys()].sort()).toEqual(['index.html', 'x.css']);
    expect(rootAtIndexHtml(new Map([['a/index.html', enc('a')], ['b/y', enc('b')]]))).toBeNull();
    expect(rootAtIndexHtml(new Map([['index.html', enc('a')]]))!.has('index.html')).toBe(true);
  });
});
